package bao.gabriel.cognia.rag.visual;

import bao.gabriel.cognia.common.document.DocumentTextExtractor;
import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.rag.ingestion.IngestionJob;
import bao.gabriel.cognia.rag.ingestion.IngestionQueueService;
import bao.gabriel.cognia.system.mapper.KbDocumentMapper;
import bao.gabriel.cognia.system.service.MinioStorageService;
import bao.gabriel.cognia.system.service.RagSettingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class VisualIndexService {
    private static final Pattern SUPPORTED = Pattern.compile("(?i).*\\.(png|jpe?g|webp|gif|pdf|pptx|docx|xlsx|html?|md|markdown)$");
    private final RagSettingService settings;
    private final VisualEmbeddingService encoder;
    private final DocumentTextExtractor extractor;
    private final MinioStorageService storage;
    private final KbDocumentMapper documents;
    private final IngestionQueueService queue;
    private final JdbcTemplate db;

    public static boolean supported(String name) {
        return name != null && SUPPORTED.matcher(name).matches();
    }

    public static boolean standalone(String name) {
        return name != null && name.toLowerCase(Locale.ROOT).matches(".*\\.(png|jpe?g|webp|gif)$");
    }

    /** Admission is per document. Re-running a large backfill continues past indexed versions. */
    public int enqueueMissing(Long channelId) {
        var setting = settings.getSetting();
        if (!setting.visualEmbeddingEnabled()) throw BusinessException.badRequest("请先配置视觉向量模型");
        var model = encoder.resolve(setting.getVisualEmbeddingModelId());
        var ids = db.queryForList("""
                SELECT d.id FROM kb_document d
                WHERE d.channel_id = ? AND d.status = 'READY'
                  AND d.name ~* '[.](png|jpe?g|webp|gif|pdf|pptx|docx|xlsx|html?|md|markdown)$'
                  AND NOT (d.folder_id IS NULL AND lower(d.name) IN ('readme.md','agent.md'))
                  AND NOT EXISTS (SELECT 1 FROM kb_folder f WHERE f.id = d.folder_id
                                  AND f.parent_id IS NULL AND lower(f.name) = 'assets')
                  AND d.visual_index_key IS DISTINCT FROM concat(?, ':', ?, ':', d.version)
                  AND NOT EXISTS (SELECT 1 FROM sys_ingestion_job j WHERE j.document_id = d.id
                                  AND j.status IN ('RUNNING','QUEUED'))
                ORDER BY d.id
                """, Long.class, channelId, model.id(), model.dimension());
        int count = 0;
        for (Long id : ids) {
            if (!queue.enqueue(id, channelId, "VISUAL")) {
                if (count == 0) queue.ensureCapacity();
                break;
            }
            count++;
        }
        return count;
    }

    private record Entry(int page, int index, String hash, String vector) {}

    public void index(IngestionJob job) {
        var doc = documents.selectById(job.getDocumentId());
        var setting = settings.getSetting();
        if (doc == null || !"READY".equals(doc.getStatus()) || !setting.visualEmbeddingEnabled()
                || !Objects.equals(doc.getChannelId(), job.getChannelId())) {
            queue.complete(job, () -> {});
            return;
        }
        try {
            var model = encoder.resolve(setting.getVisualEmbeddingModelId());
            List<Entry> entries = new ArrayList<>();
            Map<Integer, Integer> counts = new HashMap<>();
            visit(doc.getName(), doc.getObjectKey(), 0, (page, bytes, mime) -> {
                // Long PDFs can span many requests. Stop sending pages after revocation or lease loss.
                var active = settings.getSetting();
                if (!active.visualEmbeddingEnabled() || !model.id().equals(active.getVisualEmbeddingModelId())
                        || !Boolean.TRUE.equals(db.queryForObject("""
                            SELECT EXISTS(SELECT 1 FROM sys_ingestion_job j JOIN kb_document d ON j.document_id = d.id
                                WHERE j.id = ? AND j.status = 'RUNNING' AND j.lease_owner = ? AND j.attempts = ?
                                  AND d.status = 'READY' AND d.channel_id = ? AND d.version = ?)
                            """, Boolean.class, job.getId(), job.getLeaseOwner(), job.getAttempts(),
                        job.getChannelId(), doc.getVersion()))) {
                    throw new IllegalStateException("视觉索引任务或配置已变更");
                }
                int index = counts.merge(page, 1, Integer::sum);
                entries.add(new Entry(page, index, hash(bytes), encoder.image(model, bytes)));
            });
            queue.complete(job, () -> {
                var active = settings.getSetting();
                if (!active.visualEmbeddingEnabled() || !model.id().equals(active.getVisualEmbeddingModelId())) return;
                Integer current = db.queryForObject("""
                        SELECT count(*) FROM kb_document WHERE id = ? AND channel_id = ?
                          AND version = ? AND object_key = ? AND status = 'READY'
                        """, Integer.class, doc.getId(), job.getChannelId(), doc.getVersion(), doc.getObjectKey());
                if (!Integer.valueOf(1).equals(current)) return;
                db.update("DELETE FROM document_visual WHERE document_id = ?", doc.getId());
                db.update("UPDATE kb_document SET visual_index_key = ? WHERE id = ?",
                        model.id() + ":" + model.dimension() + ":" + doc.getVersion(), doc.getId());
                if (entries.isEmpty()) return;
                db.batchUpdate("""
                        INSERT INTO document_visual(document_id,version,page_number,image_index,image_hash,
                            model_id,dimension,embedding) VALUES (?,?,?,?,?,?,?,?::vector)
                        """, entries, 64, (ps, entry) -> {
                    ps.setLong(1, doc.getId());
                    ps.setInt(2, doc.getVersion());
                    ps.setInt(3, entry.page());
                    ps.setInt(4, entry.index());
                    ps.setString(5, entry.hash());
                    ps.setLong(6, model.id());
                    ps.setInt(7, model.dimension());
                    ps.setString(8, entry.vector());
                });
            });
        } catch (RuntimeException ex) {
            log.warn("Visual indexing failed for document {} ({})", doc.getId(), ex.getClass().getSimpleName());
            throw new IllegalStateException("视觉索引失败，请检查图片大小、格式、模型及输出维度", ex);
        }
    }

    public String original(String filename, String key, int page, int index, String expectedHash) {
        int[] position = {0};
        String[] result = {null};
        visit(filename, key, page, (number, bytes, mime) -> {
            if (++position[0] != index || bytes.length > VisualEmbeddingService.MAX_IMAGE_BYTES
                    || !hash(bytes).equals(expectedHash)) return;
            if (mime != null && mime.matches("(?i)image/(png|jpe?g|webp|gif)")) {
                result[0] = "data:" + mime + ";base64," + Base64.getEncoder().encodeToString(bytes);
            }
        });
        return result[0];
    }

    private void visit(String name, String key, int page, DocumentTextExtractor.ImageVisitor visitor) {
        byte[] file = storage.readObject(key);
        if (standalone(name)) {
            String extension = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
            visitor.accept(1, file, "image/" + ("jpg".equals(extension) ? "jpeg" : extension));
        } else {
            extractor.visitImages(name, file, page, visitor);
        }
    }

    private static String hash(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
