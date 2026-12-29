package bao.gabriel.cognia.system.service.impl;

import bao.gabriel.cognia.common.document.DocumentTextExtractor;
import bao.gabriel.cognia.common.ocr.TesseractOcrService;
import bao.gabriel.cognia.rag.ingestion.*;
import bao.gabriel.cognia.rag.service.*;
import bao.gabriel.cognia.system.entity.KbDocument;
import bao.gabriel.cognia.system.entity.RagSetting;
import bao.gabriel.cognia.system.mapper.KbDocumentMapper;
import bao.gabriel.cognia.system.service.*;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;

import java.awt.Color;
import java.awt.Font;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Opt-in, requires PostgreSQL with pgvector and Tesseract. All writes use session-local tables. */
@EnabledIfEnvironmentVariable(named = "COGNIA_INGESTION_TEST_JDBC", matches = "jdbc:postgresql:.*")
class DocumentIngestionIntegrationTest {
    @Test
    void scanToVectorWithRollbackLeaseRecoveryAndCancellation() throws Exception {
        try (var source = new SingleConnectionDataSource(System.getenv("COGNIA_INGESTION_TEST_JDBC"), true)) {
            JdbcTemplate db = new JdbcTemplate(source);
            db.execute("""
                    CREATE TEMP TABLE sys_ingestion_job (id bigserial, document_id bigint, channel_id bigint,
                        step text, status text, attempts int, max_attempts int, available_at timestamp,
                        lease_owner text, lease_until timestamp, error_message text,
                        created_at timestamp, started_at timestamp, finished_at timestamp)
                    """);
            db.execute("""
                    CREATE TEMP TABLE kb_document (id bigint, status text, error_message text,
                        processed_at timestamp, update_time timestamp)
                    """);
            db.execute("""
                    CREATE TEMP TABLE document_chunk (id bigserial, document_id bigint, chunk_id uuid,
                        chunk_index int, chunk_text text, chunk_text_hash text, embedding_model text,
                        embedding vector(2), embedding_status text, page_number int, title text, author text,
                        document_type text, s3_path text, expiration_time timestamp, version int, metadata jsonb,
                        create_time timestamp)
                    """);
            db.update("INSERT INTO kb_document(id, status) VALUES (1, 'PENDING')");
            db.update("INSERT INTO document_chunk(document_id, chunk_text) VALUES (1, 'original')");
            var settings = mock(IngestionSettingService.class);
            when(settings.get()).thenReturn(new IngestionSetting());
            var proxy = new ProxyFactory(new IngestionQueueService(db, settings, mock(IngestionJobMapper.class)));
            var transactions = new TransactionInterceptor();
            transactions.setTransactionManager(new DataSourceTransactionManager(source));
            transactions.setTransactionAttributeSource(new AnnotationTransactionAttributeSource());
            proxy.addAdvice(transactions);
            var queue = (IngestionQueueService) proxy.getProxy();
            var doc = new KbDocument();
            doc.setId(1L);
            doc.setChannelId(2L);
            doc.setStatus("PENDING");
            doc.setName("scan.pdf");
            doc.setObjectKey("scan");
            var documents = mock(KbDocumentMapper.class);
            when(documents.selectById(1L)).thenReturn(doc);
            var storage = mock(MinioStorageService.class);
            when(storage.readObject("scan")).thenReturn(scan());
            var ragSettings = mock(RagSettingService.class);
            when(ragSettings.getSetting()).thenReturn(new RagSetting());
            var embeddings = mock(EmbeddingService.class);
            when(embeddings.embedAll(anyList())).thenReturn(List.of(
                    new EmbeddingService.EmbeddedText(new float[]{1, 2}, "test", 2)));
            var service = new DocumentIngestionServiceImpl(documents, storage, new DocumentStateMachine(),
                    ragSettings, embeddings, db, mock(RagCacheService.class),
                    new DocumentTextExtractor(new TesseractOcrService(null, null, null, null)),
                    mock(ImageCaptionService.class), queue, mock(DocumentProcessingNotifier.class));

            service.ingest(1L);
            var old = queue.claim("first");
            db.update("UPDATE sys_ingestion_job SET lease_until = now() - interval '1 minute'");
            var job = queue.claim("second");
            assertFalse(queue.complete(old, () -> fail("stale lease wrote data")));
            assertEquals("STALE", queue.fail(old, "late failure"));
            queue.heartbeat(job);
            db.execute("ALTER TABLE sys_ingestion_job ADD CONSTRAINT reject_embed CHECK (step <> 'EMBED')");
            assertThrows(org.springframework.dao.DataIntegrityViolationException.class, () -> service.parse(job));
            assertEquals("original", db.queryForObject("SELECT chunk_text FROM document_chunk", String.class));
            assertEquals("RUNNING", db.queryForObject("SELECT status FROM sys_ingestion_job", String.class));
            db.execute("ALTER TABLE sys_ingestion_job DROP CONSTRAINT reject_embed");
            service.parse(job);
            String text = db.queryForObject("SELECT chunk_text FROM document_chunk", String.class);
            assertTrue(text.contains("2026"), text);
            assertTrue(text.replace(" ", "").contains("文档"), text);
            assertEquals(2, db.queryForObject("SELECT page_number FROM document_chunk", Integer.class));
            assertTrue(db.queryForObject("SELECT chunk_id::text = metadata->>'chunk_id' FROM document_chunk", Boolean.class));
            var embed = queue.claim("second");
            assertEquals("EMBED", embed.getStep());
            service.embed(embed);
            verify(embeddings).embedAll(List.of(text));
            assertEquals("READY", db.queryForObject("SELECT status FROM kb_document", String.class));
            assertEquals("[1,2]", db.queryForObject("SELECT embedding::text FROM document_chunk", String.class));
            assertEquals(0, queue.depth());

            assertTrue(queue.enqueue(1L, 2L, "EMBED"));
            var cancelled = queue.claim("second");
            queue.cancelDocument(1L);
            assertFalse(queue.complete(cancelled, () -> fail("cancelled job wrote data")));
            assertTrue(queue.enqueue(1L, 2L, "EMBED"));
            var dead = queue.claim("second");
            dead.setMaxAttempts(1);
            assertEquals("DEAD", queue.fail(dead, "failure"));
            queue.requeueDead(dead.getId());
            assertEquals("PROCESSING", db.queryForObject("SELECT status FROM kb_document", String.class));
            assertEquals(1, queue.depth());
        }
    }

    private byte[] scan() throws Exception {
        var image = new BufferedImage(1200, 260, BufferedImage.TYPE_INT_RGB);
        var graphics = image.createGraphics();
        graphics.setColor(Color.WHITE);
        graphics.fillRect(0, 0, 1200, 260);
        graphics.setColor(Color.BLACK);
        graphics.setFont(new Font("SansSerif", Font.PLAIN, 70));
        graphics.drawString("文档解析 2026", 100, 140);
        graphics.dispose();
        try (var pdf = new PDDocument(); var out = new ByteArrayOutputStream()) {
            pdf.addPage(new PDPage());
            var page = new PDPage(new PDRectangle(480, 104));
            pdf.addPage(page);
            try (var stream = new PDPageContentStream(pdf, page)) {
                stream.drawImage(LosslessFactory.createFromImage(pdf, image), 0, 0, 480, 104);
            }
            pdf.save(out);
            return out.toByteArray();
        }
    }
}
