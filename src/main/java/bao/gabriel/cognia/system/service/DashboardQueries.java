package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.api.PageQuery;
import bao.gabriel.cognia.common.api.PageResult;
import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.dto.dashboard.AdminDashboardResponse.TrendPoint;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;

/** Read-only drill-downs over existing events. No prompt, response, stack trace or raw provider error. */
@Service
@RequiredArgsConstructor
public class DashboardQueries {
    private final JdbcTemplate jdbc;

    public enum Group { USER, MODEL }
    public enum Order { TOKENS, REQUESTS, ERRORS }
    public enum Filter { ALL, FAILED, SUCCESS, TRUNCATED, SLOWEST, EMPTY, REFUSED }
    public enum Feed { JOBS, EMBEDDING, TASKS }
    public record Usage(String key, String name, long requests, long calls, long errors, long inputTokens,
                        long outputTokens, long embeddingTokens, long avgDurationMs) {}
    public record Request(String id, String time, String modelName, String status, String errorType, String errorCode,
                          String traceId, long durationMs, long retrievalMs, long rerankMs, int rounds,
                          int inputTokens, int outputTokens, boolean retrievalUsed, boolean retrievalHit) {}
    public record Event(String id, String time, String subject, String status, String detail, Long durationMs) {}

    public static final String UNRESOLVED_JOB = """
            j.status='DEAD' AND EXISTS (
                SELECT 1 FROM kb_document d WHERE d.id=j.document_id AND d.status<>'DELETED')
            AND NOT EXISTS (SELECT 1 FROM sys_ingestion_job k
                            WHERE k.document_id=j.document_id AND k.id>j.id)
            """;
    private static final String QA = " FROM sys_metric_event m WHERE m.event_type='QA' ";
    private static final String MODEL = "COALESCE(m.model_name,'unknown')";
    private static final String MODEL_KEY = "COALESCE(m.model_id::text,'?') || '/' || " + MODEL;
    private static final String USER = """
            CASE WHEN u.username IS NULL THEN COALESCE('用户 #' || m.user_id::text, '匿名用户')
                 WHEN NULLIF(u.nickname,'') IS NULL OR u.nickname=u.username THEN u.username
                 ELSE u.nickname || ' (@' || u.username || ')' END
            """;

    public List<TrendPoint> trends(LocalDate start, LocalDate end) {
        if (start == null || end == null || start.isAfter(end) || ChronoUnit.DAYS.between(start, end) >= 366) {
            throw BusinessException.badRequest("请选择有效日期，最多查询 366 天");
        }
        var points = new HashMap<LocalDate, TrendPoint>();
        jdbc.query("""
                SELECT create_time::date AS day, count(*), count(*) FILTER (WHERE retrieval_used), sum(llm_rounds)
                FROM sys_metric_event WHERE event_type='QA' AND create_time >= ? AND create_time < ?
                GROUP BY 1
                """, rs -> {
            LocalDate date = rs.getObject(1, LocalDate.class);
            points.put(date, new TrendPoint(date.toString(), rs.getLong(2), rs.getLong(3), rs.getLong(4)));
        }, start.atStartOfDay(), end.plusDays(1).atStartOfDay());
        return start.datesUntil(end.plusDays(1))
                .map(day -> points.getOrDefault(day, new TrendPoint(day.toString(), 0, 0, 0))).toList();
    }

    public PageResult<Usage> usage(Group group, Order order, String keyword, PageQuery page) {
        boolean user = group == Group.USER;
        String key = user ? "COALESCE(m.user_id::text,'?')" : MODEL_KEY;
        String name = user ? USER : MODEL;
        String sql = "SELECT " + key + " AS group_key, " + name + """
                 AS name, count(*) AS requests, sum(m.llm_rounds) AS calls,
                 count(*) FILTER (WHERE m.status='FAILED') AS errors, sum(m.input_tokens) AS inputs,
                 sum(m.output_tokens) AS outputs, sum(m.embedding_tokens) AS embeddings, avg(m.duration_ms) AS duration
                 FROM sys_metric_event m
                """ + (user ? " LEFT JOIN sys_user u ON u.id=m.user_id " : "")
                + " WHERE m.event_type='QA' GROUP BY 1,2";
        String sort = switch (order) {
            case TOKENS -> "inputs + outputs DESC";
            case REQUESTS -> "requests DESC";
            case ERRORS -> "errors DESC, requests DESC";
        };
        return page("SELECT * FROM (" + sql + ") usage_rows WHERE strpos(lower(name),lower(?))>0",
                List.of(clean(keyword)), sort + ", group_key", page, (rs, i) -> new Usage(
                        rs.getString(1), rs.getString(2), rs.getLong(3), rs.getLong(4), rs.getLong(5),
                        rs.getLong(6), rs.getLong(7), rs.getLong(8), rs.getLong(9)));
    }

