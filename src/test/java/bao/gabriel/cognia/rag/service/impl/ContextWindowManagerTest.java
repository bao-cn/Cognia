package bao.gabriel.cognia.rag.service.impl;

import bao.gabriel.cognia.common.ai.OpenAiCompatibleClient;
import bao.gabriel.cognia.common.ai.ProtocolClientSupport;
import bao.gabriel.cognia.system.service.ModelConfigService.ResolvedModel;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ContextWindowManagerTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final ResolvedModel model = new ResolvedModel(2L, 3L, "test", "test", "local", "", "chat",
            "example", "chat", false, true, false, false, null, null, null, null, 2000, 1024);

    private ArrayNode history() {
        ArrayNode messages = mapper.createArrayNode();
        messages.addObject().put("role", "system").put("content", "stable");
        for (int i = 0; i < 9; i++)
            messages.addObject().put("role", "user").put("content", i + "测".repeat(180));
        return messages;
    }

    @Test
    void extraBodyCannotRaiseOutputLimit() {
        var body = mapper.createObjectNode().put("max_tokens", 512);
        ProtocolClientSupport.mergeExtraBody(body, "{\"max_tokens\":9000}", mapper);
        assertEquals(512, body.get("max_tokens").intValue());
    }

    @Test
    void thresholdSummaryIsAutomaticScopedAndReused() {
        var client = mock(OpenAiCompatibleClient.class);
        var manager = new ContextWindowManager(client);
        when(client.mapper()).thenReturn(mapper);
        var response = mapper.createObjectNode();
        response.putArray("choices").addObject().putObject("message").put("content", "旧进度");
        when(client.postJson(any(), any(), any(), any(), any())).thenReturn(response);
        assertFalse(manager.prepare(history(), model, 90, "sum", 1L, true).compressed());
        assertFalse(manager.prepare(history(), model, 80, "sum", 1L, false).compressed());
        var compressed = manager.prepare(history(), model, 80, "sum", 1L, true);
        assertTrue(compressed.compressed());
        assertTrue(compressed.summaryTokens() > 0);
        assertEquals(5, compressed.droppedMessages());
        assertEquals(history().get(0), compressed.messages().get(0));
        assertEquals(history().get(9), compressed.messages().get(5));
        var cached = manager.prepare(history(), model, 80, "sum", 1L, false);
        assertTrue(cached.compressed());
        assertEquals(0, cached.summaryTokens());
        assertFalse(manager.prepare(history(), model, 80, "sum", 2L, false).compressed());
        assertFalse(manager.prepare(history(), model, 80, "changed", 1L, false).compressed());
        verify(client, times(1)).postJson(any(), any(), any(), any(), any());
        assertEquals(512, model.limitOutput(512).maxOutputTokensOrDefault());
        assertSame(model, model.limitOutput(4096));
    }
}
