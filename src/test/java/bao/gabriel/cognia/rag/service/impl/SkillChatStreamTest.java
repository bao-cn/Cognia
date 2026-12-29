package bao.gabriel.cognia.rag.service.impl;

import bao.gabriel.cognia.common.ai.ChatProtocolClient;
import bao.gabriel.cognia.common.ai.ChatProtocolDispatcher;
import bao.gabriel.cognia.rag.service.*;
import bao.gabriel.cognia.security.LoginUser;
import bao.gabriel.cognia.system.controller.ChatController;
import bao.gabriel.cognia.system.controller.SkillController;
import bao.gabriel.cognia.system.entity.PromptSetting;
import bao.gabriel.cognia.system.entity.RagSetting;
import bao.gabriel.cognia.system.service.*;
import com.fasterxml.jackson.databind.node.ArrayNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

class SkillChatStreamTest {
    @Test
    void selectedSkillAndObservationReachModelWithoutEnteringSemanticCacheOrTrace() throws Exception {
        var skills = mock(SkillService.class);
        when(skills.resolveInstructions(7L, 42L, null, "hello")).thenReturn("Write in French");
        when(skills.list(7L, null, null, false)).thenReturn(List.of(new SkillService.Skill("42", "USER",
                "7", "author", "French", "", "Write in French", true, true, true, false, true, false)));
        var models = mock(ModelConfigService.class);
        var model = mock(ModelConfigService.ResolvedModel.class);
        when(model.limitOutput(null)).thenReturn(model);
        when(model.contextWindowOrDefault()).thenReturn(32000);
        when(models.resolveChat(null)).thenReturn(model);
        var prompts = mock(PromptSettingService.class);
        when(prompts.getSetting()).thenReturn(new PromptSetting());
        var rag = mock(RagSettingService.class);
        var settings = new RagSetting();
        settings.setSemanticCacheEnabled(true);
        when(rag.getSetting()).thenReturn(settings);
        var cache = mock(RagCacheService.class);
        when(cache.scopeHash(7L, null)).thenReturn("user-7");
        when(cache.cacheKey("user-7", "hello")).thenReturn("key");
        when(cache.stats()).thenReturn(new RagCacheService.Stats(0,0,0,0,0,0,0,0));
        var trace = mock(ChatTraceService.class);
        var tools = mock(ChatTools.class);
        when(tools.webAccess(settings, null, null)).thenReturn(new ChatTools.WebAccess(true, true));
        var dispatcher = mock(ChatProtocolDispatcher.class);
        var sent = new AtomicReference<ArrayNode>();
        when(dispatcher.stream(eq(model), any(), isNull(), eq(false), any(), eq(false), any())).thenAnswer(call -> {
            sent.set(call.getArgument(1));
            call.getArgument(6, ChatProtocolClient.Listener.class).onText("Bonjour");
            return new ChatProtocolClient.Result("Bonjour", "", null);
        });
        var events = new ChatEventFactory();
        var memory = mock(MemoryService.class);
        var chat = new ChatServiceImpl(models, null, skills, tools, null, null, prompts, null, null, null,
                rag, trace, null, dispatcher, null, cache, new ContextWindowManager(null), null, null, events,
                mock(ChatMetricsRecorder.class), new ChatToolLoop(null, events), memory);
        try {
            SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                    LoginUser.builder().userId(7L).build(), null, List.of()));
            var mvc = MockMvcBuilders.standaloneSetup(new ChatController(models, chat, null, rag, tools),
                    new SkillController(skills)).build();
            var library = mvc.perform(get("/api/v1/skills")).andReturn().getResponse().getContentAsString();
            assertTrue(library.contains("\"isPublic\":true"), library);
            var start = mvc.perform(post("/api/v1/chat/stream").contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.TEXT_EVENT_STREAM).content("""
                            {"messages":[{"role":"user","content":"hello"}],"skillId":"42","temporary":true,
                             "debugToolsEnabled":false,"supplementalContext":"calculated 42"}
                            """)).andReturn();
            start.getAsyncResult(5000);
            var stream = mvc.perform(asyncDispatch(start)).andReturn().getResponse().getContentAsString();
            assertTrue(stream.contains("\"type\":\"start\"") && stream.contains("Bonjour")
                    && stream.contains("\"type\":\"done\""), stream);
            assertTrue(sent.get().get(0).path("content").asText().contains(PromptTemplates.DEFAULTS.get("language")));
            assertTrue(sent.get().get(1).path("content").asText().contains("Write in French"));
            assertTrue(sent.get().get(1).path("content").asText().contains("calculated 42"));
            verifyNoInteractions(trace);
            verifyNoInteractions(memory);
            var session = new MemoryService.Session(7, 1, "default", 10, 1);
            var ticket = java.util.UUID.randomUUID();
            when(memory.session(7, "saved")).thenReturn(session);
            when(memory.context(session, "hello")).thenReturn("A private preference");
            when(model.limitOutput(1024)).thenReturn(model);
            String action = "{\"tool\":\"memory_search\",\"arguments\":{}}";
            when(memory.propose(session, "hello", action)).thenReturn(ticket);
            when(dispatcher.stream(eq(model), any(), isNull(), eq(false), any(), eq(true), any())).thenAnswer(call -> {
                sent.set(call.getArgument(1));
                call.getArgument(6, ChatProtocolClient.Listener.class).onText(action);
                return new ChatProtocolClient.Result(action, "", null);
            });
            var plan = mvc.perform(post("/api/v1/chat/stream").contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.TEXT_EVENT_STREAM).content("""
                            {"messages":[{"role":"user","content":"hello"}],"temporary":true,
                             "conversationId":"saved","jsonOutput":true,"outputLimit":1024,"debugToolsEnabled":false}
                            """)).andReturn();
            plan.getAsyncResult(5000);
            var response = mvc.perform(asyncDispatch(plan)).andReturn().getResponse().getContentAsString();
            assertTrue(response.contains(ticket.toString()),response);
            assertFalse(response.contains("A private preference"));
            assertFalse(sent.get().get(0).toString().contains("A private preference"));
            assertTrue(sent.get().get(1).toString().contains("A private preference"));
            verify(cache, never()).findSemantic(any(), any(), any(), any());
        } finally {
            SecurityContextHolder.clearContext();
            chat.shutdown();
        }
    }
}
