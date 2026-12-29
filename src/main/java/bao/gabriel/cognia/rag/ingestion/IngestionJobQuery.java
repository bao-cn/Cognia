package bao.gabriel.cognia.rag.ingestion;

import bao.gabriel.cognia.common.api.PageResult;
import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.service.SiteSettingService;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

@Service
@RequiredArgsConstructor
public class IngestionJobQuery {
    private final JdbcTemplate jdbc;
    private final SiteSettingService site;
    private static final String FROM = """
             FROM sys_ingestion_job j
             LEFT JOIN kb_document d ON d.id = j.document_id
             LEFT JOIN kb_channel c ON c.id = j.channel_id
            """;
    private static final String SELECT = """
            SELECT j.id, j.document_id, j.channel_id, d.name AS document_name, c.name AS channel_name,
                   j.step,j.status,j.attempts,j.max_attempts,j.created_at,j.started_at,j.finished_at,j.available_at,
                   (j.status='DEAD' AND d.id IS NOT NULL AND d.status <> 'DELETED'
                      AND (j.step='VISUAL' OR d.status='FAILED') AND NOT EXISTS
                      (SELECT 1 FROM sys_ingestion_job newer WHERE newer.document_id=j.document_id AND newer.id>j.id)) AS can_requeue,
                   extract(epoch FROM (coalesce(j.finished_at,localtimestamp)-j.started_at))*1000 AS elapsed_ms,
            """;

    public record Row(String id, String documentId, String documentName, String channelId, String channelName,
                      String step, String status, int attempts, int maxAttempts, String errorMessage,
                      String createdAt, String startedAt, String finishedAt, String availableAt, Long elapsedMs,
                      boolean canRequeue) {}
    public record Detail(Row job, String leaseOwner, String leaseUntil, String documentStatus, String contentType,
                         Long fileSize, Integer version, String processedAt, int chunks, int embeddedChunks,
                         String embeddingModels, int visuals) {}

    public PageResult<Row> page(int page, int size, String status, String step, String query) {
        if (page < 1 || size < 1 || size > 100 || query.length() > 128
                || !List.of("", "QUEUED", "RUNNING", "SUCCEEDED", "DEAD", "CANCELLED").contains(status)
                || !List.of("", "PARSE", "EMBED", "VISUAL").contains(step))
            throw BusinessException.badRequest("任务分页或筛选参数不正确");
        String where = " WHERE TRUE";
        var args = new ArrayList<Object>();
        if (!status.isEmpty()) { where += " AND j.status=?"; args.add(status); }
        if (!step.isEmpty()) { where += " AND j.step=?"; args.add(step); }
        if (!query.isBlank()) {
            where += " AND (j.id::text=? OR j.document_id::text=? OR strpos(lower(d.name),lower(?))>0 OR strpos(lower(c.name),lower(?))>0)";
            for (int i=0;i<4;i++) args.add(query.strip());
        }
        long total = jdbc.queryForObject("SELECT count(*) " + (query.isBlank() ? "FROM sys_ingestion_job j" : FROM)
                + where, Long.class, args.toArray());
        if (total == 0) return PageResult.empty(1, size);
        long current = Math.min(page, (total + size - 1) / size);
        args.add(size);
        args.add((current - 1) * size);
        var rows = jdbc.query(SELECT + " left(j.error_message,120) AS error_message " + FROM + where
                + " ORDER BY j.id DESC LIMIT ? OFFSET ?", (rs,n) -> row(rs), args.toArray());
        return PageResult.of(rows, total, current, size);
    }

    @Transactional(readOnly = true)
    public Detail detail(Long id) {
        // Chunk and image counts describe the current document version, never a historical snapshot.
        String fields = """
                j.error_message,j.lease_owner,j.lease_until,d.status AS doc_status,d.content_type,d.size,d.version,d.processed_at,
                (SELECT count(*) FROM document_visual v WHERE v.document_id=d.id AND v.version=d.version) AS visuals,
                counts.*
                """;
        return jdbc.query(SELECT + fields + FROM + """
                LEFT JOIN LATERAL (
                    SELECT count(*) AS chunks,
                           count(*) FILTER (WHERE embedding IS NOT NULL AND embedding_status='READY') AS embedded,
                           string_agg(DISTINCT embedding_model, ', ') AS models
                    FROM document_chunk dc WHERE dc.document_id=d.id AND dc.version=d.version
                ) counts ON TRUE WHERE j.id=?
                """, (rs,n) -> new Detail(row(rs), rs.getString("lease_owner"), time(rs,"lease_until"),
                rs.getString("doc_status"), rs.getString("content_type"), rs.getObject("size",Long.class),
                rs.getObject("version",Integer.class), time(rs,"processed_at"), rs.getInt("chunks"),
                rs.getInt("embedded"),rs.getString("models"),rs.getInt("visuals")), id).stream().findFirst()
                .orElseThrow(() -> BusinessException.notFound("任务不存在或已被清理"));
    }

    private Row row(ResultSet rs) throws SQLException {
        return new Row(rs.getString("id"),rs.getString("document_id"),rs.getString("document_name"),
                rs.getString("channel_id"),rs.getString("channel_name"),rs.getString("step"),rs.getString("status"),
                rs.getInt("attempts"),Math.max(1,rs.getInt("max_attempts")),rs.getString("error_message"),
                time(rs,"created_at"),time(rs,"started_at"),time(rs,"finished_at"),time(rs,"available_at"),
                rs.getObject("elapsed_ms")==null ? null : Math.max(0,rs.getLong("elapsed_ms")),rs.getBoolean("can_requeue"));
    }

    private String time(ResultSet rs, String field) throws SQLException {
        return site.formatDateTime(rs.getObject(field,LocalDateTime.class));
    }
}
