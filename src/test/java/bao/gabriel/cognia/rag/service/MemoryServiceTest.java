package bao.gabriel.cognia.rag.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.entity.ToolSetting;
import bao.gabriel.cognia.system.service.PromptTemplates;
import bao.gabriel.cognia.system.service.ToolSettingService;
import com.alibaba.fastjson2.JSON;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class MemoryServiceTest {
    @Test void secretsAndInvalidProposalsDoNotReachStorage() {
        var redis = mock(StringRedisTemplate.class);
        var memory = new MemoryService(null,redis,mock(ToolSettingService.class),PromptTemplates.defaults());
        var session = new MemoryService.Session(1,1,"default",1,1);
        assertNull(memory.propose(session,"继续","not memory_json"));
        assertNull(memory.propose(session,"继续", action("memory_append",Map.of("content","API_KEY=private"))));
        assertNull(memory.propose(session,"请不要记住本次对话",action("memory_append",Map.of("content","一次性说明"))));
        assertThrows(BusinessException.class, () -> memory.manual(1,null,null,"密码是测试数据",null));
        verifyNoInteractions(redis);
    }

    private String action(String tool, Map<String,?> args) {
        return JSON.toJSONString(Map.of("tool",tool,"arguments",args));
    }

    @Test
    @EnabledIfEnvironmentVariable(named="COGNIA_INGESTION_TEST_JDBC", matches="jdbc:postgresql:.*")
    void scopesAndOneTimeAgentEdits() throws Exception {
        try (var source = new SingleConnectionDataSource(System.getenv("COGNIA_INGESTION_TEST_JDBC"),true)) {
            JdbcTemplate db = new JdbcTemplate(source);
            db.execute("""
                    SET search_path TO pg_temp;
                    CREATE TEMP TABLE sys_user (id bigint primary key);
                    CREATE TEMP TABLE chat_conversation (id bigint primary key,public_id text,user_id bigint,workspace_id text,archived boolean default false);
                    CREATE TEMP TABLE chat_message (id bigint primary key, conversation_id bigint,role text);
                    INSERT INTO sys_user VALUES (1),(2);
                    INSERT INTO chat_conversation VALUES (1,'a',1,'default'),(2,'b',1,'default'),(3,'c',1,'legacy'),(4,'d',2,'default');
                    INSERT INTO chat_message VALUES (10,1,'user'),(20,2,'user'),(30,3,'user'),(40,4,'user');
                    """);
            var sql = new ClassPathResource("db/releases/R__memory.sql").getContentAsString(StandardCharsets.UTF_8)
                    .replace("CREATE TABLE","CREATE TEMP TABLE");
            db.execute(sql);
            db.execute(sql);
            var redis = mock(StringRedisTemplate.class);
            ValueOperations<String,String> values = mock(ValueOperations.class);
            var pending = new HashMap<String,String>();
            when(redis.opsForValue()).thenReturn(values);
            doAnswer(c -> pending.put(c.getArgument(0), c.getArgument(1))).when(values).set(anyString(),anyString(),any(Duration.class));
            when(values.getAndDelete(anyString())).thenAnswer(c -> pending.remove(c.getArgument(0)));
            var tools = mock(ToolSettingService.class);
            when(tools.getSetting()).thenReturn(new ToolSetting());
            var memory = new MemoryService(db,redis,tools,PromptTemplates.defaults());
            assertNull(memory.session(1,"a"));
            assertTrue(memory.definitions(1,"a").isEmpty());
            memory.manual(1,null,null,"中文回答",null);
            memory.manual(1,null,"default","使用宋体",null);
            memory.toggle(1,true);
            memory.toggle(2,true);
            var a=memory.session(1,"a");
            assertNotNull(a);
            assertNull(memory.session(2,"a"));
            assertEquals(3,memory.definitions(1,"a").size());
            assertTrue(memory.context(a,"继续").contains("使用宋体"));
            assertTrue(memory.context(memory.session(1,"c"),"继续").contains("中文回答"));
            assertFalse(memory.context(memory.session(1,"c"),"继续").contains("使用宋体"));
            assertEquals("",memory.context(memory.session(2,"d"),"继续"));
            var userNote=memory.settings(1).items().getFirst();
            long id=Long.parseLong(userNote.id());
            assertThrows(BusinessException.class,()->memory.remove(2,id,1));
            memory.manual(1,id,"default","仿宋",1);
            assertThrows(BusinessException.class,()->memory.manual(1,id,null,"stale",1));
            var append=action("memory_append",Map.of("scope","task","content","上次完成第七页"));
            UUID ticket=memory.propose(a,"继续",append);
            memory.execute(1,"a",10,"memory_append",ticket);
            assertThrows(BusinessException.class,()->memory.execute(1,"a",10,"memory_append",ticket));
            assertFalse(memory.context(memory.session(1,"b"),"继续").contains("第七页"));
            assertEquals(2,memory.settings(1).items().size());
            String saved=memory.execute(1,"a",10,"memory_search",memory.propose(a,"继续",action("memory_search",Map.of("query","第七页"))));
            var entry=JSON.parseArray(saved).getJSONObject(0);
            var change=action("memory_edit",Map.of("id",entry.getString("id"),"version",1,"content","已完成第八页"));
            assertThrows(BusinessException.class,()->memory.execute(1,"b",20,"memory_edit",memory.propose(memory.session(1,"b"),"继续",change)));
            memory.execute(1,"a",10,"memory_edit",memory.propose(a,"继续",change));
            assertTrue(memory.context(a,"继续").contains("第八页"));
            assertThrows(BusinessException.class,()->memory.remove(1,entry.getLongValue("id"),2));
            var manualEdit=action("memory_edit",Map.of("id",userNote.id(),"version",2,"content","篡改"));
            assertThrows(BusinessException.class,()->memory.execute(1,"a",10,"memory_edit",memory.propose(a,"继续",manualEdit)));
            var stale=memory.propose(a,"继续",append);
            memory.toggle(1,false);
            assertNull(memory.session(1,"a"));
            memory.toggle(1,true);
            assertThrows(BusinessException.class,()->memory.execute(1,"a",10,"memory_append",stale));
            var renewed=memory.session(1,"a");
            db.update("INSERT INTO chat_message VALUES (11,1,'assistant')");
            memory.remember(renewed,11,"请继续","已导出项目文件",true);
            assertNull(memory.session(1,"a"));
            db.update("INSERT INTO chat_message VALUES (12,1,'user')");
            assertTrue(memory.context(memory.session(1,"a"),"继续").contains("已导出项目文件"));
            memory.remove(1,id,2);
            assertEquals(1,memory.settings(1).items().size());
            var next = memory.session(1,"a");
            memory.remember(next, 11, "请记住这个项目要求三线表", "好的", false);
            assertTrue(memory.context(memory.session(1,"b"),"表格要求").contains("三线表"));
            assertFalse(memory.context(memory.session(1,"c"),"表格要求").contains("三线表"));
            memory.remember(next,11,"我偏好简短回答","好的",false);
            assertTrue(memory.context(memory.session(1,"c"),"继续").contains("简短回答"));
            memory.resetWorkspace(1,"default");
            assertFalse(memory.context(next,"表格要求").contains("三线表"));
            memory.manual(1,null,null,"财务报表以万元为单位",null);
            for (int i=0;i<30;i++) memory.manual(1,null,null,"示例偏好".repeat(40)+i,null);
            String recalled = memory.context(next,"更新财务报表");
            assertTrue(recalled.contains("万元"));
            assertTrue(recalled.length()<4000);
            var revoked = memory.propose(next,"继续",append);
            when(tools.disabled("memory_append")).thenReturn(true);
            assertThrows(BusinessException.class,()->memory.execute(1,"a",12,"memory_append",revoked));
            assertNull(memory.propose(next,"继续",append));
        }
    }
}
