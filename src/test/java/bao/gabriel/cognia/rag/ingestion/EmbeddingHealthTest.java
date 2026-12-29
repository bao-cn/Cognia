package bao.gabriel.cognia.rag.ingestion;

import bao.gabriel.cognia.rag.ingestion.EmbeddingHealthService.Snapshot;
import bao.gabriel.cognia.system.service.AlertRecipientService;
import bao.gabriel.cognia.system.service.EmailService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class EmbeddingHealthTest {
    @Test
    void noTrafficIsUnknownAndTheRateAndStreakAreIndependentTriggers() {
        var idle = new Snapshot(0, 0, 0);
        assertNull(idle.successRate());
        assertFalse(idle.unhealthy(3));
        assertFalse(new Snapshot(10, 1, 0).unhealthy(3));
        assertTrue(new Snapshot(9, 1, 0).unhealthy(3));
        var highRate = new Snapshot(100, 4, 3);
        assertEquals(96.0, highRate.successRate());
        assertTrue(highRate.unhealthy(3));
        assertFalse(highRate.unhealthy(4));
    }

    @Test
    void monitorSkipsIdleAndRecoveredWindowsAndReportsTheCurrentStreakOnce() {
        var setting = new IngestionSetting();
        setting.setAlertEmailEnabled(true);
        setting.setHealthFailureThreshold(3);
        var settings = mock(IngestionSettingService.class);
        when(settings.get()).thenReturn(setting);
        var metrics = mock(IngestionMetricsService.class);
        when(metrics.jobOutcomes()).thenReturn(new IngestionMetricsService.JobOutcomes(0, 0));
        var health = mock(EmbeddingHealthService.class);
        when(health.snapshot()).thenReturn(new Snapshot(0, 0, 0), new Snapshot(100, 4, 0),
                new Snapshot(100, 4, 3));
        var mail = mock(EmailService.class);
        var recipients = mock(AlertRecipientService.class);
        when(recipients.opsEmails("OPS", null)).thenReturn(List.of("test@example.invalid"));
        var monitor = new IngestionAlertMonitor(settings, metrics, mock(IngestionQueueService.class),
                health, mail, recipients);
        monitor.check();
        monitor.check();
        verifyNoInteractions(mail);
        monitor.check();
        monitor.check();
        verify(health, times(4)).snapshot();
        verify(mail).sendAlert(eq("test@example.invalid"), eq("Embedding 服务健康度异常"),
                argThat(body -> body.contains("调用 100 次，失败 4 次") && body.contains("当前连续失败 3 次")));
        verifyNoMoreInteractions(mail);
    }

    @Test
    void cooldownIsAppliedOnlyToRecipientsWithSuccessfulDelivery() {
        var setting = new IngestionSetting();
        setting.setAlertEmailEnabled(true);
        var settings = mock(IngestionSettingService.class);
        when(settings.get()).thenReturn(setting);
        var metrics = mock(IngestionMetricsService.class);
        when(metrics.jobOutcomes()).thenReturn(new IngestionMetricsService.JobOutcomes(0, 0));
        var health = mock(EmbeddingHealthService.class);
        when(health.snapshot()).thenReturn(new Snapshot(4, 4, 4));
        var mail = mock(EmailService.class);
        var recipients = mock(AlertRecipientService.class);
        when(recipients.opsEmails("OPS", null)).thenReturn(List.of("a@example.invalid", "b@example.invalid"));
        doThrow(new IllegalStateException()).doNothing().when(mail)
                .sendAlert(eq("a@example.invalid"), anyString(), anyString());
        var monitor = new IngestionAlertMonitor(settings, metrics, mock(IngestionQueueService.class),
                health, mail, recipients);
        monitor.check();
        verify(mail).sendAlert(eq("b@example.invalid"), anyString(), anyString());
        monitor.check();
        monitor.check();
        verify(mail, times(2)).sendAlert(eq("a@example.invalid"), anyString(), anyString());
        verifyNoMoreInteractions(mail);
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "COGNIA_INGESTION_TEST_JDBC", matches = "jdbc:postgresql:.*")
    void postgresExcludesStaleCallsAndCountsOnlyTheUninterruptedTail() {
        try (var source = new SingleConnectionDataSource(System.getenv("COGNIA_INGESTION_TEST_JDBC"), true)) {
            var db = new JdbcTemplate(source);
            var health = new EmbeddingHealthService(mock(EmbeddingHealthMapper.class), db);
            db.execute("""
                    CREATE TEMP TABLE sys_embedding_health (
                        id bigserial, success boolean, create_time timestamp, model_label text, latency_ms bigint
                    );
                    CREATE TEMP TABLE sys_ingestion_job (
                        id bigint, document_id bigint, channel_id bigint, step text, status text, attempts int,
                        error_message text, created_at timestamp, started_at timestamp, finished_at timestamp
                    )
                    """);
            var settings = mock(IngestionSettingService.class);
            when(settings.get()).thenReturn(new IngestionSetting());
            var metrics = new IngestionMetricsService(db, health, mock(VectorIndexService.class), settings);
            db.update("""
                    INSERT INTO sys_embedding_health(success, create_time)
                    SELECT i > 4, LOCALTIMESTAMP - INTERVAL '2 days' FROM generate_series(1,14) i ORDER BY i
                    """);
            assertEquals(new Snapshot(0, 0, 0), health.snapshot());
            var idle = metrics.metrics();
            assertNull(idle.get("embeddingSuccessRate"));
            assertNull(idle.get("embeddingHealthy"));
            db.update("""
                    INSERT INTO sys_embedding_health(success, create_time)
                    SELECT i BETWEEN 2 AND 97, LOCALTIMESTAMP - INTERVAL '2 minutes'
                    FROM generate_series(1,100) i ORDER BY i
                    """);
            assertEquals(new Snapshot(100, 4, 3), health.snapshot());
            var alert = metrics.metrics();
            assertEquals(96.0, alert.get("embeddingSuccessRate"));
            assertEquals(false, alert.get("embeddingHealthy"));
            assertEquals(3, alert.get("consecutiveFailures"));
            db.update("INSERT INTO sys_embedding_health(success, create_time) VALUES (true, LOCALTIMESTAMP)");
            assertEquals(new Snapshot(101, 4, 0), health.snapshot());
            assertEquals(true, metrics.metrics().get("embeddingHealthy"));
            db.update("""
                    INSERT INTO sys_embedding_health(success, create_time)
                    SELECT false, LOCALTIMESTAMP FROM generate_series(1,25)
                    """);
            assertEquals(25, health.snapshot().consecutiveFailures());
        }
    }
}
