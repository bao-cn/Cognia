package bao.gabriel.cognia.rag.service;

import bao.gabriel.cognia.rag.dto.CitationSource;
import bao.gabriel.cognia.system.service.ModelConfigService.ResolvedModel;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ChatToolLoopTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void runsToolRoundThenReturnsAnswerWithWebCitation() throws Exception {
        WebToolService web = mock(WebToolService.class);
        ChatEventFactory events = mock(ChatEventFactory.class);
        when(events.event(anyString())).thenReturn(JsonNodeFactory.instance.objectNode());
        when(events.citationsEvent(any())).thenReturn(JsonNodeFactory.instance.objectNode());
        when(web.execute("web_search", "{\"query\":\"x\"}", "key"))
                .thenReturn("{\"results\":[{\"url\":\"https://example.com\",\"title\":\"Example\",\"snippet\":\"s\"}]}");

        ArrayNode messages = mapper.createArrayNode();
        AtomicInteger rounds = new AtomicInteger();
        ChatToolLoop.Completion completion = (model, msgs, effort, emitter, includeTools, search, fetch, trace) -> {
            if (rounds.getAndIncrement() == 0) {
                ArrayNode calls = mapper.createArrayNode();
                ObjectNode call = calls.addObject();
                call.put("id", "call-1");
                call.putObject("function").put("name", "web_search").put("arguments", "{\"query\":\"x\"}");
                calls.addObject().put("id", "second").putObject("function").put("name", "web_search").put("arguments", "{}");
                return new ChatToolLoop.StreamOutcome("", "", calls, 10, 2, 5, 5);
            }
            return new ChatToolLoop.StreamOutcome("答案[1]", "thinking", mapper.createArrayNode(), 10, 2, 5, 5);
        };

        ChatToolLoop loop = new ChatToolLoop(web, events);
        ChatUsage usage = new ChatUsage();
        ChatToolLoop.Result result = loop.run(new ChatToolLoop.Context(model(), messages, null, new SseEmitter(1000L),
                true, true, false, null, new ArrayList<>(), usage, completion));

        assertEquals("答案[1]", result.answer());
        assertFalse(result.truncated());
        assertEquals(1, result.sources().size());
        CitationSource source = result.sources().get(0);
        assertEquals("https://example.com", source.url());
        assertEquals(1, source.index());
        assertEquals(2, usage.llmRounds());
        assertEquals(1, messages.get(0).path("tool_calls").size());
        verify(web, org.mockito.Mockito.times(1)).execute(anyString(), anyString(), anyString());
        assertEquals(20, usage.promptTokens());
        var snapshot = usage.snapshot(null, 0);
        assertEquals(1, snapshot.path("toolSteps").asInt());
        assertEquals(10, snapshot.path("cacheMissTokens").asInt());
        assertEquals(4, snapshot.path("completionTokens").asInt());
        assertEquals(10, usage.lastInput());
        assertTrue(snapshot.path("cacheKnown").asBoolean());
        verify(web).execute("web_search", "{\"query\":\"x\"}", "key");
    }

    @Test
    void stopsWhenModelRepeatsTheSameToolCall() throws Exception {
        WebToolService web = mock(WebToolService.class);
        ChatEventFactory events = mock(ChatEventFactory.class);
        when(events.event(anyString())).thenReturn(JsonNodeFactory.instance.objectNode());
        when(events.citationsEvent(any())).thenReturn(JsonNodeFactory.instance.objectNode());
        when(web.execute(anyString(), anyString(), anyString())).thenReturn("{}");

        ChatToolLoop.Completion completion = (model, msgs, effort, emitter, includeTools, search, fetch, trace) -> {
            ArrayNode calls = mapper.createArrayNode();
            ObjectNode call = calls.addObject();
            call.put("id", "same");
            call.putObject("function").put("name", "web_search").put("arguments", "{\"query\":\"x\"}");
            return new ChatToolLoop.StreamOutcome("", "", calls, 1, 1, 0, 1);
        };

        ChatToolLoop.Result result = new ChatToolLoop(web, events).run(new ChatToolLoop.Context(
                model(), mapper.createArrayNode(), null, new SseEmitter(1000L),
                true, true, false, null, new ArrayList<>(), new ChatUsage(), completion));

        assertTrue(result.truncated());
    }

    private ResolvedModel model() {
        return new ResolvedModel(1L, 1L, "test", "test", "http://localhost", "key", "CHAT", "model",
                "CHAT", true, true, false, false, null, Map.of(), null, null, 32000, null);
    }
}
