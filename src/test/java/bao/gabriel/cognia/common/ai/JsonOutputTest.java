package bao.gabriel.cognia.common.ai;

import bao.gabriel.cognia.system.service.ModelConfigService.ResolvedModel;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class JsonOutputTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final OpenAiCompatibleClient client = mock(OpenAiCompatibleClient.class);
    private final ChatProtocolClient.Listener listener = mock(ChatProtocolClient.Listener.class);

    private void open(String path, ObjectNode body, boolean enabled) {
        var request = new ChatProtocolClient.Request(mock(ResolvedModel.class), mapper.createArrayNode(),
                null, false, null, null, enabled);
        ProtocolClientSupport.openStream(client, path, request, body, listener);
    }

    @SuppressWarnings("unchecked")
    private HttpResponse<InputStream> response(int status, String text) {
        HttpResponse<InputStream> result = mock(HttpResponse.class);
        when(result.statusCode()).thenReturn(status);
        when(result.body()).thenReturn(new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
        return result;
    }

    @Test
    void requestsJsonOnlyForOptedInCallsAndPreservesExplicitFormat() throws Exception {
        var ok = response(200, "");
        when(client.stream(any(), any(), any(), any())).thenReturn(ok);
        open("/chat/completions", mapper.createObjectNode(), true);
        open("/responses", mapper.createObjectNode(), true);
        open("/chat/completions", mapper.createObjectNode(), false);
        var configured = mapper.createObjectNode();
        configured.putObject("response_format").put("type", "json_schema");
        open("/chat/completions", configured, true);
        var bodies = ArgumentCaptor.forClass(ObjectNode.class);
        verify(listener, times(4)).onRequest(bodies.capture());
        var sent = bodies.getAllValues();
        assertEquals("json_object", sent.get(0).at("/response_format/type").asText());
        assertEquals("json_object", sent.get(1).at("/text/format/type").asText());
        assertFalse(sent.get(2).has("response_format"));
        assertEquals("json_schema", sent.get(3).at("/response_format/type").asText());
    }

    @Test
    void retriesOnlyAnUnsupportedFormatBeforeStreaming() throws Exception {
        var unsupported = response(400, "unsupported response_format");
        var ok = response(200, "");
        var invalid = response(400, "invalid model");
        when(client.stream(any(), any(), any(), any())).thenReturn(unsupported).thenReturn(ok).thenReturn(invalid);
        open("/chat/completions", mapper.createObjectNode(), true);
        var bodies = ArgumentCaptor.forClass(ObjectNode.class);
        verify(listener, times(2)).onRequest(bodies.capture());
        assertFalse(bodies.getValue().has("response_format"));
        assertThrows(RuntimeException.class, () -> open("/chat/completions", mapper.createObjectNode(), true));
        verify(client, times(3)).stream(any(), any(), any(), any());
    }
}
