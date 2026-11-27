package com.hellochat.ai.application;

import com.hellochat.ai.api.dto.AiCitation;
import com.hellochat.ai.domain.KbChunk;
import com.hellochat.ai.domain.KbDocument;
import com.hellochat.ai.domain.KbFolder;
import com.hellochat.ai.infrastructure.mapper.KbChunkMapper;
import com.hellochat.ai.infrastructure.mapper.KbDocumentMapper;
import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import com.hellochat.common.lock.DistributedJobLock;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import dev.langchain4j.data.document.Document;
import dev.langchain4j.data.document.DocumentSplitter;
import dev.langchain4j.data.document.Metadata;
import dev.langchain4j.data.document.splitter.DocumentSplitters;
import dev.langchain4j.data.embedding.Embedding;
import dev.langchain4j.data.segment.TextSegment;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.openai.OpenAiEmbeddingModel;
import dev.langchain4j.model.output.Response;
import dev.langchain4j.model.output.TokenUsage;
import dev.langchain4j.rag.content.Content;
import dev.langchain4j.rag.content.ContentMetadata;
import dev.langchain4j.rag.content.retriever.ContentRetriever;
import dev.langchain4j.rag.content.retriever.EmbeddingStoreContentRetriever;
import dev.langchain4j.rag.query.Query;
import dev.langchain4j.store.embedding.EmbeddingMatch;
import dev.langchain4j.store.embedding.EmbeddingSearchRequest;
import dev.langchain4j.store.embedding.EmbeddingSearchResult;
import dev.langchain4j.store.embedding.EmbeddingStore;
import dev.langchain4j.store.embedding.filter.Filter;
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
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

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
    private static final Set<String> STOP_TERMS = Set.of(
            "什么", "怎么", "如何", "这个", "那个", "一下", "可以", "是否", "哪些",
            "请问", "告诉", "介绍", "我们", "你们", "他们", "以及", "还有", "一个",
            "的", "了", "吗", "呢", "啊", "是", "在", "有", "和", "与", "及", "我",
            "你", "他", "她", "它", "the", "and", "for", "with", "what", "how");
    // 由这些功能字组成的 bigram（也会/会吗/为什…）不应当作检索证据
    private static final String STOP_CHARS = "的了呢吗啊是吧在有为什什么这那些个可以要能会就都而及与我你他她它们";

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
    private final boolean hybridEnabled;
    private final int keywordCandidates;
    private final int rrfK;
    private final StringRedisTemplate redisTemplate;
    private final DistributedJobLock jobLock;
    private final KbChunkMapper chunkMapper;
    private final KbDocumentMapper documentMapper;
    private final KbFolderPathResolver folderPaths;
    private final RerankService rerankService;
    private final AiUsageService usageService;
    private final MeterRegistry meterRegistry;
    private final Counter keywordCounter;
    private final Counter denseFailureCounter;
    private final Counter keywordFailureCounter;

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
                      @Value("${app.ai.rag.hybrid-enabled:true}") boolean hybridEnabled,
                      @Value("${app.ai.rag.keyword-candidates:20}") int keywordCandidates,
                      @Value("${app.ai.rag.rrf-k:60}") int rrfK,
                      StringRedisTemplate redisTemplate,
                      DistributedJobLock jobLock,
                      KbChunkMapper chunkMapper,
                      KbDocumentMapper documentMapper,
                      KbFolderPathResolver folderPaths,
                      RerankService rerankService,
                      AiUsageService usageService,
                      MeterRegistry meterRegistry) {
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
        this.hybridEnabled = hybridEnabled;
        this.keywordCandidates = Math.max(1, keywordCandidates);
        this.rrfK = Math.max(1, rrfK);
        this.redisTemplate = redisTemplate;
        this.jobLock = jobLock;
        this.chunkMapper = chunkMapper;
        this.documentMapper = documentMapper;
        this.folderPaths = folderPaths;
        this.rerankService = rerankService;
        this.usageService = usageService;
        this.meterRegistry = meterRegistry;
        this.keywordCounter = Counter.builder("hellochat.ai.rag.keyword.hits")
                .register(meterRegistry);
        this.denseFailureCounter = Counter.builder("hellochat.ai.rag.retrieval.failures")
                .tag("stage", "dense").register(meterRegistry);
        this.keywordFailureCounter = Counter.builder("hellochat.ai.rag.retrieval.failures")
                .tag("stage", "keyword").register(meterRegistry);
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

    /**
     * 从用户可访问的知识库做混合检索：pgvector 稠密召回 + MySQL ngram 关键词召回，
     * 用 RRF 融合后做轻量词面重排。
     */
    public List<AiCitation> searchInKbs(String query, Collection<Long> kbIds, int max) {
        return search(query, kbIds, null, max, "kb");
    }

    public List<AiCitation> searchInDocuments(String query, Collection<Long> documentIds, int max) {
        return search(query, List.of(), documentIds, max, "document");
    }

    private List<AiCitation> search(String query, Collection<Long> kbIds,
                                    Collection<Long> documentIds, int max, String scope) {
        if (!ready || embeddingStore == null || query == null || query.isBlank()) {
            return List.of();
        }
        List<Long> ids = kbIds == null ? List.of() : kbIds.stream().distinct().toList();
        List<Long> docIds = documentIds == null ? null : documentIds.stream().distinct().toList();
        if (docIds != null ? docIds.isEmpty() : ids.isEmpty()) {
            return List.of();
        }
        long start = System.nanoTime();
        String mode = hybridEnabled ? "hybrid" : "dense";
        String outcome = "ok";
        try {
            int candidateLimit = Math.max(max * 3, 10);
            List<AiCitation> dense = List.of();
            List<AiCitation> keyword = List.of();
            boolean denseFailed = false;
            boolean keywordFailed = false;

            try {
                dense = denseSearch(query, ids, docIds, candidateLimit);
            } catch (Exception ex) {
                denseFailed = true;
                denseFailureCounter.increment();
                log.warn("AI dense retrieval failed, keyword fallback will be used: {}",
                        ex.getMessage());
            }

            if (hybridEnabled) {
                try {
                    keyword = keywordSearch(query, ids, docIds,
                            Math.max(keywordCandidates, candidateLimit));
                } catch (Exception ex) {
                    keywordFailed = true;
                    keywordFailureCounter.increment();
                    log.warn("AI keyword retrieval failed, dense results remain usable: {}",
                            ex.getMessage());
                }
            }

            if (dense.isEmpty() && keyword.isEmpty()) {
                outcome = denseFailed || keywordFailed ? "failed" : "empty";
                return List.of();
            }
            outcome = denseFailed || keywordFailed ? "degraded" : "ok";
            List<AiCitation> candidates;
            if (!hybridEnabled) {
                candidates = dense;
            } else if (denseFailed) {
                candidates = keyword;
            } else if (keywordFailed) {
                candidates = dense;
            } else {
                candidates = fuseAndRerank(dense, keyword, query, max);
            }
            List<AiCitation> results = rerankService.rerank(query, candidates, max);
            return withFolderPaths(results);
        } catch (Exception ex) {
            outcome = "failed";
            log.warn("AI KB search failed: {}", ex.getMessage());
            return List.of();
        } finally {
            Timer.builder("hellochat.ai.rag.search")
                    .tag("mode", mode)
                    .tag("scope", scope)
                    .tag("outcome", outcome)
                    .register(meterRegistry)
                    .record(System.nanoTime() - start, java.util.concurrent.TimeUnit.NANOSECONDS);
        }
    }

    private List<AiCitation> denseSearch(String query, List<Long> kbIds,
                                         List<Long> documentIds, int limit) {
        Filter filter = documentIds != null
                ? metadataKey("document_id").isIn(documentIds.stream().map(String::valueOf).toList())
                : metadataKey("kb_id").isIn(kbIds.stream().map(String::valueOf).toList());
        Response<Embedding> embeddingResponse = embeddingModel.embed(query);
        recordEmbeddingUsage(embeddingResponse);
        Embedding queryEmbedding = embeddingResponse.content();
        EmbeddingSearchRequest request = EmbeddingSearchRequest.builder()
                .queryEmbedding(queryEmbedding)
                .maxResults(limit)
                .minScore(minScore)
                .filter(filter)
                .build();
        EmbeddingSearchResult<TextSegment> result = embeddingStore.search(request);
        Set<String> seen = new HashSet<>();
        List<AiCitation> citations = new ArrayList<>();
        for (EmbeddingMatch<TextSegment> match : result.matches()) {
            TextSegment segment = match.embedded();
            if (segment == null || segment.text() == null || segment.text().isBlank()) {
                continue;
            }
            String chunkId = match.embeddingId();
            if (chunkId != null && !seen.add(chunkId)) {
                continue;
            }
            Metadata metadata = segment.metadata();
            citations.add(new AiCitation(
                    metadata.getString("document_title") == null
                            ? "知识库" : metadata.getString("document_title"),
                    snippet(segment.text()),
                    match.score(),
                    parseLong(metadata.getString("document_id")),
                    parseLong(metadata.getString("kb_id")),
                    parseInt(metadata.getString("page_no")),
                    metadata.getString("section_title"),
                    chunkId));
        }
        return citations;
    }

    private List<AiCitation> keywordSearch(String query, List<Long> kbIds,
                                           List<Long> scopedDocumentIds, int limit) {
        // MySQL ngram 会把“的/也/会/吗”等单字也当成命中，必须在 Java 侧再做一次
        // 有意义的词面重叠过滤，否则重排不可用时会引用完全无关的文档。
        Set<String> terms = queryTerms(query);
        if (terms.isEmpty()) {
            return List.of();
        }
        List<KbChunk> chunks = scopedDocumentIds != null
                ? chunkMapper.keywordSearchByDocuments(scopedDocumentIds, query, limit)
                : chunkMapper.keywordSearch(kbIds, query, limit);
        if (chunks == null || chunks.isEmpty()) {
            return List.of();
        }
        chunks = chunks.stream()
                .filter(chunk -> hasTermOverlap(terms, chunk.getContent()))
                .toList();
        if (chunks.isEmpty()) {
            return List.of();
        }
        keywordCounter.increment(chunks.size());
        List<Long> documentIds = chunks.stream()
                .map(KbChunk::getDocumentId).distinct().toList();
        Map<Long, String> titles = new HashMap<>();
        for (KbDocument document : documentMapper.selectBatchIds(documentIds)) {
            titles.put(document.getId(), document.getTitle());
        }
        List<AiCitation> citations = new ArrayList<>();
        for (KbChunk chunk : chunks) {
            citations.add(new AiCitation(
                    titles.getOrDefault(chunk.getDocumentId(), "知识库"),
                    snippet(chunk.getContent()),
                    0.0,
                    chunk.getDocumentId(),
                    chunk.getKbId(),
                    chunk.getPageNo(),
                    chunk.getSectionTitle(),
                    chunk.getEmbeddingId()));
        }
        return citations;
    }

    static boolean allStopChars(String term) {
        for (int i = 0; i < term.length(); i++) {
            if (STOP_CHARS.indexOf(term.charAt(i)) < 0) {
                return false;
            }
        }
        return true;
    }

    static boolean hasTermOverlap(Set<String> terms, String content) {
        if (content == null || content.isBlank()) {
            return false;
        }
        String lower = content.toLowerCase();
        for (String term : terms) {
            if (lower.contains(term)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 引用里展示“医学 / 考研408”面包屑。文件夹关系只以 MySQL 为准，
     * 这样移动/重命名文件夹不需要更新向量库元数据。
     */
    private List<AiCitation> withFolderPaths(List<AiCitation> citations) {
        if (citations.isEmpty()) {
            return citations;
        }
        List<Long> documentIds = citations.stream()
                .map(AiCitation::documentId)
                .filter(java.util.Objects::nonNull)
                .distinct()
                .toList();
        if (documentIds.isEmpty()) {
            return citations;
        }
        Map<Long, KbDocument> documents = new HashMap<>();
        for (KbDocument document : documentMapper.selectBatchIds(documentIds)) {
            documents.put(document.getId(), document);
        }
        Map<Long, Map<Long, KbFolder>> foldersByKb = new HashMap<>();
        Map<Long, String> paths = new HashMap<>();
        for (KbDocument document : documents.values()) {
            if (document.getFolderId() == null) {
                paths.put(document.getId(), "");
                continue;
            }
            Map<Long, KbFolder> folders = foldersByKb.computeIfAbsent(
                    document.getKbId(), folderPaths::folders);
            paths.put(document.getId(), folderPaths.path(
                    folders.get(document.getFolderId()), folders));
        }
        return citations.stream().map(citation -> new AiCitation(
                citation.title(), citation.snippet(), citation.score(),
                citation.documentId(), citation.kbId(), citation.pageNo(),
                citation.sectionTitle(), citation.chunkId(),
                paths.get(citation.documentId()))).toList();
    }

    private List<AiCitation> fuseAndRerank(List<AiCitation> dense, List<AiCitation> keyword,
                                           String query, int max) {
        Map<String, RankedHit> merged = new HashMap<>();
        mergeRanked(merged, dense);
        mergeRanked(merged, keyword);
        Set<String> terms = queryTerms(query);
        List<RankedHit> ranked = new ArrayList<>(merged.values());
        for (RankedHit hit : ranked) {
            hit.score += lexicalBonus(terms, hit.citation);
        }
        ranked.sort(Comparator.comparingDouble((RankedHit hit) -> hit.score).reversed());
        return ranked.stream().limit(Math.max(max * 3, 10)).map(hit -> new AiCitation(
                hit.citation.title(),
                hit.citation.snippet(),
                hit.score,
                hit.citation.documentId(),
                hit.citation.kbId(),
                hit.citation.pageNo(),
                hit.citation.sectionTitle(),
                hit.citation.chunkId())).toList();
    }

    private void mergeRanked(Map<String, RankedHit> merged, List<AiCitation> citations) {
        for (int i = 0; i < citations.size(); i++) {
            AiCitation citation = citations.get(i);
            String key = citation.chunkId() != null
                    ? citation.chunkId()
                    : citation.documentId() + ":" + citation.title() + ":" + citation.snippet();
            RankedHit hit = merged.computeIfAbsent(key, ignored -> new RankedHit(citation));
            hit.score += 1.0 / (rrfK + i + 1.0);
        }
    }

    private double lexicalBonus(Set<String> terms, AiCitation citation) {
        if (terms.isEmpty()) {
            return 0;
        }
        String text = (citation.title() == null ? "" : citation.title()) + " "
                + (citation.sectionTitle() == null ? "" : citation.sectionTitle()) + " "
                + (citation.snippet() == null ? "" : citation.snippet());
        String lower = text.toLowerCase();
        int matches = 0;
        for (String term : terms) {
            if (lower.contains(term)) {
                matches += 1;
            }
        }
        return Math.min(0.02, matches * 0.004);
    }

    static Set<String> queryTerms(String query) {
        Set<String> terms = new HashSet<>();
        Matcher matcher = Pattern.compile("[a-z0-9]{2,}|[\\u4e00-\\u9fff]{2,}",
                Pattern.CASE_INSENSITIVE).matcher(query == null ? "" : query.toLowerCase());
        while (matcher.find()) {
            String part = matcher.group();
            if (part.matches("[a-z0-9]+")) {
                if (!STOP_TERMS.contains(part)) {
                    terms.add(part);
                }
                continue;
            }
            if (part.length() <= 8 && !STOP_TERMS.contains(part)) {
                terms.add(part);
            }
            for (int i = 0; i < part.length() - 1 && terms.size() < 40; i++) {
                String bigram = part.substring(i, i + 2);
                if (!STOP_TERMS.contains(bigram) && !allStopChars(bigram)) {
                    terms.add(bigram);
                }
            }
        }
        return terms;
    }

    /**
     * 写入一个知识库文档，返回切片元数据供 MySQL 管理端展示。
     */
    public List<IndexedChunk> indexDocument(Long kbId, Long documentId, String title,
                                            int version, List<KbSection> sections) {
        if (!ready || embeddingStore == null || embeddingModel == null || splitter == null) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "向量库未就绪");
        }
        deleteDocument(documentId);
        List<IndexedChunk> chunks = new ArrayList<>();
        int chunkIndex = 0;
        for (KbSection section : sections) {
            if (section == null || section.text() == null || section.text().isBlank()) {
                continue;
            }
            List<TextSegment> split = splitter.split(Document.from(section.text()));
            List<TextSegment> batch = new ArrayList<>();
            for (TextSegment segment : split) {
                Metadata metadata = new Metadata();
                metadata.put("kb_id", String.valueOf(kbId));
                metadata.put("document_id", String.valueOf(documentId));
                metadata.put("document_title", title);
                metadata.put("version", String.valueOf(version));
                metadata.put("chunk_index", String.valueOf(chunkIndex));
                if (section.pageNo() != null) {
                    metadata.put("page_no", String.valueOf(section.pageNo()));
                }
                if (section.title() != null && !section.title().isBlank()) {
                    metadata.put("section_title", section.title());
                }
                batch.add(TextSegment.from(segment.text(), metadata));
                chunkIndex += 1;
            }
            for (int start = 0; start < batch.size(); start += 10) {
                List<TextSegment> part = batch.subList(start, Math.min(start + 10, batch.size()));
                Response<List<Embedding>> embeddingResponse = embeddingModel.embedAll(part);
                recordEmbeddingUsage(embeddingResponse);
                List<Embedding> embeddings = embeddingResponse.content();
                List<String> ids = new ArrayList<>(part.size());
                for (TextSegment segment : part) {
                    String identity = documentId + ":" + version + ":"
                            + segment.metadata().getString("chunk_index");
                    ids.add(UUID.nameUUIDFromBytes(identity.getBytes(StandardCharsets.UTF_8)).toString());
                }
                embeddingStore.addAll(ids, embeddings, part);
                for (int i = 0; i < part.size(); i++) {
                    TextSegment segment = part.get(i);
                    Metadata metadata = segment.metadata();
                    chunks.add(new IndexedChunk(
                            Integer.parseInt(metadata.getString("chunk_index")),
                            parseInt(metadata.getString("page_no")),
                            metadata.getString("section_title"),
                            segment.text(),
                            ids.get(i)));
                }
            }
        }
        return chunks;
    }

    public void deleteDocument(Long documentId) {
        if (!ready || embeddingStore == null) {
            return;
        }
        try {
            embeddingStore.removeAll(metadataKey("document_id").isEqualTo(String.valueOf(documentId)));
        } catch (Exception ex) {
            log.warn("AI KB vector delete failed: documentId={}, error={}", documentId, ex.getMessage());
            throw new BizException(ErrorCode.INTERNAL_ERROR, "删除文档向量失败");
        }
    }

    public void deleteKnowledgeBase(Long kbId) {
        if (!ready || embeddingStore == null) {
            return;
        }
        try {
            embeddingStore.removeAll(metadataKey("kb_id").isEqualTo(String.valueOf(kbId)));
        } catch (Exception ex) {
            log.warn("AI KB vector delete failed: kbId={}, error={}", kbId, ex.getMessage());
            throw new BizException(ErrorCode.INTERNAL_ERROR, "删除知识库向量失败");
        }
    }

    private void recordEmbeddingUsage(Response<?> response) {
        if (response == null) {
            return;
        }
        TokenUsage usage = response.tokenUsage();
        if (usage == null || usage.inputTokenCount() == null) {
            return;
        }
        usageService.recordEmbedding(embeddingModelName, usage.inputTokenCount());
    }

    private Long parseLong(String value) {
        try {
            return value == null ? null : Long.valueOf(value);
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private Integer parseInt(String value) {
        try {
            return value == null ? null : Integer.valueOf(value);
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private static final class RankedHit {
        private final AiCitation citation;
        private double score;

        private RankedHit(AiCitation citation) {
            this.citation = citation;
        }
    }

    public record KbSection(String title, Integer pageNo, String text) {
    }

    public record IndexedChunk(
            int chunkIndex,
            Integer pageNo,
            String sectionTitle,
            String content,
            String embeddingId
    ) {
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
        Response<List<Embedding>> embeddingResponse = embeddingModel.embedAll(segments);
        recordEmbeddingUsage(embeddingResponse);
        List<Embedding> embeddings = embeddingResponse.content();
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
