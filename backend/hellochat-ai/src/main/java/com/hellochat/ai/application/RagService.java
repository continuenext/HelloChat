package com.hellochat.ai.application;

import com.hellochat.ai.api.dto.AiCitation;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.lock.DistributedJobLock;
import dev.langchain4j.data.document.Document;
import dev.langchain4j.data.document.DocumentSplitter;
import dev.langchain4j.data.document.Metadata;
import dev.langchain4j.data.document.splitter.DocumentSplitters;
import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.data.segment.TextSegment;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.openai.OpenAiEmbeddingModel;
import dev.langchain4j.rag.content.Content;
import dev.langchain4j.rag.content.ContentMetadata;
import dev.langchain4j.rag.content.retriever.ContentRetriever;
import dev.langchain4j.rag.content.retriever.EmbeddingStoreContentRetriever;
import dev.langchain4j.rag.query.Query;
import dev.langchain4j.store.embedding.EmbeddingStore;
import dev.langchain4j.store.embedding.pgvector.PgVectorEmbeddingStore;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static dev.langchain4j.store.embedding.filter.MetadataFilterBuilder.metadataKey;

/**
 * RAG：LangChain4j 负责切分、Embedding、pgvector 检索；Spring AI 负责对话。
 * 知识库跨重启保留；内置文档按版本只灌入一次，上传文档按标题覆盖。
 */
@Service
public class RagService {

    private static final Logger log = LoggerFactory.getLogger(RagService.class);
    private static final String SEED_LOCK = "ai:kb:seed:v1";
    private static final String SEED_MARKER = "ai:kb:builtin:seed:v1";
    private static final int SNIPPET_MAX = 600;

    private final boolean enabled;
    private final String apiKey;
    private final String baseUrl;
    private final String embeddingModelName;
    private final String docsPattern;
    private final String pgHost;
    private final int pgPort;
    private final String pgDatabase;
    private final String pgUser;
    private final String pgPassword;
    private final String pgTable;
    private final int dimension;
    private final int maxResults;
    private final double minScore;
    private final StringRedisTemplate redisTemplate;
    private final DistributedJobLock jobLock;

    private volatile boolean ready;
    private EmbeddingModel embeddingModel;
    private EmbeddingStore<TextSegment> embeddingStore;
    private ContentRetriever retriever;
    private DocumentSplitter splitter;

    public RagService(@Value("${app.ai.enabled:true}") boolean enabled,
                      @Value("${app.ai.embedding-api-key:}") String apiKey,
                      @Value("${app.ai.embedding-base-url:https://dashscope.aliyuncs.com/compatible-mode/v1}") String baseUrl,
                      @Value("${app.ai.embedding-model:text-embedding-v4}") String embeddingModelName,
                      @Value("${app.ai.docs-pattern:classpath*:ai-docs/*.md}") String docsPattern,
                      @Value("${app.ai.vector-store.host:127.0.0.1}") String pgHost,
                      @Value("${app.ai.vector-store.port:5433}") int pgPort,
                      @Value("${app.ai.vector-store.database:hellochat_ai}") String pgDatabase,
                      @Value("${app.ai.vector-store.user:hellochat}") String pgUser,
                      @Value("${app.ai.vector-store.password:hellochat123}") String pgPassword,
                      @Value("${app.ai.vector-store.table:hc_ai_embedding}") String pgTable,
                      @Value("${app.ai.vector-store.dimension:1024}") int dimension,
                      @Value("${app.ai.rag.max-results:4}") int maxResults,
                      @Value("${app.ai.rag.min-score:0.25}") double minScore,
                      StringRedisTemplate redisTemplate,
                      DistributedJobLock jobLock) {
        this.enabled = enabled;
        this.apiKey = apiKey;
        this.baseUrl = baseUrl;
        this.embeddingModelName = embeddingModelName;
        this.docsPattern = docsPattern;
        this.pgHost = pgHost;
        this.pgPort = pgPort;
        this.pgDatabase = pgDatabase;
        this.pgUser = pgUser;
        this.pgPassword = pgPassword;
        this.pgTable = pgTable;
        this.dimension = dimension;
        this.maxResults = maxResults;
        this.minScore = minScore;
        this.redisTemplate = redisTemplate;
        this.jobLock = jobLock;
    }

    @PostConstruct
    public void init() {
        if (!enabled || apiKey == null || apiKey.isBlank() || "not-configured".equals(apiKey)) {
            log.warn("AI RAG disabled or embedding API key missing");
            return;
        }
        try {
            this.embeddingModel = OpenAiEmbeddingModel.builder()
                    .baseUrl(baseUrl)
                    .apiKey(apiKey)
                    .modelName(embeddingModelName)
                    .timeout(Duration.ofSeconds(30))
                    .maxRetries(1)
                    .build();
            this.embeddingStore = PgVectorEmbeddingStore.builder()
                    .host(pgHost)
                    .port(pgPort)
                    .database(pgDatabase)
                    .user(pgUser)
                    .password(pgPassword)
                    .table(pgTable)
                    .dimension(dimension)
                    .createTable(true)
                    .build();
            this.splitter = DocumentSplitters.recursive(500, 50);
            this.retriever = EmbeddingStoreContentRetriever.builder()
                    .embeddingStore(embeddingStore)
                    .embeddingModel(embeddingModel)
                    .maxResults(Math.max(1, maxResults))
                    .minScore(minScore)
                    .build();
            this.ready = true;
            log.info("AI RAG ready: embeddingModel={}, store=pgvector:{}/{}", embeddingModelName, pgHost, pgTable);
            seedBuiltInDocs();
        } catch (Exception ex) {
            this.ready = false;
            log.warn("AI RAG init failed, chat will run without retrieval: {}", ex.getMessage());
        }
    }

