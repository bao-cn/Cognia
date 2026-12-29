package bao.gabriel.cognia.system.service.impl;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.mapper.ChatConversationMapper;
import bao.gabriel.cognia.system.mapper.ChatMessageMapper;
import bao.gabriel.cognia.system.mapper.ChatFeedbackMapper;
import bao.gabriel.cognia.rag.service.ChatToolLoop;
import bao.gabriel.cognia.rag.service.ChatUsage;
import bao.gabriel.cognia.system.dto.chat.ChatRequest;
import com.fasterxml.jackson.databind.ObjectMapper;
import bao.gabriel.cognia.system.mapper.FavoriteMapper;
import bao.gabriel.cognia.system.service.SiteSettingService;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

@EnabledIfEnvironmentVariable(named = "COGNIA_INGESTION_TEST_JDBC", matches = "jdbc:postgresql:.*")
class ConversationWorkspaceIntegrationTest {
    @Test
    void paginatesAndMovesOnlyTheViewersConversations() throws Exception {
        try (var source = new SingleConnectionDataSource(System.getenv("COGNIA_INGESTION_TEST_JDBC"), true)) {
            var db = new JdbcTemplate(source);
            db.execute("""
                    SET search_path TO pg_temp;
                    CREATE TEMP TABLE chat_conversation (
                      id bigserial primary key, public_id text, workspace_id text DEFAULT 'default', user_id bigint,
                      title text, model_id bigint, channel_ids text, pinned boolean DEFAULT false, pinned_time timestamp,
                      archived boolean DEFAULT false, archived_time timestamp, create_time timestamp, update_time timestamp
                    );
                    CREATE TEMP TABLE chat_message (id bigserial primary key, conversation_id bigint,
                      role text, content text, reasoning text, citations_json text, attachments_json text,
                      context_text text, metrics_json text, create_time timestamp);
                    CREATE TEMP TABLE sys_favorite (id bigint, user_id bigint, item_type text, conversation_id bigint,
                      message_id bigint, title text, content text, create_time timestamp);
                    INSERT INTO chat_conversation(public_id,user_id,title,update_time)
                      SELECT i::text, 1, 'test', now() FROM generate_series(1,65) i;
                    INSERT INTO chat_message(conversation_id,role,content) SELECT id,'user','saved' FROM chat_conversation;
                    UPDATE chat_conversation SET pinned=true, pinned_time=now() WHERE id=1;
                    INSERT INTO sys_favorite VALUES(1,1,'CONVERSATION',65,NULL,NULL,NULL,now());
                    """);
            var cfg = new MybatisConfiguration(new Environment("test", new JdbcTransactionFactory(), source));
            cfg.addMapper(ChatConversationMapper.class);
            cfg.addMapper(FavoriteMapper.class);
            cfg.addMapper(ChatMessageMapper.class);
            try (var session = new MybatisSqlSessionFactoryBuilder().build(cfg).openSession(true)) {
                var mapper = session.getMapper(ChatConversationMapper.class);
                var service = new ChatConversationServiceImpl(mapper, session.getMapper(ChatMessageMapper.class),
                        mock(ChatFeedbackMapper.class), session.getMapper(FavoriteMapper.class),
                        mock(SiteSettingService.class), null, null, null, null, mock(bao.gabriel.cognia.rag.service.MemoryService.class));
                var page = service.list(1L, false, null, 0);
                assertEquals(30, page.size());
                assertEquals("1", page.getFirst().id());
                assertTrue(page.get(1).favorited());
                assertEquals("36", service.list(1L, false, "default", 30).getFirst().id());
                assertEquals(5, service.list(1L, false, null, 60).size());
                assertThrows(BusinessException.class, () -> service.list(1L, false, null, -1));
                var ordinary = service.ensure(null, 1L, "chat", null, null, null);
                assertEquals("default", ordinary.getWorkspaceId());
                assertThrows(BusinessException.class, () -> service.resetWorkspace("ordinary", 1L));
                service.move(ordinary.getPublicId(), 1L, "ordinary");
                assertEquals("default", mapper.selectById(ordinary.getId()).getWorkspaceId());
                assertFalse(service.list(1L, false, null, 0).stream().anyMatch(c -> c.id().equals(ordinary.getPublicId())));
                service.append(ordinary.getPublicId(), 1L, "user", "sent", null);
                var previews = service.workspacePreviews(1L);
                assertEquals(3, previews.size());
                assertTrue(previews.getFirst().more());
                assertEquals("default", previews.getFirst().workspaceId());
                assertEquals("1", previews.getFirst().id());
                assertTrue(previews.getFirst().pinned());
                assertEquals(ordinary.getPublicId(), previews.get(1).id());
                assertTrue(previews.get(2).favorited());
                assertTrue(service.workspacePreviews(2L).isEmpty());
                String space = UUID.randomUUID().toString();
                var draft = service.ensure(null, 1L, null, null, null, space);
                assertTrue(service.list(1L, false, space, 0).isEmpty());
                assertTrue(service.workspacePreviews(1L).stream().noneMatch(c -> space.equals(c.workspaceId())));
                var sent = service.ensure(draft.getPublicId(), 1L, "first", 3L, null, space);
                assertTrue(sent.isFirstWorkspaceMessage());
                var questionId = service.append(draft.getPublicId(), 1L, "user", "first", null);
                var row = service.list(1L, false, space, 0).getFirst();
                assertEquals(draft.getPublicId(), row.id());
                var project = service.workspacePreviews(1L).stream().filter(item -> space.equals(item.workspaceId())).toList();
                assertEquals(1, project.size());
                assertFalse(project.getFirst().more());
                assertEquals(row.id(), project.getFirst().id());
                assertTrue(service.list(1L, false, null, 0).stream().anyMatch(item -> item.id().equals(row.id())));
                assertEquals("first", sent.getTitle());
                assertFalse(service.ensure(row.id(), 1L, "next", 3L, null, space).isFirstWorkspaceMessage());
                var json = new ObjectMapper();
                var usage = new ChatUsage();
                usage.add(new ChatToolLoop.StreamOutcome("reply", "", json.createArrayNode(), 300, 40, null, null),
                        json.createArrayNode(), 2_000_000_000L);
                var plan = new ChatRequest.PlanningUsage(100, 30, 10, true, false, 0, 2, 1, 500, 300);
                var metrics = json.createObjectNode();
                metrics.set("usage", usage.snapshot(plan, 0));
                metrics.putObject("context").put("usedTokens", 300).put("maxTokens", 10000);
                var history = new bao.gabriel.cognia.system.dto.chat.TurnHistory(questionId, 1, 40, null, java.util.List.of(
                        new bao.gabriel.cognia.system.dto.chat.TurnHistory.Entry("tool", "calculate", 1, 10, 40,
                                "done", "计算", "1+2", "3", "核对总数")));
                metrics.putPOJO("execution", history);
                assertEquals(questionId, service.latestUserMessageId(row.id(), 1L));
                assertThrows(BusinessException.class, () -> service.finishTurn(row.id(), 2L, questionId, null, "no", null, null, "{}"));
                assertThrows(BusinessException.class, () -> service.finishTurn(row.id(), 1L, questionId + 1, null, "no", null, null, "{}"));
                service.finishTurn(row.id(), 1L, questionId, "first + guidance", "reply", null, null, metrics.toString());
                assertThrows(BusinessException.class, () -> service.finishTurn(row.id(), 1L, questionId, null, "late", null, null, "{}"));
                session.clearCache();
                var saved = service.detail(row.id(), 1L).messages();
                assertEquals(2, saved.size());
                assertEquals("first + guidance", saved.getFirst().content());
                assertEquals(json.readTree(metrics.toString()), json.valueToTree(saved.getLast().metrics()));
                var legacy = json.createObjectNode().set("context", metrics.path("context"));
                service.append(row.id(), 1L, "assistant", "回复", "推理", null, null, legacy.toString());
                session.clearCache();
                var restored = json.valueToTree(service.detail(row.id(), 1L).messages().getLast().metrics()).path("usage");
                assertTrue(restored.path("legacy").asBoolean());
                assertTrue(restored.path("estimated").asBoolean());
                assertEquals(4, restored.path("completionTokens").asInt());
                assertFalse(restored.has("modelMs"));
                assertEquals(legacy.toString(), db.queryForObject(
                        "SELECT metrics_json FROM chat_message ORDER BY id DESC LIMIT 1", String.class));
                service.move(row.id(), 1L, "ordinary");
                var stale = mapper.selectById(2L);
                assertThrows(BusinessException.class, () -> service.move("2", 2L, space));
                service.move("2", 1L, space);
                stale.setTitle("updated");
                mapper.updateById(stale);
                assertEquals("2", service.list(1L, false, space, 0).getFirst().id());
                var created = service.ensure(null, 1L, "new", null, null, space);
                assertEquals(space, created.getWorkspaceId());
                service.append(created.getPublicId(), 1L, "user", "new", null);
                service.archive(created.getPublicId(), 1L, true);
                assertTrue(service.workspacePreviews(1L).stream().noneMatch(item -> item.id().equals(created.getPublicId())));
                service.resetWorkspace(space, 2L);
                assertEquals(1, service.list(1L, true, space, 0).size());
                service.resetWorkspace(space, 1L);
                assertTrue(service.list(1L, false, space, 0).isEmpty());
                assertEquals(1, service.list(1L, true, "default", 0).size());
            }
        }
    }
}
