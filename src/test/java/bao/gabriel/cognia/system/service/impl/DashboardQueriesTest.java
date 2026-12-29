package bao.gabriel.cognia.system.service.impl;

import bao.gabriel.cognia.common.api.PageQuery;
import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.entity.ScheduledTask;
import bao.gabriel.cognia.system.service.DashboardQueries;
import bao.gabriel.cognia.system.service.DashboardQueries.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import java.time.LocalDate;
import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.*;

class DashboardQueriesTest {
    @Test
    void firstScheduleDoesNotRequirePollingDuringTheExactCronSecond() {
        var task = new ScheduledTask();
        task.setCronExpression("0 30 3 * * *");
        var now = LocalDateTime.of(2026, 12, 5, 3, 30, 6);
        assertTrue(ScheduledTaskServiceImpl.isDue(task, now, now.minusSeconds(30)));
        assertFalse(ScheduledTaskServiceImpl.isDue(task, now, now.minusSeconds(3)));
        task.setLastRunAt(now.minusSeconds(2));
        assertFalse(ScheduledTaskServiceImpl.isDue(task, now, now.minusHours(1)));
    }

    @Test
    void validatesCalendarBoundariesBeforeQuerying() {
        var query = new DashboardQueries(null);
        var start = LocalDate.of(2024, 1, 1);
        assertThrows(BusinessException.class, () -> query.trends(start, start.minusDays(1)));
        assertThrows(BusinessException.class, () -> query.trends(start, start.plusDays(366)));
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "COGNIA_INGESTION_TEST_JDBC", matches = "jdbc:postgresql:.*")
    void postgresDetailsIncludeNonTopUsersAndUseExactModelsAndCalendarDays() {
        try (var source = new SingleConnectionDataSource(System.getenv("COGNIA_INGESTION_TEST_JDBC"), true)) {
            var jdbc = new JdbcTemplate(source);
            jdbc.execute("""
                    CREATE TEMP TABLE kb_document(id bigint, status text);
                    INSERT INTO kb_document VALUES (1,'FAILED'),(2,'READY'),(3,'DELETED');
                    CREATE TEMP TABLE sys_ingestion_job(id bigint, document_id bigint, status text,
                        created_at timestamp DEFAULT now(), step text DEFAULT 'PARSE', attempts int,
                        max_attempts int, available_at timestamp, lease_until timestamp,
                        started_at timestamp, finished_at timestamp);
                    INSERT INTO sys_ingestion_job(id,document_id,status)
                        VALUES (1,1,'DEAD'),(2,2,'DEAD'),(3,3,'DEAD'),(4,2,'SUCCEEDED');
                    CREATE TEMP TABLE sys_user(id bigint, username text, nickname text);
                    CREATE TEMP TABLE sys_metric_event(id bigint, user_id bigint, model_id bigint, model_name text,
                        event_type text, status text, error_type text, error_code text, trace_id text, duration_ms int,
                        retrieval_duration_ms int, rerank_duration_ms int, llm_rounds int, input_tokens int,
                        output_tokens int, embedding_tokens int, retrieval_used boolean, retrieval_hit boolean,
                        refused boolean, create_time timestamp);
                    INSERT INTO sys_user SELECT i, 'member' || i, '同名' FROM generate_series(1,15) i;
                    INSERT INTO sys_metric_event SELECT i,i,i%2,'shared','QA',
                        CASE WHEN i=1 THEN 'FAILED' ELSE 'SUCCESS' END, 'RATE_LIMIT','HTTP_429','tr_test',
                        i,1,0,1,1,i,5,true,false,false, timestamp '2024-02-29 23:59:59'
                        FROM generate_series(1,15) i;
                    INSERT INTO sys_metric_event(id,event_type,create_time) VALUES(16,'OTHER','2024-03-01');
                    """);
            var queries = new DashboardQueries(jdbc);
            var page = new PageQuery();
            page.setSize(10);
            page.setPage(2);
            var users = queries.usage(Group.USER, Order.TOKENS, "", page);
            assertEquals(15, users.total());
            assertEquals(5, users.records().size());
            assertEquals("1", users.records().getLast().key());
            page.setPage(1);
            assertEquals(1, queries.usage(Group.USER, Order.TOKENS, "MEMBER13", page).total());
            assertEquals(0, queries.usage(Group.USER, Order.TOKENS, "%", page).total());
            assertEquals(3, queries.events(Feed.JOBS, "", "DEAD", page).total());
            var unresolved = queries.events(Feed.JOBS, "", "UNRESOLVED", page);
            assertEquals(1, unresolved.total());
            assertEquals("1", unresolved.records().getFirst().id());
            var models = queries.usage(Group.MODEL, Order.ERRORS, "", page);
            assertEquals(2, models.total());
            assertEquals(1, models.records().getFirst().errors());
            var request = queries.requests(Filter.FAILED, models.records().getFirst().key(), null, "429", page);
            assertEquals(1, request.total());
            assertEquals("HTTP_429", request.records().getFirst().errorCode());
            assertEquals(0, queries.requests(Filter.FAILED, models.records().getLast().key(), null, "", page).total());
            assertEquals(15, queries.requests(Filter.EMPTY, null, null, null, page).total());
            assertEquals("15", queries.requests(Filter.SLOWEST, null, null, "", page).records().getFirst().id());
            var trends = queries.trends(LocalDate.parse("2024-02-28"), LocalDate.parse("2024-03-01"));
            assertEquals(3, trends.size());
            assertEquals(0, trends.getFirst().qa());
            assertEquals(15, trends.get(1).qa());
            assertEquals(0, trends.getLast().qa());
            assertEquals(366, queries.trends(LocalDate.parse("2024-01-01"), LocalDate.parse("2024-12-31")).size());
        }
    }
}
