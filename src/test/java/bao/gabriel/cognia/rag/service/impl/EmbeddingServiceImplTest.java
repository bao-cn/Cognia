package bao.gabriel.cognia.rag.service.impl;

import bao.gabriel.cognia.common.ai.OpenAiCompatibleClient;
import bao.gabriel.cognia.rag.ingestion.EmbeddingHealthService;
import bao.gabriel.cognia.rag.service.VectorDimensionService;
import bao.gabriel.cognia.system.entity.RagSetting;
import bao.gabriel.cognia.system.service.ModelConfigService;
import bao.gabriel.cognia.system.service.RagSettingService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class EmbeddingServiceImplTest {
    private EmbeddingServiceImpl service(String response) throws Exception {
        var client = mock(OpenAiCompatibleClient.class);
        var settings = mock(RagSettingService.class);
        var models = mock(ModelConfigService.class);
        var setting = new RagSetting();
        setting.setEmbeddingModelId(1L);
        when(settings.getSetting()).thenReturn(setting);
        when(models.resolveModel(1L)).thenReturn(mock(ModelConfigService.ResolvedModel.class));
        var json = new ObjectMapper();
        when(client.mapper()).thenReturn(json);
        when(client.postJson(any(), eq("/embeddings"), any(), any(), any())).thenReturn(json.readTree(response));
        return new EmbeddingServiceImpl(settings, models, client,
                mock(VectorDimensionService.class), mock(EmbeddingHealthService.class));
    }

    @Test
    void restoresInputOrderForOutOfOrderEmbeddings() throws Exception {
        var model = service("""
                {"data":[{"index":2,"embedding":[3]},{"index":0,"embedding":[1]},{"index":1,"embedding":[2]}]}
                """);
        var results = model.embedAll(List.of("a", "b", "c"));
        assertEquals(List.of(1f, 2f, 3f), results.stream().map(r -> r.vector()[0]).toList());
    }

    @Test
    void rejectsMissingAndDuplicateEmbeddingsInsteadOfReusingVectors() throws Exception {
        for (String response : List.of("""
                {"data":[{"index":0,"embedding":[1]}]}
                """, """
                {"data":[{"index":1,"embedding":[2]},{"index":1,"embedding":[2]}]}
                """)) {
            var model = service(response);
            assertThrows(IllegalStateException.class, () -> model.embedAll(List.of("a", "b")));
        }
    }
}
