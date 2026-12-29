package bao.gabriel.cognia.rag.ingestion;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;

@Slf4j
@Service
@RequiredArgsConstructor
public class EmbeddingHealthService {
    private final EmbeddingHealthMapper mapper;
    private final JdbcTemplate jdbcTemplate;

    public void record(String modelLabel, boolean success, long latencyMs, String error) {
        EmbeddingHealth health = new EmbeddingHealth();
        health.setModelLabel(modelLabel);
        health.setSuccess(success);
        health.setLatencyMs(latencyMs);
        health.setErrorMessage(error == null ? null : truncate(error, 900));
        health.setCreateTime(LocalDateTime.now());
        try { mapper.insert(health); } catch (Exception ex) { log.debug("embedding health insert failed: {}", ex.getMessage()); }
    }

    public record Snapshot(int calls, int failures, int consecutiveFailures) {
        public Double successRate() {
            return calls == 0 ? null : 100.0 * (calls - failures) / calls;
        }

        public boolean unhealthy(int threshold) {
            return calls > 0 && (successRate() < 90 || consecutiveFailures >= threshold);
        }
    }

    /** Reading newest first, only failures before the first success belong to the current streak. */
    public Snapshot snapshot() {
        return jdbcTemplate.queryForObject("""
                SELECT count(*), count(*) FILTER (WHERE NOT success),
                       count(*) FILTER (WHERE successes_seen = 0)
                FROM (
                    SELECT success, count(*) FILTER (WHERE success) OVER (
                        ORDER BY create_time DESC, id DESC ROWS UNBOUNDED PRECEDING
                    ) AS successes_seen
                    FROM sys_embedding_health
                    WHERE create_time > LOCALTIMESTAMP - INTERVAL '10 minutes'
                      AND create_time <= LOCALTIMESTAMP
                ) recent
                """, (rs, row) -> new Snapshot(rs.getInt(1), rs.getInt(2), rs.getInt(3)));
    }

    private String truncate(String value, int max) { return value.length() <= max ? value : value.substring(0, max); }
}