    public boolean isReady() {
        return ready;
    }

    public List<AiCitation> searchWithCitations(String query) {
        if (!ready || query == null || query.isBlank()) {
            return List.of();
        }
        try {
            List<Content> contents = retriever.retrieve(Query.from(query));
            List<AiCitation> citations = new ArrayList<>();
            for (Content content : contents) {
                String text = content.textSegment().text();
                if (text == null || text.isBlank()) {
                    continue;
                }
                String title = content.textSegment().metadata().getString("file_name");
                Object rawScore = content.metadata().get(ContentMetadata.SCORE);
                Double score = rawScore instanceof Number number ? number.doubleValue() : null;
                citations.add(new AiCitation(
                        title == null || title.isBlank() ? "知识库" : title,
                        snippet(text),
                        score));
            }
            return citations;
        } catch (Exception ex) {
            log.warn("AI RAG search failed: {}", ex.getMessage());
            return List.of();
        }
    }

    public List<String> search(String query) {
        return searchWithCitations(query).stream().map(AiCitation::snippet).toList();
    }

    public void addDocument(String title, String content) {
        if (!ready || embeddingStore == null) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "RAG 未启用或向量模型不可用");
        }
        ingest(title, content, true);
    }

    private void seedBuiltInDocs() {
        // Redis 标记和 pgvector 数据卷生命周期不同：数据卷被清空时必须重新灌入
        if (markerPresent() && embeddingRowCount() > 0) {
            return;
        }
        jobLock.run(SEED_LOCK, Duration.ofMinutes(5), () -> {
            if (markerPresent() && embeddingRowCount() > 0) {
                return;
            }
            try {
                Resource[] resources = new PathMatchingResourcePatternResolver().getResources(docsPattern);
                int count = 0;
                for (Resource resource : resources) {
                    String text = resource.getContentAsString(StandardCharsets.UTF_8);
                    String name = resource.getFilename() == null ? "knowledge" : resource.getFilename();
                    ingest(name, text, true);
                    count += 1;
                }
                markSeeded();
                log.info("AI RAG built-in docs seeded: {}", count);
            } catch (Exception ex) {
                log.warn("AI RAG built-in seed failed: {}", ex.getMessage());
            }
        });
    }

    private void ingest(String title, String content, boolean replaceExisting) {
        Document document = Document.from(
                content,
                Metadata.from("file_name", title == null || title.isBlank() ? "knowledge" : title.trim()));
        List<TextSegment> segments = splitter.split(document);
        if (segments.isEmpty()) {
            return;
        }
        if (replaceExisting) {
            try {
                embeddingStore.removeAll(metadataKey("file_name").isEqualTo(document.metadata().getString("file_name")));
            } catch (Exception ex) {
                log.warn("AI RAG remove old chunks failed: title={}, error={}", title, ex.getMessage());
            }
        }
        List<Embedding> embeddings = embeddingModel.embedAll(segments).content();
        List<String> ids = new ArrayList<>(segments.size());
        for (int i = 0; i < segments.size(); i++) {
            String hashInput = title + "|" + i + "|" + segments.get(i).text();
            ids.add(UUID.nameUUIDFromBytes(hashInput.getBytes(StandardCharsets.UTF_8)).toString());
        }
        embeddingStore.addAll(ids, embeddings, segments);
    }

    private String snippet(String text) {
        String value = text.trim().replaceAll("\\s+", " ");
        return value.length() <= SNIPPET_MAX ? value : value.substring(0, SNIPPET_MAX) + "…";
    }

    private long embeddingRowCount() {
        String url = "jdbc:postgresql://" + pgHost + ":" + pgPort + "/" + pgDatabase;
        try (Connection connection = DriverManager.getConnection(url, pgUser, pgPassword);
             Statement statement = connection.createStatement();
             ResultSet result = statement.executeQuery("SELECT COUNT(*) FROM " + pgTable)) {
            return result.next() ? result.getLong(1) : 0L;
        } catch (Exception ex) {
            log.warn("AI RAG embedding count failed: {}", ex.getMessage());
            return 0L;
        }
    }

    private boolean markerPresent() {
        try {
            return Boolean.TRUE.equals(redisTemplate.hasKey(SEED_MARKER));
        } catch (Exception ex) {
            log.warn("AI RAG seed marker unavailable: {}", ex.getMessage());
            return false;
        }
    }

    private void markSeeded() {
        try {
            redisTemplate.opsForValue().set(SEED_MARKER, "1");
        } catch (Exception ex) {
            log.warn("AI RAG seed marker write failed: {}", ex.getMessage());
        }
    }
}
