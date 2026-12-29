package bao.gabriel.cognia.common.ai;

import bao.gabriel.cognia.rag.service.ChatToolLoop;
import bao.gabriel.cognia.rag.service.ChatUsage;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

class ChatUsageStreamTest {
    private final ObjectMapper json = new ObjectMapper();

    private ChatUsage read(ChatProtocolClient client, String payload) {
        var stream = new ByteArrayInputStream(payload.getBytes(StandardCharsets.UTF_8));
        ChatProtocolClient.Result result = ReflectionTestUtils.invokeMethod(client, "readStream",
                stream, json, mock(ChatProtocolClient.Listener.class));
        assertNotNull(result);
        var usage = new ChatUsage();
        usage.add(new ChatToolLoop.StreamOutcome(result.content(), result.reasoning(), result.toolCalls(),
                result.promptTokens(), result.completionTokens(), result.promptCacheHitTokens(), result.promptCacheMissTokens()),
                json.createArrayNode(), 2_000_000_000L);
        return usage;
    }

    @Test
    void parsesCacheDetailsAcrossProviders() {
        var chat = read(new OpenAiChatProtocolClient(null), """
                data: {"usage":{"prompt_tokens":100,"completion_tokens":30,"prompt_tokens_details":{"cached_tokens":70}}}

                """);
        var responses = read(new OpenAiResponseProtocolClient(null), """
                data: {"type":"response.completed","response":{"usage":{"input_tokens":100,"output_tokens":30,"input_tokens_details":{"cached_tokens":70}}}}

                """);
        var anthropic = read(new AnthropicMessagesProtocolClient(null), """
                data: {"type":"message_start","message":{"usage":{"input_tokens":20,"cache_creation_input_tokens":10,"cache_read_input_tokens":70,"output_tokens":1}}}

                data: {"type":"message_delta","usage":{"output_tokens":30}}

                """);
        for (var usage : java.util.List.of(chat, responses, anthropic)) {
            assertEquals(100, usage.promptTokens());
            assertEquals(30, usage.completionTokens());
            assertEquals(70, usage.promptCacheHitTokens());
            assertEquals(30, usage.promptCacheMissTokens());
            assertFalse(usage.snapshot(null, 0).get("estimated").asBoolean());
        }
    }

    @Test
    void distinguishesUnknownCacheAndMissingUsageFromZero() {
        var usage = read(new OpenAiChatProtocolClient(null), """
                data: {"usage":{"prompt_tokens":120}}

                data: {"usage":{"completion_tokens":0}}

                """);
        assertEquals(120, usage.promptTokens());
        assertFalse(usage.snapshot(null, 0).get("cacheKnown").asBoolean());
        assertFalse(usage.snapshot(null, 0).get("estimated").asBoolean());
        usage.add(new ChatToolLoop.StreamOutcome("测试", "推理", json.createArrayNode(), null, null, null, null),
                json.createArrayNode(), 500_000_000L);
        var counters = usage.snapshot(null, 0);
        assertEquals(4, counters.path("completionTokens").asInt());
        assertEquals(2500, counters.path("modelMs").asInt());
        assertTrue(counters.path("estimated").asBoolean());
    }
}
