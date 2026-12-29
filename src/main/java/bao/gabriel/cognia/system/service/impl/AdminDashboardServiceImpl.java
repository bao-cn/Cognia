package bao.gabriel.cognia.system.service.impl;

import bao.gabriel.cognia.system.dto.dashboard.AdminDashboardResponse;
import bao.gabriel.cognia.system.dto.dashboard.AdminDashboardResponse.*;
import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.dto.dashboard.ChannelInsightsResponse;
import bao.gabriel.cognia.system.dto.dashboard.ChannelInsightsResponse.TopDocument;
import bao.gabriel.cognia.system.mapper.TeamMemberMapper;
import bao.gabriel.cognia.system.service.AdminDashboardService;
import bao.gabriel.cognia.system.service.DashboardQueries;
import bao.gabriel.cognia.common.api.PageQuery;
import bao.gabriel.cognia.rag.ingestion.EmbeddingHealthService;
import bao.gabriel.cognia.rag.ingestion.IngestionMetricsService;
import bao.gabriel.cognia.rag.ingestion.IngestionSettingService;
import bao.gabriel.cognia.system.service.ChannelService;
import bao.gabriel.cognia.system.service.NotificationSseService;
import bao.gabriel.cognia.system.service.ObjectStorageService;
import bao.gabriel.cognia.system.service.SiteSettingService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.redis.connection.RedisConnection;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class AdminDashboardServiceImpl implements AdminDashboardService {
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("yyyy-MM-dd");
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final JdbcTemplate jdbc;
    private final DashboardQueries details;
    private final IngestionMetricsService ingestion;
    private final EmbeddingHealthService embedding;
    private final IngestionSettingService settings;
    private final StringRedisTemplate redis;
    private final NotificationSseService sseService;
    private final ObjectStorageService objectStorageService;
    private final SiteSettingService siteSettingService;
    private final ChannelService channelService;
    private final TeamMemberMapper teamMemberMapper;

    @Override
    public AdminDashboardResponse overview() {
        Map<String, Object> users = jdbc.queryForMap("""
                SELECT count(*) AS total,
                       count(*) FILTER (WHERE status = 1) AS active,
                       count(*) FILTER (WHERE status <> 1) AS banned,
                       count(*) FILTER (WHERE last_login_time IS NULL OR last_login_time < now() - interval '30 days') AS inactive,
                       count(*) FILTER (WHERE create_time >= current_date) AS today,
                       count(*) FILTER (WHERE create_time >= now() - interval '7 days') AS week,
                       count(*) FILTER (WHERE create_time >= now() - interval '30 days') AS month
                FROM sys_user WHERE is_deleted = FALSE
                """);
        Map<String, Object> channels = jdbc.queryForMap("""
                SELECT count(*) AS total,
                       count(*) FILTER (WHERE is_public) AS public_count,
                       count(*) FILTER (WHERE NOT is_public) AS private_count
                FROM kb_channel
                """);
        long files = longValue(jdbc.queryForObject("""
                SELECT count(*) FROM kb_document WHERE status <> 'DELETED'
                """, Long.class));
        long storageBytes = longValue(jdbc.queryForObject("""
                SELECT COALESCE(sum(size), 0) FROM kb_document WHERE status <> 'DELETED'
                """, Long.class));
        long conversations = longValue(jdbc.queryForObject("SELECT count(*) FROM chat_conversation", Long.class));
        long messages = longValue(jdbc.queryForObject("SELECT count(*) FROM chat_message", Long.class));
        double avgRounds = conversations == 0 ? 0 : Math.round((double) messages / conversations * 10d) / 10d;

        Map<String, Object> qa = jdbc.queryForMap("""
                SELECT count(*) AS total,
                       COALESCE(sum(CASE WHEN retrieval_used THEN 1 ELSE 0 END), 0) AS retrieval,
                       COALESCE(sum(llm_rounds), 0) AS llm,
                       count(*) FILTER (WHERE create_time >= current_date) AS today,
                       count(*) FILTER (WHERE create_time >= now() - interval '7 days') AS week,
                       count(*) FILTER (WHERE create_time >= now() - interval '30 days') AS month,
                       COALESCE(avg(CASE WHEN retrieval_used THEN CASE WHEN retrieval_hit THEN 1.0 ELSE 0.0 END END), 0) AS hit_rate,
                       COALESCE(avg(CASE WHEN retrieval_used THEN 0.0 ELSE 1.0 END), 0) AS no_retrieval_rate,
                       COALESCE(avg(CASE WHEN refused THEN 1.0 ELSE 0.0 END), 0) AS refusal_rate
                FROM sys_metric_event WHERE event_type = 'QA'
                """);
        Map<String, Object> latency = jdbc.queryForMap("""
                SELECT COALESCE(avg(retrieval_duration_ms) FILTER (WHERE retrieval_used), 0) AS avg_retrieval,
                       COALESCE(avg(rerank_duration_ms) FILTER (WHERE rerank_used), 0) AS avg_rerank,
                       COALESCE(avg(duration_ms), 0) AS avg_qa,
                       COALESCE(percentile_disc(0.5) WITHIN GROUP (ORDER BY duration_ms), 0) AS p50,
                       COALESCE(percentile_disc(0.9) WITHIN GROUP (ORDER BY duration_ms), 0) AS p90,
                       COALESCE(percentile_disc(0.99) WITHIN GROUP (ORDER BY duration_ms), 0) AS p99
                FROM sys_metric_event WHERE event_type = 'QA' AND status = 'SUCCESS'
                """);
        long retained = longValue(jdbc.queryForObject("""
                SELECT count(DISTINCT c.user_id) FROM chat_conversation c
                WHERE c.create_time >= now() - interval '7 days'
                  AND EXISTS (SELECT 1 FROM chat_conversation p WHERE p.user_id = c.user_id
                              AND p.create_time BETWEEN now() - interval '14 days' AND now() - interval '7 days')
                """, Long.class));
        long recent = longValue(jdbc.queryForObject("""
                SELECT count(DISTINCT user_id) FROM chat_conversation WHERE create_time >= now() - interval '7 days'
                """, Long.class));

        var today = java.time.LocalDate.now();
        List<TrendPoint> trends = details.trends(today.minusDays(13), today);
        List<FileTypeStat> fileTypes = jdbc.query("""
                SELECT COALESCE(NULLIF(lower(substring(name from '\\.([^.]+)$')), ''), 'other') AS type,
                       count(*) AS count, COALESCE(sum(size), 0) AS bytes
                FROM kb_document WHERE status <> 'DELETED'
                GROUP BY 1 ORDER BY count DESC LIMIT 12
                """, (rs, i) -> new FileTypeStat(rs.getString("type"), rs.getLong("count"), rs.getLong("bytes")));

        var top = new PageQuery();
        top.setSize(5);
        var models = details.usage(DashboardQueries.Group.MODEL, DashboardQueries.Order.REQUESTS, "", top)
                .records().stream().map(row -> new ModelStat(row.key(), row.name(), row.requests(), row.calls(),
                        row.inputTokens(), row.outputTokens(), row.errors(), row.avgDurationMs())).toList();
        var tokensByUser = topTokens(DashboardQueries.Group.USER, top);
        var tokensByModel = topTokens(DashboardQueries.Group.MODEL, top);

        List<ErrorCodeStat> errorCodes = jdbc.query("""
                SELECT COALESCE(error_type, 'UNKNOWN') AS error_type, count(*) AS count
                FROM sys_metric_event WHERE event_type = 'QA' AND status = 'FAILED'
                GROUP BY 1 ORDER BY count DESC
                """, (rs, i) -> new ErrorCodeStat(rs.getString("error_type"), rs.getLong("count")));
        long errorsToday = queryLong("""
                SELECT count(*) FROM sys_metric_event WHERE event_type = 'QA' AND status = 'FAILED'
                  AND create_time >= current_date
                """);

        Ops ops = ops(errorsToday, storageBytes, files);
        List<TaskStat> tasks = jdbc.query("""
                SELECT code, name, enabled, last_status, last_run_at, last_message
                FROM sys_scheduled_task ORDER BY id LIMIT 20
                """, (rs, i) -> new TaskStat(rs.getString("code"), rs.getString("name"),
                rs.getBoolean("enabled"), rs.getString("last_status"),
                rs.getTimestamp("last_run_at") == null ? null : rs.getTimestamp("last_run_at").toLocalDateTime().format(TIME),
                rs.getString("last_message")));

        Overview overview = new Overview(
                longValue(users.get("total")), longValue(users.get("active")), longValue(users.get("banned")),
                longValue(users.get("inactive")), longValue(users.get("today")), longValue(users.get("week")),
                longValue(users.get("month")), longValue(channels.get("total")), longValue(channels.get("public_count")),
                longValue(channels.get("private_count")), files, storageBytes, conversations, avgRounds,
                longValue(qa.get("total")), longValue(qa.get("retrieval")), longValue(qa.get("llm")),
                longValue(qa.get("today")), longValue(qa.get("week")), longValue(qa.get("month")),
                round(qa.get("hit_rate")), round(qa.get("no_retrieval_rate")), round(qa.get("refusal_rate")),
                recent == 0 ? 0 : Math.round((double) retained / recent * 1000d) / 10d);
        Latency lat = new Latency(longValue(latency.get("avg_retrieval")), null,
                longValue(latency.get("avg_rerank")), longValue(latency.get("avg_qa")),
                longValue(latency.get("p50")), longValue(latency.get("p90")), longValue(latency.get("p99")));
        return new AdminDashboardResponse(overview, lat, trends, fileTypes, models, tokensByUser, tokensByModel,
                ops, tasks, errorCodes, LocalDateTime.now().format(TIME));
    }

    private List<TokenStat> topTokens(DashboardQueries.Group group, PageQuery top) {
        return details.usage(group, DashboardQueries.Order.TOKENS, "", top).records().stream()
                .map(row -> new TokenStat(row.key(), row.name(), row.inputTokens(), row.outputTokens(),
                        row.embeddingTokens())).toList();
    }

    private Ops ops(long errorsToday, long logicalBytes, long files) {
        long dbConnections = queryLong("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()");
        long slowQueries = queryLong("""
                SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()
                AND state = 'active' AND now() - query_start > interval '2 seconds'
                """);
        var indexes = jdbc.queryForMap("""
                SELECT sum(pg_relation_size(i.indexrelid)) FILTER (WHERE indrelid='document_chunk'::regclass) AS text_bytes,
                       sum(pg_relation_size(i.indexrelid)) FILTER (WHERE indrelid='document_visual'::regclass) AS image_bytes,
                       count(*) FILTER (WHERE NOT i.indisvalid OR NOT i.indisready) AS invalid,
                       count(*) FILTER (WHERE indrelid='document_chunk'::regclass) AS text_indexes
                FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_am a ON a.oid=c.relam
                WHERE i.indrelid IN ('document_chunk'::regclass,'document_visual'::regclass) AND a.amname='hnsw'
                """);
        var jobs = jdbc.queryForMap("""
                SELECT count(*) FILTER (WHERE status='QUEUED') AS waiting,
                       count(*) FILTER (WHERE status='RUNNING') AS running,
                       count(*) FILTER (WHERE status='RUNNING' AND lease_until < now()) AS expired,
                       count(*) FILTER (WHERE status IN ('QUEUED','RUNNING') AND step='PARSE') AS parsing,
                       count(*) FILTER (WHERE status IN ('QUEUED','RUNNING') AND step IN ('EMBED','VISUAL')) AS indexing,
                       count(*) FILTER (WHERE status='QUEUED' AND attempts>0) AS retrying,
                       count(*) FILTER (WHERE status='SUCCEEDED' AND finished_at>now()-interval '10 minutes') AS done,
                       count(*) FILTER (WHERE %s) AS unresolved
                FROM sys_ingestion_job j
                """.formatted(DashboardQueries.UNRESOLVED_JOB));
        long running = longValue(jobs.get("running")), waiting = longValue(jobs.get("waiting"));
        long depth = running + waiting, unresolved = longValue(jobs.get("unresolved"));
        long parsing = longValue(jobs.get("parsing")), indexing = longValue(jobs.get("indexing"));
        var scheduled = jdbc.queryForMap("""
                SELECT count(*) AS enabled, count(*) FILTER (WHERE last_status='FAILED') AS failed,
                       count(*) FILTER (WHERE last_run_at IS NULL) AS pending
                FROM sys_scheduled_task WHERE enabled
                """);
        long failed = longValue(scheduled.get("failed")), pending = longValue(scheduled.get("pending"));
        var rules = settings.get();
        var outcomes = ingestion.jobOutcomes();
        var health = embedding.snapshot();
        boolean unhealthy = health.unhealthy(rules.healthFailureThreshold());
        List<String> warnings = new ArrayList<>();
        String redisMemory = "-";
        Double redisHitRate = null;
        try (RedisConnection connection = redis.getConnectionFactory().getConnection()) {
            redisMemory = connection.info("memory").getProperty("used_memory_human", "-");
            var stats = connection.info("stats");
            long hits = parseLong(stats.getProperty("keyspace_hits"));
            long misses = parseLong(stats.getProperty("keyspace_misses"));
            if (hits + misses > 0) redisHitRate = Math.round((double) hits / (hits + misses) * 1000d) / 10d;
        } catch (Exception ignored) {
            warnings.add("未能读取 Redis 指标");
        }
        Integer lifecycleDays = null;
        try {
            lifecycleDays = objectStorageService.getAdminSettings().tempRetentionDays();
        } catch (Exception ignored) {
            warnings.add("未能读取对象存储配置");
        }
        if (slowQueries > 0) warnings.add("存在 " + slowQueries + " 条慢查询");
        if (errorsToday > 0) warnings.add("今日有 " + errorsToday + " 次问答失败");
        if (failed > 0) warnings.add(failed + " 个计划任务最近失败");
        if (depth >= rules.queueAlertDepth()) warnings.add("文档队列积压 " + depth);
        if (unresolved > 0) warnings.add(unresolved + " 个任务失败后尚未重试");
        if (longValue(jobs.get("expired")) > 0) warnings.add("存在租约已过期的任务");
        if (longValue(indexes.get("invalid")) > 0 || longValue(indexes.get("text_indexes")) == 0)
            warnings.add("HNSW 索引未就绪");
        if (outcomes.failureRate() >= rules.failureAlertPercent()) warnings.add("近 24 小时任务失败率达到阈值");
        if (unhealthy) warnings.add("近 10 分钟 Embedding 健康度异常");
        long online = sseService.onlineCount();
        return new Ops("RESPONDING", online == 0 ? "IDLE" : "CONNECTED", online,
                parsing == 0 ? "IDLE" : "ACTIVE", parsing, indexing == 0 ? "IDLE" : "ACTIVE", indexing,
                failed > 0 ? "WARN" : pending > 0 ? "PENDING" : "OK", longValue(scheduled.get("enabled")), failed,
                dbConnections, longValue(indexes.get("text_bytes")), slowQueries, redisMemory, redisHitRate,
                logicalBytes, files, lifecycleDays, true, waiting, longValue(jobs.get("done")) / 10.0,
                outcomes.failed(), longValue(jobs.get("retrying")), running, longValue(jobs.get("expired")), unresolved, pending,
                health.calls(), health.failures(), health.consecutiveFailures(), health.successRate(), unhealthy,
                rules.healthFailureThreshold(), rules.queueAlertDepth(), outcomes.failureRate(), rules.failureAlertPercent(),
                rules.alertEmailEnabled(), longValue(indexes.get("image_bytes")), longValue(indexes.get("invalid")), warnings);
    }

    @Override
    public ChannelInsightsResponse channelInsights(Long channelId, Long viewerId) {
        var detail = channelService.detail(channelId, viewerId);
        if (!detail.canViewInsights()) {
            throw BusinessException.forbidden("仅频道成员可以查看 Insights");
        }
        var channel = detail.channel();
        Map<String, Object> docs = jdbc.queryForMap("""
                SELECT count(*) AS count, COALESCE(sum(size), 0) AS bytes
                FROM kb_document WHERE channel_id = ? AND status <> 'DELETED'
                """, channelId);
        long subscribers = queryLong("SELECT count(*) FROM kb_channel_subscription WHERE channel_id = ?", channelId);
        long ownerId = 0L;
        try { ownerId = Long.parseLong(channel.ownerId()); } catch (Exception ignored) { }
        long members = "TEAM".equalsIgnoreCase(channel.ownerType())
                ? teamMemberMapper.selectCount(new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<bao.gabriel.cognia.system.entity.TeamMember>()
                    .eq(bao.gabriel.cognia.system.entity.TeamMember::getTeamId, ownerId)) : 1;
        Map<String, Object> qa = jdbc.queryForMap("""
                SELECT count(*) AS total,
                       COALESCE(sum(CASE WHEN retrieval_used THEN 1 ELSE 0 END), 0) AS retrieval,
                       COALESCE(sum(input_tokens), 0) AS input_tokens,
                       COALESCE(sum(output_tokens), 0) AS output_tokens,
                       COALESCE(avg(CASE WHEN retrieval_used THEN CASE WHEN retrieval_hit THEN 1.0 ELSE 0.0 END END), 0) AS hit_rate,
                       COALESCE(avg(CASE WHEN refused THEN 1.0 ELSE 0.0 END), 0) AS refusal_rate,
                       COALESCE(avg(duration_ms), 0) AS avg_latency,
                       COALESCE(percentile_disc(0.9) WITHIN GROUP (ORDER BY duration_ms), 0) AS p90
                FROM sys_metric_event WHERE event_type = 'QA' AND channel_id = ?
                """, channelId);
        List<ChannelInsightsResponse.FileTypeStat> types = jdbc.query("""
                SELECT COALESCE(NULLIF(lower(substring(name from '\\.([^.]+)$')), ''), 'other') AS type,
                       count(*) AS count, COALESCE(sum(size), 0) AS bytes
                FROM kb_document WHERE channel_id = ? AND status <> 'DELETED'
                GROUP BY 1 ORDER BY count DESC
                """, (rs, i) -> new ChannelInsightsResponse.FileTypeStat(rs.getString("type"), rs.getLong("count"), rs.getLong("bytes")), channelId);
        Map<String, long[]> byDate = new LinkedHashMap<>();
        for (int i = 13; i >= 0; i--) byDate.put(LocalDateTime.now().minusDays(i).format(DATE), new long[]{0, 0, 0});
        jdbc.query("""
                SELECT to_char(create_time, 'YYYY-MM-DD') AS day, count(*) AS qa,
                       COALESCE(sum(CASE WHEN retrieval_used THEN 1 ELSE 0 END), 0) AS retrieval,
                       COALESCE(sum(llm_rounds), 0) AS llm
                FROM sys_metric_event WHERE event_type = 'QA' AND channel_id = ?
                  AND create_time >= now() - interval '14 days'
                GROUP BY 1 ORDER BY 1
                """, rs -> {
            long[] values = byDate.get(rs.getString("day"));
            if (values != null) { values[0] = rs.getLong("qa"); values[1] = rs.getLong("retrieval"); values[2] = rs.getLong("llm"); }
        }, channelId);
        List<ChannelInsightsResponse.TrendPoint> trends = new ArrayList<>();
        byDate.forEach((date, v) -> trends.add(new ChannelInsightsResponse.TrendPoint(date, v[0], v[1], v[2])));
        List<TopDocument> top = jdbc.query("""
                SELECT id, name, COALESCE(content_type, '') AS content_type, size, status, create_time
                FROM kb_document WHERE channel_id = ? AND status <> 'DELETED'
                ORDER BY create_time DESC LIMIT 8
                """, (rs, i) -> new TopDocument(rs.getLong("id"), rs.getString("name"),
                rs.getString("content_type"), rs.getLong("size"), rs.getString("status"),
                rs.getTimestamp("create_time") == null ? "" : rs.getTimestamp("create_time").toLocalDateTime().format(TIME)),
                channelId);
        return new ChannelInsightsResponse(
                new ChannelInsightsResponse.ChannelSummary(
                        channel.id() == null ? null : Long.parseLong(channel.id()),
                        channel.name(), channel.slug(), channel.isPublic(), members),
                longValue(docs.get("count")), longValue(docs.get("bytes")), subscribers,
                longValue(qa.get("total")), longValue(qa.get("retrieval")),
                longValue(qa.get("input_tokens")), longValue(qa.get("output_tokens")),
                round(qa.get("hit_rate")), round(qa.get("refusal_rate")),
                longValue(qa.get("avg_latency")), longValue(qa.get("p90")),
                types, trends, top, LocalDateTime.now().format(TIME));
    }

    private long queryLong(String sql, Object... args) {
        return longValue(jdbc.queryForObject(sql, Long.class, args));
    }

    private static long longValue(Object value) {
        return value instanceof Number number ? number.longValue() : 0;
    }

    private static long parseLong(String value) {
        try { return Long.parseLong(value); } catch (Exception ex) { return 0; }
    }

    private static double round(Object value) {
        double number = value instanceof Number n ? n.doubleValue() : 0;
        return Math.round(number * 1000d) / 10d;
    }
}
