package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.entity.*;
import bao.gabriel.cognia.system.mapper.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class TeamJoinServiceTest {
    @Test
    @EnabledIfEnvironmentVariable(named="COGNIA_INGESTION_TEST_JDBC", matches="jdbc:postgresql:.*")
    void requestsArePrivateAndTransactional() throws Exception {
        try (var source = new SingleConnectionDataSource(System.getenv("COGNIA_INGESTION_TEST_JDBC"), true)) {
            var db = new JdbcTemplate(source);
            var tx = new TransactionTemplate(new DataSourceTransactionManager(source));
            db.execute("""
                SET search_path TO pg_temp;
                CREATE TEMP TABLE sys_team(id bigint PRIMARY KEY,owner_id bigint,is_deleted boolean DEFAULT false);
                CREATE TEMP TABLE sys_user(id bigint PRIMARY KEY,status int DEFAULT 1,is_deleted boolean DEFAULT false,username text,nickname text);
                CREATE TEMP TABLE sys_team_member(team_id bigint,user_id bigint,role text);
                CREATE TEMP TABLE sys_team_invitation(team_id bigint,invitee_id bigint,status text);
                INSERT INTO sys_team(id,owner_id) VALUES(42,1);
                INSERT INTO sys_user(id) VALUES(1),(2),(3);
                INSERT INTO sys_team_member VALUES(42,1,'OWNER');
                """);
            db.execute(new ClassPathResource("db/releases/R__team_join_request.sql")
                .getContentAsString(StandardCharsets.UTF_8).replace("CREATE TABLE", "CREATE TEMP TABLE"));
            var team = new Team();
            team.setId(42L);
            team.setOwnerId(1L);
            team.setName("Team");
            team.setSlug("team");
            team.setDefaultMemberRole("EDITOR");
            var teams = mock(TeamMapper.class);
            when(teams.selectById(42L)).thenReturn(team);
            var users = mock(UserMapper.class);
            when(users.selectById(anyLong())).thenAnswer(call -> {
                User user = new User();
                user.setStatus(1);
                user.setUsername("user" + call.getArgument(0,Long.class));
                user.setEmail(user.getUsername() + "@example.org");
                return user;
            });
            var members = mock(TeamMemberMapper.class);
            when(members.insert(any(TeamMember.class))).thenAnswer(call -> {
                TeamMember member = call.getArgument(0);
                return db.update("INSERT INTO sys_team_member VALUES(?,?,?)", member.getTeamId(),member.getUserId(),member.getRole());
            });
            var settings = mock(SiteSettingService.class);
            when(settings.getSetting()).thenReturn(new SiteSetting());
            var inbox = mock(NotificationService.class);
            var events = mock(ApplicationEventPublisher.class);
            var mail = mock(EmailService.class);
            var service = new TeamJoinService(db, teams, users, members, settings, inbox, events, mail);
            assertThrows(BusinessException.class, () -> service.apply(42,2,""));
            team.setJoinRequestsEnabled(true);
            assertThrows(BusinessException.class, () -> service.checkInvitation(42,2,3));
            service.apply(42,2," hi ");
            assertThrows(BusinessException.class, () -> service.apply(42,2,"again"));
            assertThrows(BusinessException.class, () -> service.checkInvitation(42,2,1));
            verify(inbox).notify(eq(1L),eq("TEAM_JOIN_REQUEST"),anyString(),contains("hi"),anyMap());
            var event = ArgumentCaptor.forClass(TeamJoinService.Mail.class);
            verify(events).publishEvent(event.capture());
            verifyNoInteractions(mail);
            service.sendAfterCommit(event.getValue());
            verify(mail,timeout(2000)).sendTeamNotification(eq("user1@example.org"),eq("Team"),anyString(),contains("hi"));
            assertTrue(service.pending(42,3).isEmpty());
            var request = service.pending(42,1).getFirst();
            assertEquals("hi",request.reason());
            long id = Long.parseLong(request.id());
            assertThrows(BusinessException.class, () -> service.review(42,id,2,true));
            assertThrows(BusinessException.class, () -> service.withdraw(42,id,3));
            service.withdraw(42,id,2);
            assertThrows(BusinessException.class, () -> service.review(42,id,1,true));
            service.apply(42,2,"");
            service.review(42,Long.parseLong(service.pending(42,2).getFirst().id()),1,false);
            verify(inbox).notify(eq(2L),anyString(),contains("未通过"),anyString(),anyMap());
            db.execute("INSERT INTO sys_team_invitation VALUES (42,2,'PENDING')");
            assertThrows(BusinessException.class, () -> service.apply(42,2,""));
            db.execute("UPDATE sys_team_invitation SET status='REJECTED'");
            service.apply(42,2,"");
            long next = Long.parseLong(service.pending(42,2).getFirst().id());
            team.setJoinRequestsEnabled(false);
            db.execute("INSERT INTO sys_team_member SELECT generate_series(100,109),2,'MEMBER'");
            assertThrows(BusinessException.class, () -> tx.executeWithoutResult(s -> service.review(42,next,1,true)));
            assertEquals(1,service.pending(42,1).size());
            db.execute("DELETE FROM sys_team_member WHERE team_id=100");
            tx.executeWithoutResult(s -> service.review(42,next,1,true));
            assertThrows(BusinessException.class, () -> service.review(42,next,1,true));
            assertEquals("EDITOR", db.queryForObject("SELECT role FROM sys_team_member WHERE user_id=2 AND team_id=42",String.class));
            assertTrue(service.pending(42,1).isEmpty());
            verify(inbox).notify(eq(2L),anyString(),contains("已通过"),anyString(),anyMap());
        }
    }
}
