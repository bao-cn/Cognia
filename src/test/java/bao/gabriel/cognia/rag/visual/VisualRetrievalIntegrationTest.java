package bao.gabriel.cognia.rag.visual;

import bao.gabriel.cognia.common.ai.OpenAiCompatibleClient;
import bao.gabriel.cognia.common.document.DocumentTextExtractor;
import bao.gabriel.cognia.common.ocr.OcrService;
import bao.gabriel.cognia.rag.ingestion.*;
import bao.gabriel.cognia.rag.service.EmbeddingService;
import bao.gabriel.cognia.rag.service.ImageCaptionService;
import bao.gabriel.cognia.rag.service.RagCacheService;
import bao.gabriel.cognia.system.service.impl.DocumentIngestionServiceImpl;
import bao.gabriel.cognia.rag.service.impl.RetrievalServiceImpl;
import bao.gabriel.cognia.system.entity.*;
import bao.gabriel.cognia.system.mapper.KbDocumentMapper;
import bao.gabriel.cognia.system.service.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named = "COGNIA_INGESTION_TEST_JDBC", matches = "jdbc:postgresql:.*")
class VisualRetrievalIntegrationTest {
    @Test
    void realPgvectorAndLocalHttpProvider() throws Exception {
        var client = new OpenAiCompatibleClient();
        var requests = new CopyOnWriteArrayList<JsonNode>();
        var http = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        http.createContext("/v1/embeddings", exchange -> {
            try (exchange) {
                requests.add(client.mapper().readTree(exchange.getRequestBody()));
                byte[] body = ("{\"data\":[{\"embedding\":[1" + ",0".repeat(511) + "]}]}").getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, body.length);
                exchange.getResponseBody().write(body);
            }
        });
        http.start();
        try (var source = new SingleConnectionDataSource(System.getenv("COGNIA_INGESTION_TEST_JDBC"), true)) {
            var db = new JdbcTemplate(source);
            temporarySchema(db);
            var model = mock(ModelConfigService.ResolvedModel.class);
            when(model.modelType()).thenReturn(ModelConfig.TYPE_VISUAL);
            when(model.id()).thenReturn(4L);
            when(model.modelId()).thenReturn("clip");
            when(model.dimension()).thenReturn(512);
            when(model.baseUrl()).thenReturn("http://127.0.0.1:" + http.getAddress().getPort());
            var models = mock(ModelConfigService.class);
            when(models.resolveModel(4L)).thenReturn(model);
            var encoder = new VisualEmbeddingService(models, client);
            var setting = new RagSetting();
            setting.setVisualEmbeddingEnabled(true);
            setting.setVisualEmbeddingModelId(4L);
            var settings = mock(RagSettingService.class);
            when(settings.getSetting()).thenReturn(setting);
            var storage = mock(MinioStorageService.class);
            var doc = new KbDocument();
            doc.setId(1L);
            doc.setChannelId(2L);
            doc.setStatus("READY");
            doc.setVersion(1);
            doc.setName("diagram.md");
            doc.setObjectKey("diagram");
            when(storage.readObject("diagram")).thenReturn("![one](data:image/png;base64,YWJj)".getBytes());
            var documents = mock(KbDocumentMapper.class);
            when(documents.selectById(1L)).thenReturn(doc);
            var ingestion = mock(IngestionSettingService.class);
            when(ingestion.get()).thenReturn(new IngestionSetting());
            var queue = new IngestionQueueService(db, ingestion, mock(IngestionJobMapper.class));
            var index = new VisualIndexService(settings, encoder, new DocumentTextExtractor(mock(OcrService.class)),
                    storage, documents, queue, db);
            var sql = new NamedParameterJdbcTemplate(db);
            var visual = new VisualSearchService(encoder, sql, index);
            var text = mock(EmbeddingService.class);
            when(text.activeModelLabel()).thenReturn("text");
            var tx = new TransactionTemplate(new DataSourceTransactionManager(source));
            var retrieval = new RetrievalServiceImpl(text, visual, tx, settings, models, sql, client, ingestion, mock(ToolSettingService.class));

            assertEquals(1, index.enqueueMissing(2L));
            var job = queue.claim("visual-worker");
            assertEquals("VISUAL", job.getStep());
            index.index(job);
            assertEquals(0, index.enqueueMissing(2L));
            assertEquals(512, db.queryForObject("SELECT vector_dims(embedding) FROM document_visual", Integer.class));
            assertEquals("YWJj", requests.getFirst().at("/input/0/image").asText());
            assertEquals(512, requests.getFirst().path("dimensions").asInt());
            assertTrue(visual.search(setting, "diagram", null, 8L, List.of(2L), 4).isEmpty());
            assertTrue(visual.search(setting, "diagram", null, 7L, List.of(3L), 4).isEmpty());
            assertEquals(1, requests.size());
            var hits = retrieval.retrieve("diagram", new float[]{1, 0}, 7L, List.of(2L));
            assertEquals("diagram", requests.getLast().at("/input/0/text").asText());
            assertEquals(1, hits.size());
            assertTrue(hits.getFirst().expired());
            assertEquals("text result", hits.getFirst().chunkText());
            assertEquals(2.0 / 61, hits.getFirst().score(), 0.000001);
            assertNotNull(hits.getFirst().visual());
            assertTrue(visual.originals(setting, hits, 7L).isEmpty());
            setting.setVisualContextEnabled(true);
            assertTrue(visual.originals(setting, hits, 8L).isEmpty());
            assertEquals("data:image/png;base64,YWJj", visual.originals(setting, hits, 7L).get(1));
            var byImage = retrieval.retrieveOutcome("", null, 7L, List.of(2L), 4, false, "data:image/png;base64,QUJD");
            assertEquals("QUJD", requests.getLast().at("/input/0/image").asText());
            assertEquals(1, byImage.chunks().size());
            when(storage.readObject("diagram")).thenReturn("![one](data:image/png;base64,QUJD)".getBytes());
            assertTrue(visual.originals(setting, hits, 7L).isEmpty());

            db.update("UPDATE kb_channel SET owner_type='TEAM'");
            assertTrue(visual.originals(setting, hits, 7L).isEmpty());
            db.update("INSERT INTO sys_team_member VALUES (7,8)");
            assertEquals(1, visual.search(setting, "diagram", null, 8L, List.of(2L), 4).size());
            db.update("UPDATE kb_channel SET is_public=true");
            assertEquals(1, visual.search(setting, "diagram", null, null, List.of(2L), 4).size());
            db.update("UPDATE kb_document SET version=2");
            assertTrue(visual.search(setting, "diagram", null, 7L, List.of(2L), 4).isEmpty());
            db.update("UPDATE kb_document SET version=1, status='DELETED'");
            assertTrue(visual.search(setting, "diagram", null, 7L, List.of(2L), 4).isEmpty());
            db.update("UPDATE kb_document SET status='READY'");
            db.update("UPDATE document_visual SET model_id=99");
            assertTrue(visual.search(setting, "diagram", null, 7L, List.of(2L), 4).isEmpty());
            db.update("UPDATE document_visual SET model_id=4");
            when(model.dimension()).thenReturn(768);
            assertTrue(visual.search(setting, "diagram", null, 7L, List.of(2L), 4).isEmpty());
            when(model.dimension()).thenReturn(512);
            // A standalone image without OCR or caption must still reach the visual queue.
            db.update("INSERT INTO kb_document(id,version,channel_id,name,object_key,status) VALUES(2,1,2,'photo.png','photo','PENDING')");
            var photo = new KbDocument();
            photo.setId(2L);
            photo.setChannelId(2L);
            photo.setStatus("PENDING");
            photo.setObjectKey("photo");
            photo.setName("photo.png");
            photo.setVersion(1);
            when(documents.selectById(2L)).thenReturn(photo);
            when(storage.readObject("photo")).thenReturn(new byte[]{1,2,3});
            var pipeline = new DocumentIngestionServiceImpl(documents, storage, new DocumentStateMachine(), settings,
                    text, db, mock(RagCacheService.class), new DocumentTextExtractor(mock(OcrService.class)),
                    mock(ImageCaptionService.class), queue, mock(DocumentProcessingNotifier.class));
            pipeline.ingest(2L);
            pipeline.parse(queue.claim("test"));
            var visualJob = queue.claim("test");
            assertEquals("VISUAL", visualJob.getStep());
            index.index(visualJob);
            assertEquals(1, db.queryForObject("SELECT count(*) FROM document_visual WHERE document_id=2", Integer.class));
            assertEquals(0, db.queryForObject("SELECT count(*) FROM document_chunk WHERE document_id=2", Integer.class));
            db.update("DELETE FROM kb_document WHERE id=2");
            assertEquals(0, db.queryForObject("SELECT count(*) FROM document_visual WHERE document_id=2", Integer.class));
            when(models.resolveModel(4L)).thenThrow(new IllegalStateException("offline"));
            var fallback = retrieval.retrieve("diagram", new float[]{1, 0}, 7L, List.of(2L));
            assertNull(fallback.getFirst().visual());
            assertEquals("text result", fallback.getFirst().chunkText());
            assertTrue(queue.enqueue(1L, 2L, "VISUAL"));
            var failed = queue.claim("test");
            failed.setMaxAttempts(1);
            assertEquals("VISUAL_DEAD", queue.fail(failed, "offline"));
            assertEquals("READY", db.queryForObject("SELECT status FROM kb_document", String.class));
            queue.requeueDead(failed.getId());
            assertEquals("READY", db.queryForObject("SELECT status FROM kb_document", String.class));
            assertEquals(1, queue.depth());
        } finally {
            http.stop(0);
        }
    }

    private void temporarySchema(JdbcTemplate db) throws Exception {
        db.execute("""
                CREATE TEMP TABLE sys_ingestion_job (id bigserial, document_id bigint, channel_id bigint,
                    step text, status text, attempts int, max_attempts int, available_at timestamp,
                    lease_owner text, lease_until timestamp, error_message text, created_at timestamp,
                    started_at timestamp, finished_at timestamp);
                CREATE TEMP TABLE kb_folder (id bigint, parent_id bigint, name text);
                CREATE TEMP TABLE sys_team_member (team_id bigint, user_id bigint);
                CREATE TEMP TABLE kb_channel (id bigint, name text, slug text, owner_type text, owner_id bigint, is_public boolean);
                CREATE TEMP TABLE kb_document (id bigint PRIMARY KEY, version int, channel_id bigint, folder_id bigint,
                    name text, object_key text, title text, author text, document_type text, status text, expiration_time timestamp,
                    processed_at timestamp, update_time timestamp, error_message text);
                CREATE TEMP TABLE document_chunk (id bigserial, document_id bigint, chunk_text text, chunk_index int,
                    embedding_model text, embedding vector(2), embedding_status text, page_number int, title text,
                    author text, document_type text, s3_path text, expiration_time timestamp, version int);
                INSERT INTO kb_channel VALUES(2,'channel','slug','USER',7,false);
                INSERT INTO kb_document VALUES(1,1,2,NULL,'diagram.md','diagram','Diagram','Author','md','READY',now()-interval '1 day',null,null,null);
                INSERT INTO document_chunk VALUES(1,1,'text result',0,'text','[1,0]','READY',1,'Diagram','Author','md',
                    'diagram',now()-interval '1 day',1);
                ALTER TABLE kb_document ADD COLUMN visual_index_key text;
                CREATE TEMP TABLE document_visual (
                    id bigserial PRIMARY KEY, document_id bigint REFERENCES kb_document(id) ON DELETE CASCADE,
                    version int, page_number int, image_index int, image_hash text, model_id bigint,
                    dimension int, embedding vector CHECK (vector_dims(embedding) = dimension),
                    UNIQUE (document_id, version, page_number, image_index));
                """);
    }
}
