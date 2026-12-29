package bao.gabriel.cognia.rag.visual;

import bao.gabriel.cognia.common.ai.OpenAiCompatibleClient;
import bao.gabriel.cognia.common.util.TokenEstimator;
import bao.gabriel.cognia.rag.dto.RetrievedChunk;
import bao.gabriel.cognia.system.service.ModelConfigService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class VisualRetrievalTest {
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void redactsImageBlocksInPromptAndProviderTraceWithoutChangingRequests() throws Exception {
        var messages = json.createArrayNode();
        var message = messages.addObject().put("role", "user").put("content", "Look");
        VisualContext.append(message, Map.of(2, "data:image/png;base64,SECRET"));
        var trace = VisualContext.forTrace(messages);
        assertFalse(trace.toString().contains("SECRET"));
        assertTrue(messages.toString().contains("SECRET"));
        assertTrue(trace.toString().contains("[2]"));
        assertTrue(TokenEstimator.estimateMessages(messages) > 1024);
        var other = json.readTree("""
                {"input":[{"type":"input_image","image_url":"SECRET"}],
                 "messages":[{"content":[{"type":"image","source":{"type":"base64","data":"SECRET"}}]}]}
                """);
        assertFalse(VisualContext.forTrace(other).toString().contains("SECRET"));
    }

    @Test
    void malformedEmbeddingsAndExternalImageQueriesNeverBecomeVectors() throws Exception {
        var model = mock(ModelConfigService.ResolvedModel.class);
        when(model.dimension()).thenReturn(2);
        var client = mock(OpenAiCompatibleClient.class);
        var encoder = new VisualEmbeddingService(mock(ModelConfigService.class), client);
        assertThrows(IllegalArgumentException.class, () -> encoder.query(model, null, "https://example.org/image"));
        verifyNoInteractions(client);
        when(client.mapper()).thenReturn(json);
        for (String row : List.of("[1]", "[0,0]", "[1,null]", "[1,\"2\"]", "[1,2,3]")) {
            when(client.postJson(any(), any(), any(), any(), any()))
                    .thenReturn(json.readTree("{\"data\":[{\"embedding\":" + row + "}]}"));
            assertThrows(IllegalStateException.class, () -> encoder.query(model, "query", null));
        }
    }

    @Test
    void fusionRewardsSamePageWithoutMergingUnrelatedDocumentsOrOtherImages() {
        var text = List.of(item(1, 1, 1), item(2, 2, 1), item(3, 2, 2));
        var images = List.of(item(-1, 2, 2), item(-2, 2, 2), item(-3, 3, 1));
        var fused = VisualSearchService.fuse(text, images, 10, false);
        assertEquals(5, fused.size());
        assertEquals(-3L, VisualSearchService.fuse(text, List.of(images.getLast()), 1, true).getFirst().id());
        assertEquals(3L, fused.getFirst().id());
        assertEquals(1L, fused.getFirst().visual().id());
        assertEquals(3, fused.stream().filter(item -> item.visual() != null).count());
        assertEquals(text, VisualSearchService.fuse(text, List.of(), 5, false));
        assertEquals(1, VisualSearchService.fuse(text, images, 1, false).size());
    }

    private RetrievedChunk item(long id, long document, int page) {
        return new RetrievedChunk(id, document, 1L, "channel", "slug", "USER", 1L, false,
                "test.pdf", "chunk", 0, page, "title", "author", "pdf", "file", "model",
                null, false, 0.9, id < 0 ? new RetrievedChunk.Visual(-id, 1) : null);
    }
}
