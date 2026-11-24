package com.hellochat.ai.application;

import com.hellochat.common.api.ErrorCode;
import com.hellochat.common.exception.BizException;
import dev.langchain4j.data.document.Document;
import dev.langchain4j.data.document.Metadata;
import dev.langchain4j.data.document.splitter.DocumentSplitters;
import dev.langchain4j.data.segment.TextSegment;
import dev.langchain4j.model.embedding.EmbeddingModel;
import dev.langchain4j.model.openai.OpenAiEmbeddingModel;
import dev.langchain4j.rag.content.Content;
import dev.langchain4j.rag.content.retriever.ContentRetriever;
import dev.langchain4j.rag.content.retriever.EmbeddingStoreContentRetriever;
import dev.langchain4j.rag.query.Query;
import dev.langchain4j.store.embedding.EmbeddingStoreIngestor;
import dev.langchain4j.store.embedding.inmemory.InMemoryEmbeddingStore;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;

/**
 * 演示 RAG：LangChain4j 负责切分/Embedding/检索，Spring AI 负责 Agent 对话。
 * 当前使用内存向量库，重启会重建；生产应替换为 Elasticsearch/pgvector。
 */
@Service
public class RagService {

    private static final Logger log = LoggerFactory.getLogger(RagService.class);

    private final boolean enabled;
    private final String apiKey;
    private final String baseUrl;
    private final String embeddingModelName;
    private final String docsPattern;
    private volatile boolean ready;
    private EmbeddingStoreIngestor ingestor;
    private ContentRetriever retriever;

    public RagService(@Value("${app.ai.enabled:true}") boolean enabled,
                      @Value("${spring.ai.openai.api-key:}") String apiKey,
                      @Value("${spring.ai.openai.base-url:https://dashscope.aliyuncs.com/compatible-mode/v1}") String baseUrl,
                      @Value("${app.ai.embedding-model:text-embedding-v4}") String embeddingModelName,
                      @Value("${app.ai.docs-pattern:classpath*:ai-docs/*.md}") String docsPattern) {
        this.enabled = enabled;
        this.apiKey = apiKey;
        this.baseUrl = baseUrl;
        this.embeddingModelName = embeddingModelName;
        this.docsPattern = docsPattern;
    }

    @PostConstruct
    public void init() {
        if (!enabled || apiKey == null || apiKey.isBlank() || "not-configured".equals(apiKey)) {
            log.warn("AI RAG disabled or API key missing");
            return;
        }
        try {
            EmbeddingModel embeddingModel = OpenAiEmbeddingModel.builder()
                    .baseUrl(baseUrl)
                    .apiKey(apiKey)
                    .modelName(embeddingModelName)
                    .timeout(Duration.ofSeconds(30))
                    .maxRetries(1)
                    .build();
            InMemoryEmbeddingStore<TextSegment> store = new InMemoryEmbeddingStore<>();
            this.ingestor = EmbeddingStoreIngestor.builder()
                    .documentSplitter(DocumentSplitters.recursive(500, 50))
                    .embeddingModel(embeddingModel)
                    .embeddingStore(store)
                    .build();
            this.retriever = EmbeddingStoreContentRetriever.builder()
                    .embeddingStore(store)
                    .embeddingModel(embeddingModel)
                    .maxResults(4)
                    .minScore(0.25)
                    .build();

            Resource[] resources = new PathMatchingResourcePatternResolver()
                    .getResources(docsPattern);
            int count = 0;
            for (Resource resource : resources) {
                String text = resource.getContentAsString(StandardCharsets.UTF_8);
                String name = resource.getFilename() == null ? "knowledge" : resource.getFilename();
                ingestor.ingest(Document.from(text, Metadata.from("file_name", name)));
                count += 1;
            }
            ready = true;
            log.info("AI RAG ready: embeddingModel={}, docs={}", embeddingModelName, count);
        } catch (Exception ex) {
            log.warn("AI RAG init failed, chat will run without retrieval: {}", ex.getMessage());
        }
    }

    public boolean isReady() {
        return ready;
    }

    public List<String> search(String query) {
        if (!ready || query == null || query.isBlank()) {
            return List.of();
        }
        try {
            List<Content> contents = retriever.retrieve(Query.from(query));
            return contents.stream()
                    .map(content -> content.textSegment().text())
                    .toList();
        } catch (Exception ex) {
            log.warn("AI RAG search failed: {}", ex.getMessage());
            return List.of();
        }
    }

    public void addDocument(String title, String content) {
        if (!ready || ingestor == null) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "RAG 未启用或向量模型不可用");
        }
        ingestor.ingest(Document.from(content, Metadata.from("file_name", title)));
    }
}
