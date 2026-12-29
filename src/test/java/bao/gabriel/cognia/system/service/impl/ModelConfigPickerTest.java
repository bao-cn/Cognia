package bao.gabriel.cognia.system.service.impl;

import bao.gabriel.cognia.common.ai.OpenAiCompatibleClient;
import bao.gabriel.cognia.system.controller.ChatController;
import bao.gabriel.cognia.system.entity.ModelConfig;
import bao.gabriel.cognia.system.entity.ModelProvider;
import bao.gabriel.cognia.system.mapper.ModelConfigMapper;
import bao.gabriel.cognia.system.mapper.ModelProviderMapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ModelConfigPickerTest {
    @Test
    void exposesOrderedLabelsAndDefaultOnlyForThinkingModels() {
        var providers = mock(ModelProviderMapper.class);
        var models = mock(ModelConfigMapper.class);
        var client = mock(OpenAiCompatibleClient.class);
        when(client.mapper()).thenReturn(new ObjectMapper());
        var service = new ModelConfigServiceImpl(providers, models, null, null, null, client, null);
        var provider = new ModelProvider();
        provider.setId(7L);
        provider.setEnabled(true);
        when(providers.selectById(7L)).thenReturn(provider);
        var model = new ModelConfig();
        model.setProviderId(7L);
        model.setId(1L);
        model.setModelId("research");
        model.setThinkingEnabled(true);
        model.setReasoningEffort("high");
        model.setReasoningLevels("""
                [{"label":"Low","value":"vendor-low"},{"label":"high","value":"vendor-high"},{"label":"深入"}]
                """);
        when(models.selectList(any())).thenReturn(List.of(model));
        var controller = new ChatController(service, null, null, null, null);
        var choice = controller.models().data().getFirst();
        assertEquals(List.of("low", "high", "深入"), choice.reasoningLevels());
        assertEquals("high", choice.reasoningEffort());

        model.setThinkingEnabled(false);
        var plain = controller.models().data().getFirst();
        assertNull(plain.reasoningEffort());
        assertTrue(plain.reasoningLevels().isEmpty());
    }
}