    public PageResult<Request> requests(Filter filter, String model, String error, String keyword, PageQuery page) {
        String sql = "SELECT m.id, m.create_time, " + MODEL + """
                , m.status, m.error_type, m.error_code, m.trace_id, m.duration_ms, m.retrieval_duration_ms,
                m.rerank_duration_ms, m.llm_rounds, m.input_tokens, m.output_tokens, m.retrieval_used, m.retrieval_hit
                """ + QA;
        List<Object> args = new ArrayList<>();
        if (model != null && !model.isEmpty()) {
            sql += " AND " + MODEL_KEY + " = ?";
            args.add(model);
        }
        if (error != null && !error.isEmpty()) {
            sql += " AND m.status='FAILED' AND coalesce(m.error_type,'UNKNOWN')=?";
            args.add(error);
        }
        sql += switch (filter) {
            case SUCCESS, FAILED, TRUNCATED -> " AND m.status='" + filter.name() + "'";
            case EMPTY -> " AND m.retrieval_used AND NOT m.retrieval_hit";
            case REFUSED -> " AND m.refused";
            case SLOWEST -> " AND m.status='SUCCESS' AND m.duration_ms IS NOT NULL";
            default -> "";
        };
        if (!clean(keyword).isEmpty()) {
            sql += " AND strpos(lower(concat_ws(' ',m.id," + MODEL + ",m.error_type,m.error_code,m.trace_id)),lower(?))>0";
            args.add(clean(keyword));
        }
        String order = filter == Filter.SLOWEST ? "duration_ms DESC, id DESC" : "create_time DESC, id DESC";
        return page(sql, args, order, page, (rs, i) -> new Request(rs.getString(1), time(rs.getTimestamp(2)),
                rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7),
                rs.getLong(8), rs.getLong(9), rs.getLong(10), rs.getInt(11), rs.getInt(12), rs.getInt(13),
                rs.getBoolean(14), rs.getBoolean(15)));
    }

    public PageResult<Event> events(Feed feed, String keyword, String status, PageQuery page) {
        String source = switch (feed) {
            case JOBS -> """
                    SELECT j.id, j.created_at AS ts, j.step || ' · 文档 #' || j.document_id AS subject,
                           j.status, concat('尝试 ', j.attempts, '/', greatest(j.max_attempts, 1),
                             CASE WHEN j.status='QUEUED' THEN ' · 可领取 ' || to_char(j.available_at,'MM-DD HH24:MI:SS')
                                  WHEN j.status='RUNNING' AND j.lease_until < now() THEN ' · 租约到期'
                                  WHEN j.status='DEAD' AND EXISTS (SELECT 1 FROM sys_ingestion_job k
                                    WHERE k.document_id=j.document_id AND k.id>j.id) THEN ' · 已有后续任务' END) AS detail,
                           extract(epoch FROM (j.finished_at - j.started_at)) * 1000 AS duration
                    FROM sys_ingestion_job j
                    """;
            case EMBEDDING -> """
                    SELECT id, create_time AS ts, coalesce(model_label,'unknown') AS subject,
                           CASE WHEN success THEN 'SUCCESS' ELSE 'FAILED' END AS status,
                           CASE WHEN success THEN '完成' WHEN error_message LIKE '%超时%' OR error_message ILIKE '%timeout%'
                                THEN '请求超时' WHEN error_message LIKE '%维度%' THEN '向量维度异常'
                                WHEN error_message LIKE '%连接%' THEN '连接失败' WHEN error_message LIKE '%HTTP 429%'
                                THEN '请求限流' ELSE '调用失败' END AS detail, latency_ms AS duration
                    FROM sys_embedding_health
                    """;
            case TASKS -> """
                    SELECT id, create_time AS ts, replace(description,'执行计划任务：','') AS subject,
                           status, '计划任务执行' AS detail, duration_ms AS duration
                    FROM sys_audit_log WHERE module='计划任务' AND action='RUN' AND user_id IS NULL
                    """;
        };
        boolean unresolved = feed == Feed.JOBS && "UNRESOLVED".equals(status);
        if (unresolved) source += " WHERE " + UNRESOLVED_JOB;
        String sql = "SELECT * FROM (" + source + ") events WHERE strpos(lower(concat_ws(' ',id,subject)),lower(?))>0";
        List<Object> args = new ArrayList<>(List.of(clean(keyword)));
        if ("ACTIVE".equals(status) && feed == Feed.JOBS) sql += " AND status IN ('QUEUED','RUNNING')";
        else if (!unresolved && status != null && !status.isBlank()) {
            sql += " AND status=?";
            args.add(status);
        }
        return page(sql, args, "ts DESC, id DESC", page,
                (rs, i) -> new Event(rs.getString(1), time(rs.getTimestamp(2)), rs.getString(3),
                        rs.getString(4), rs.getString(5), rs.getObject(6) == null ? null : rs.getLong(6)));
    }

    private String clean(String keyword) {
        String value = keyword == null ? "" : keyword.strip();
        if (value.length() > 160) throw BusinessException.badRequest("搜索内容不能超过 160 字符");
        return value;
    }

    private String time(java.sql.Timestamp value) {
        return value.toLocalDateTime().format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
    }

    // Only internal SQL fragments are composed here. Search terms and identifiers are always bound values.
    private <T> PageResult<T> page(String sql, List<?> args, String order, PageQuery page, RowMapper<T> mapper) {
        long number = page.getPage(), size = page.getSize();
        if (number < 1 || size < 1 || size > 100 || number > Long.MAX_VALUE / size) {
            throw BusinessException.badRequest("分页参数无效");
        }
        var params = new ArrayList<Object>(args);
        params.add(size);
        params.add((number - 1) * size);
        long[] total = {0};
        var rows = jdbc.query("SELECT result.*, count(*) OVER () AS total_rows FROM (" + sql
                + ") result ORDER BY " + order + " LIMIT ? OFFSET ?", (rs, i) -> {
            total[0] = rs.getLong("total_rows");
            return mapper.mapRow(rs, i);
        }, params.toArray());
        if (rows.isEmpty() && number > 1) {
            total[0] = jdbc.queryForObject("SELECT count(*) FROM (" + sql + ") result", Long.class, args.toArray());
        }
        return PageResult.of(rows, total[0], number, size);
    }
}
