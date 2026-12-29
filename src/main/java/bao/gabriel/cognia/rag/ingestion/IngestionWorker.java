package bao.gabriel.cognia.rag.ingestion;

import bao.gabriel.cognia.system.entity.KbDocument;
import bao.gabriel.cognia.rag.visual.VisualIndexService;
import bao.gabriel.cognia.system.mapper.KbDocumentMapper;
import bao.gabriel.cognia.system.service.DocumentProcessingNotifier;
import bao.gabriel.cognia.system.service.DocumentIngestionService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@Slf4j
@Component
@RequiredArgsConstructor
public class IngestionWorker {
    private final IngestionQueueService queueService;
    private final VisualIndexService visualIndex;
    private final IngestionSettingService settingService;
    private final DocumentIngestionService ingestionService;
    private final KbDocumentMapper documentMapper;
    private final DocumentProcessingNotifier processingNotifier;

    private final ExecutorService executor = Executors.newCachedThreadPool(r -> {
        Thread thread = new Thread(r, "ingestion-worker");
        thread.setDaemon(true);
        return thread;
    });
    private final Map<Long, IngestionJob> running = new ConcurrentHashMap<>();
    private final String workerId = "worker-" + UUID.randomUUID().toString().substring(0, 8);

    @Scheduled(fixedDelay = 1000, initialDelay = 3000)
    public void tick() {
        int concurrency = settingService.get().concurrency();
        while (running.size() < concurrency) {
            IngestionJob job = queueService.claim(workerId);
            if (job == null) return;
            running.put(job.getId(), job);
            executor.submit(() -> {
                try { execute(job); }
                finally { running.remove(job.getId(), job); }
            });
        }
    }

    @Scheduled(fixedDelay = 30_000, initialDelay = 15_000)
    public void renewLeases() {
        running.values().forEach(queueService::heartbeat);
    }

    private void execute(IngestionJob job) {
        try {
            if ("PARSE".equals(job.getStep())) {
                ingestionService.parse(job);
            } else if ("EMBED".equals(job.getStep())) {
                ingestionService.embed(job);
            } else if ("VISUAL".equals(job.getStep())) {
                visualIndex.index(job);
            } else {
                throw new IllegalStateException("未知处理步骤: " + job.getStep());
            }
        } catch (Exception ex) {
            String message = ex.getMessage() == null ? ex.getClass().getSimpleName() : ex.getMessage();
            log.warn("Ingestion job {} ({}, document {}) failed: {}", job.getId(), job.getStep(),
                    job.getDocumentId(), message);
            String status = queueService.fail(job, message);
            if ("DEAD".equals(status)) {
                notifyFailed(job);
            }
        }
    }

    private void notifyFailed(IngestionJob job) {
        KbDocument document = documentMapper.selectById(job.getDocumentId());
        if (document != null && "FAILED".equals(document.getStatus())) {
            processingNotifier.finished(document, false);
        }
    }
}
