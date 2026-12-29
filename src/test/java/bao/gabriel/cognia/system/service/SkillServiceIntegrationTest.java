package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.dto.chat.SkillReference;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.*;

@EnabledIfEnvironmentVariable(named = "COGNIA_INGESTION_TEST_JDBC", matches = "jdbc:postgresql:.*")
class SkillServiceIntegrationTest {
    @Test
    void spaceVisibilitySubscriptionsAndRevocation() throws Exception {
        try (var source = new SingleConnectionDataSource(System.getenv("COGNIA_INGESTION_TEST_JDBC"), true)) {
            var db = new JdbcTemplate(source);
            db.execute("""
                    SET search_path TO pg_temp;
                    CREATE TEMP TABLE sys_user(id bigint PRIMARY KEY, username text, is_deleted boolean DEFAULT false);
                    CREATE TEMP TABLE sys_team(id bigint PRIMARY KEY, slug text, is_deleted boolean DEFAULT false);
                    CREATE TEMP TABLE sys_team_member(team_id bigint, user_id bigint, role text);
                    INSERT INTO sys_user(id,username) VALUES (1,'alice'),(2,'bob'),(3,'eve');
                    INSERT INTO sys_team(id,slug) VALUES (7,'docs');
                    INSERT INTO sys_team_member VALUES (7,1,'EDITOR'),(7,2,'MEMBER');
                    """);
            String migration = new ClassPathResource("db/releases/R__development.sql")
                    .getContentAsString(StandardCharsets.UTF_8);
            String ddl = migration.substring(migration.indexOf("CREATE TABLE IF NOT EXISTS kb_skill ("),
                            migration.indexOf("ALTER TABLE sys_tool_setting ADD COLUMN IF NOT EXISTS agent_max_steps"))
                    .replace("CREATE TABLE IF NOT EXISTS kb_skill", "CREATE TEMP TABLE IF NOT EXISTS kb_skill");
            db.execute(ddl);
            db.execute(ddl);
            var service = new SkillService(db);
            var templates = service.list(1L, null, null, false);
            assertEquals(4, templates.size());
            assertTrue(templates.stream().allMatch(s -> s.builtin() && s.canEdit() && !s.isPublic()));
            long copy = Long.parseLong(templates.getFirst().id());
            service.save(1L, copy, new SkillService.Draft("USER", 1L, "modified", "", "custom", false));
            assertEquals(4, service.list(1L, "USER", 1L, false).size());
            assertEquals("custom", service.instructions(1L, copy));
            for (var skill : templates) service.delete(1L, Long.parseLong(skill.id()));
            assertTrue(service.list(1L, null, null, false).isEmpty());
            var personal = new SkillService.Draft("USER", 1L, "notes", "", "private", false);
            var shared = new SkillService.Draft("USER", 1L, "notes", "", "public", true);
            var team = new SkillService.Draft("TEAM", 7L, "notes", "", "team", false);
            assertThrows(BusinessException.class, () -> service.save(2L, null, personal));
            long id = Long.parseLong(service.save(1L, null, personal).id());
            assertEquals("private", service.instructions(1L, id));
            assertTrue(service.list(2L, "USER", 1L, false).isEmpty());
            assertThrows(BusinessException.class, () -> service.subscribe(2L, id, true));
            service.save(1L, id, shared);
            assertEquals(1, service.list(2L, null, null, true).size());
            assertThrows(BusinessException.class, () -> service.instructions(2L, id));
            service.subscribe(2L, id, true);
            service.subscribe(2L, id, true);
            assertEquals("public", service.instructions(2L, id));
            var refs = java.util.List.of(new SkillReference("local-" + "a".repeat(64), "校对", 1, "校验数据"),
                    new SkillReference(String.valueOf(id), "notes", 5, "forged"),
                    new SkillReference(String.valueOf(id), "notes", 11, null));
            String query = "请/校对和/notes/notes";
            assertEquals("/校对\n校验数据\n\n/notes\npublic", service.resolveInstructions(2L, null, refs, query));
            assertThrows(BusinessException.class, () -> service.resolveInstructions(2L, null, refs, "invalid"));
            assertEquals(1, service.list(2L, null, null, false).stream().filter(s -> !s.builtin()).count());
            assertThrows(BusinessException.class, () -> service.save(2L, id, personal));
            assertThrows(BusinessException.class, () -> service.delete(2L, id));
            var admin = new AdminSkillService(db);
            var row = admin.page(1, 20, "alice", true, true).records().getFirst();
            assertEquals("public", row.publicInstructions());
            assertEquals(1, row.subscribers());
            admin.setEnabled(id, false);
            assertThrows(BusinessException.class, () -> service.resolveInstructions(2L, null, refs, query));
            assertThrows(BusinessException.class, () -> service.instructions(1L, id));
            assertThrows(BusinessException.class, () -> service.instructions(2L, id));
            assertTrue(service.list(2L, null, null, true).isEmpty());
            assertFalse(service.list(1L, null, null, false).getFirst().enabled());
            service.save(1L, id, shared);
            assertThrows(BusinessException.class, () -> service.instructions(1L, id));
            admin.setEnabled(id, true);
            assertEquals("public", service.instructions(2L, id));
            service.save(1L, id, personal);
            assertNull(admin.page(1, 20, "", false, true).records().getFirst().publicInstructions());
            assertTrue(service.list(2L, null, null, false).stream().allMatch(SkillService.Skill::builtin));
            service.save(1L, id, shared);
            assertThrows(BusinessException.class, () -> service.instructions(2L, id));
            assertThrows(BusinessException.class, () -> service.save(2L, null, team));
            long teamId = Long.parseLong(service.save(1L, null, team).id());
            assertEquals("team", service.instructions(2L, teamId));
            assertThrows(BusinessException.class, () -> service.instructions(3L, teamId));
            assertThrows(BusinessException.class, () -> service.save(1L, teamId, shared));
            db.update("DELETE FROM sys_team_member WHERE user_id=2");
            assertThrows(BusinessException.class, () -> service.instructions(2L, teamId));
            service.delete(1L, id);
            db.update("UPDATE sys_team SET is_deleted=true");
            assertTrue(service.list(1L, null, null, false).isEmpty());
        }
    }
}
