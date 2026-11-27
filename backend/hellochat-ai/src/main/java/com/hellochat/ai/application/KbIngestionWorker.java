package com.hellochat.ai.application;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.toolkit.IdWorker;
import com.hellochat.ai.domain.KbChunk;
import com.hellochat.ai.domain.KbDocument;
import com.hellochat.ai.domain.KbDocumentVersion;
import com.hellochat.ai.domain.KbIngestJob;
import com.hellochat.ai.infrastructure.AiDocumentStorage;
import com.hellochat.ai.infrastructure.mapper.KbChunkMapper;
import com.hellochat.ai.infrastructure.mapper.KbDocumentMapper;
import com.hellochat.ai.infrastructure.mapper.KbDocumentVersionMapper;
import com.hellochat.ai.infrastructure.mapper.KbIngestJobMapper;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import jakarta.annotation.PreDestroy;

/**
 * 知识库异步入库 worker：解析原文件、切片、Embedding、写 pgvector 和管理表。
 */
@Component
public class KbIngestionWorker {

    private static final Logger log = LoggerFactory.getLogger(KbIngestionWorker.class);

    private final KbIngestJobMapper jobMapper;
    private final KbDocumentMapper documentMapper;
    private final KbChunkMapper chunkMapper;
    private final KbDocumentVersionMapper versionMapper;
    private final AiDocumentStorage storage;
    private final KbDocumentParser parser;
    private final RagService ragService;
    private final int maxAttempts;
    private final Counter readyCounter;
    private final Counter failedCounter;
    private final Counter chunkCounter;
    private final Timer ingestTimer;
    private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
        Thread thread = new Thread(r, "kb-ingest-worker");
        thread.setDaemon(true);
        return thread;
    });
    private final ScheduledExecutorService heartbeatExecutor =
            Executors.newSingleThreadScheduledExecutor(r -> {
                Thread thread = new Thread(r, "kb-ingest-heartbeat");
                thread.setDaemon(true);
                return thread;
            });
    private final AtomicBoolean busy = new AtomicBoolean(false);

    public KbIngestionWorker(KbIngestJobMapper jobMapper,
                             KbDocumentMapper documentMapper,
                             KbChunkMapper chunkMapper,
                             KbDocumentVersionMapper versionMapper,
                             AiDocumentStorage storage,
                             KbDocumentParser parser,
                             RagService ragService,
                             MeterRegistry meterRegistry,
                             @Value("${app.ai.kb.max-attempts:3}") int maxAttempts) {
        this.jobMapper = jobMapper;
        this.documentMapper = documentMapper;
        this.chunkMapper = chunkMapper;
        this.versionMapper = versionMapper;
        this.storage = storage;
        this.parser = parser;
        this.ragService = ragService;
        this.maxAttempts = Math.max(1, maxAttempts);
        this.readyCounter = Counter.builder("hellochat.ai.kb.ingest.documents")
                .tag("status", "ready").register(meterRegistry);
        this.failedCounter = Counter.builder("hellochat.ai.kb.ingest.documents")
                .tag("status", "failed").register(meterRegistry);
        this.chunkCounter = Counter.builder("hellochat.ai.kb.ingest.chunks")
                .register(meterRegistry);
        this.ingestTimer = Timer.builder("hellochat.ai.kb.ingest").register(meterRegistry);
    }

    @Scheduled(fixedDelayString = "${app.ai.kb.worker-interval-ms:2000}",
            initialDelayString = "${app.ai.kb.worker-initial-delay-ms:5000}")
    public void poll() {
        if (!busy.compareAndSet(false, true)) {
            return;
        }
        boolean submitted = false;
        try {
            LocalDateTime now = LocalDateTime.now();
            jobMapper.recoverStuck(now, now.minusMinutes(10));
            KbIngestJob job = jobMapper.selectNextPending(now);
            if (job == null || jobMapper.claim(job.getId(), now) == 0) {
                return;
            }
            submitted = true;
            executor.submit(() -> {
                try {
                    process(job);
                } finally {
                    busy.set(false);
                }
            });
        } finally {
            if (!submitted) {
                busy.set(false);
            }
        }
    }

    @PreDestroy
    public void shutdown() {
        executor.shutdownNow();
        heartbeatExecutor.shutdownNow();
    }

    private void process(KbIngestJob job) {
        KbDocument document = documentMapper.selectById(job.getDocumentId());
        if (document == null || KbDocument.STATUS_DELETED.equals(document.getStatus())) {
            finishJob(job, KbIngestJob.STATUS_SUCCESS, null);
            return;
        }
        long ingestStarted = System.nanoTime();
        ScheduledFuture<?> heartbeat = heartbeatExecutor.scheduleWithFixedDelay(() -> {
            try {
                jobMapper.heartbeat(job.getId(), LocalDateTime.now());
            } catch (Exception ex) {
                log.warn("kb job heartbeat failed: jobId={}, error={}",
                        job.getId(), ex.getMessage());
            }
        }, 30, 30, TimeUnit.SECONDS);
        try {
            int version = document.getVersion() == null ? 1 : document.getVersion();
            document.setStatus(KbDocument.STATUS_PROCESSING);
            document.setErrorMessage(null);
            document.setUpdatedAt(LocalDateTime.now());
            documentMapper.updateById(document);
            syncVersion(document, KbDocument.STATUS_PROCESSING, null);

            byte[] bytes = storage.read(document.getObjectKey());
            List<RagService.KbSection> sections = parser.parse(bytes, document.getSourceType());
            KbDocument current = documentMapper.selectById(document.getId());
            if (current == null || KbDocument.STATUS_DELETED.equals(current.getStatus())) {
                finishJob(job, KbIngestJob.STATUS_SUCCESS, null);
                return;
            }
            List<RagService.IndexedChunk> chunks = ragService.indexDocument(
                    document.getKbId(), document.getId(), document.getTitle(), version, sections);
            current = documentMapper.selectById(document.getId());
            if (current == null || KbDocument.STATUS_DELETED.equals(current.getStatus())) {
                // 文档在解析期间被删除：撤销刚写入的切片
                ragService.deleteDocument(document.getId());
                finishJob(job, KbIngestJob.STATUS_SUCCESS, null);
                return;
            }

            chunkMapper.delete(new LambdaQueryWrapper<KbChunk>()
                    .eq(KbChunk::getDocumentId, document.getId()));
            for (RagService.IndexedChunk chunk : chunks) {
                KbChunk row = new KbChunk();
                row.setId(IdWorker.getId());
                row.setDocumentId(document.getId());
                row.setKbId(document.getKbId());
                row.setChunkIndex(chunk.chunkIndex());
                row.setPageNo(chunk.pageNo());
                row.setSectionTitle(chunk.sectionTitle());
                row.setContent(chunk.content());
                row.setEmbeddingId(chunk.embeddingId());
                row.setTokenCount(Math.max(1, chunk.content().length() / 4));
                row.setCreatedAt(LocalDateTime.now());
                chunkMapper.insert(row);
            }
            document.setChunkCount(chunks.size());
            document.setStatus(KbDocument.STATUS_READY);
            document.setUpdatedAt(LocalDateTime.now());
            documentMapper.updateById(document);
            syncVersion(document, KbDocument.STATUS_READY, null);
            finishJob(job, KbIngestJob.STATUS_SUCCESS, null);
            readyCounter.increment();
            chunkCounter.increment(chunks.size());
            log.info("kb document indexed: documentId={}, chunks={}", document.getId(), chunks.size());
        } catch (Throwable ex) {
            String rawError = ex.getMessage() == null ? ex.getClass().getSimpleName() : ex.getMessage();
            if (rawError.length() > 2000) {
                rawError = rawError.substring(0, 2000);
            }
            boolean permanent = AiProviderErrors.isPermanent(ex);
            String error = permanent ? AiProviderErrors.userMessage(ex) : rawError;
            if (error.length() > 500) {
                error = error.substring(0, 500);
            }
            // 失败时清理本次可能写入的部分向量和切片，避免失败文档进入检索
            try {
                ragService.deleteDocument(document.getId());
                chunkMapper.delete(new LambdaQueryWrapper<KbChunk>()
                        .eq(KbChunk::getDocumentId, document.getId()));
            } catch (Exception cleanupEx) {
                log.warn("kb cleanup after failure failed: documentId={}, error={}",
                        document.getId(), cleanupEx.getMessage());
            }
            document.setChunkCount(0);
            document.setErrorMessage(error);
            document.setUpdatedAt(LocalDateTime.now());
            int attempts = (job.getAttempts() == null ? 0 : job.getAttempts()) + 1;
            if (permanent || attempts >= maxAttempts) {
                document.setStatus(KbDocument.STATUS_FAILED);
                finishJob(job, KbIngestJob.STATUS_FAILED, error);
            } else {
                document.setStatus(KbDocument.STATUS_PENDING);
                job.setStatus(KbIngestJob.STATUS_PENDING);
                job.setNextRetryAt(LocalDateTime.now().plusSeconds(30L));
                job.setErrorMessage(error);
                job.setUpdatedAt(LocalDateTime.now());
                jobMapper.updateById(job);
            }
            documentMapper.updateById(document);
            syncVersion(document, document.getStatus(), error);
            failedCounter.increment();
            log.warn("kb document indexing failed: documentId={}, permanent={}, error={}",
                    document.getId(), permanent, rawError);
        } finally {
            heartbeat.cancel(false);
            ingestTimer.record(java.time.Duration.ofNanos(
                    System.nanoTime() - ingestStarted));
        }
    }

    private void syncVersion(KbDocument document, String status, String error) {
        versionMapper.update(null, new LambdaUpdateWrapper<KbDocumentVersion>()
                .eq(KbDocumentVersion::getDocumentId, document.getId())
                .eq(KbDocumentVersion::getVersion,
                        document.getVersion() == null ? 1 : document.getVersion())
                .set(KbDocumentVersion::getStatus, status)
                .set(KbDocumentVersion::getErrorMessage, error)
                .set(KbDocumentVersion::getChunkCount,
                        document.getChunkCount() == null ? 0 : document.getChunkCount()));
    }

    private void finishJob(KbIngestJob job, int status, String error) {
        job.setStatus(status);
        job.setErrorMessage(error);
        job.setUpdatedAt(LocalDateTime.now());
        jobMapper.updateById(job);
    }
}
