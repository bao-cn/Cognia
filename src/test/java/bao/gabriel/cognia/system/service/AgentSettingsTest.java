package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.rag.controller.ChatToolsController;
import bao.gabriel.cognia.system.dto.prompt.UpdatePromptSettingRequest;
import bao.gabriel.cognia.system.dto.tool.UpdateToolSettingRequest;
import bao.gabriel.cognia.system.dto.tool.AgentSettings;
import bao.gabriel.cognia.system.entity.PromptSetting;
import bao.gabriel.cognia.system.entity.ToolSetting;
import bao.gabriel.cognia.system.mapper.PromptSettingMapper;
import bao.gabriel.cognia.system.mapper.ToolSettingMapper;
import bao.gabriel.cognia.system.service.impl.PromptSettingServiceImpl;
import bao.gabriel.cognia.system.service.impl.ToolSettingServiceImpl;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AgentSettingsTest {
    @Test
    void zeroDisablesOnlyThePlanningBudget() {
        try (var factory = jakarta.validation.Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            for (int budget : new int[]{-1, 0, 1, 4095, 4096, 10000000, 10000001}) {
                var limits = new AgentSettings(20, 30, 8, 10000, budget, 1024, 2, true, "ask");
                assertEquals(budget == 0 || (budget >= 4096 && budget <= 10000000), validator.validate(limits).isEmpty());
            }
        }
    }

    @Test
    void allDefaultTemplatesAreEnglishAndRespectTheUsersLanguage() {
        var prompt = new PromptSettingServiceImpl(null, mock(SiteSettingService.class)).getDefaults();
        var items = new java.util.ArrayList<>(prompt.templates().values());
        items.addAll(List.of(prompt.systemPrompt(), prompt.ragPrompt(), prompt.toolPrompt(), prompt.expiredPrompt(),
                prompt.botSystemPrompt(), prompt.agentAnswerPrompt(), prompt.agentPlanPrompt(),
                prompt.compressionPrompt(), prompt.imageCaptionPrompt()));
        for (String text : items) assertFalse(text.matches("(?s).*\\p{IsHan}.*"), text);
        assertTrue(prompt.templates().get("language").contains("latest substantive user instruction"));
        assertTrue(prompt.agentAnswerPrompt().contains("user's language"));
        assertTrue(prompt.expiredPrompt().contains("status=expired"));
    }

    @Test
    void promptVariablesAreRequiredAndExpandedOnlyOnce() {
        var setting = new PromptSetting();
        assertThrows(BusinessException.class, () -> PromptTemplates.update(setting, java.util.Map.of("skills", "{{skill}}")));
        assertThrows(BusinessException.class, () -> PromptTemplates.update(setting, java.util.Map.of("unknown", "abc")));
        var patch = java.util.Map.of("skills", "{{skill}} / {{request}}");
        setting.setAdditionalPrompts(PromptTemplates.update(setting, patch));
        assertEquals("{{request}} / $1", setting.render("skills", java.util.Map.of("skill", "{{request}}", "request", "$1")));
    }

    @Test
    void consoleChangesReachDesktopWithoutExposingOtherSettings() {
        var promptMapper = mock(PromptSettingMapper.class);
        var toolMapper = mock(ToolSettingMapper.class);
        var site = mock(SiteSettingService.class);
        when(promptMapper.selectById(1L)).thenReturn(new PromptSetting());
        when(toolMapper.selectById(1L)).thenReturn(new ToolSetting());
        var prompts = new PromptSettingServiceImpl(promptMapper, site);
        var tools = new ToolSettingServiceImpl(toolMapper, null, site);
        var controller = new ChatToolsController(null, tools, prompts);
        var original = controller.desktop().getBody().data();
        assertEquals(PromptSetting.DEFAULT_AGENT_PLAN, original.plan());
        assertTrue(original.allowed().containsAll(List.of("run_command", "office_create", "office_convert", "mcp_list", "mcp_call")));
        assertTrue(original.descriptions().keySet().containsAll(ToolSetting.NATIVE_TOOLS));
        assertTrue(original.prompts().containsKey("checkDelivery"));
        prompts.updateSettings(new UpdatePromptSettingRequest(null, null, null, null,
                " 先读文档 ", "列出结果", null, null, null, java.util.Map.of("agent.runtime", "使用内置 Python")), 1L);
        tools.updateSettings(new UpdateToolSettingRequest(null, null, null, null, null, null,
                List.of("run_command", "calculate", "office_create", "office_convert", "mcp_call"), new AgentSettings(30, 20, 10, 18000, 50000, 2048, 1, false, "auto")), 1L);
        var current = controller.desktop().getBody().data();
        assertEquals(0, original.agent().maxSteps());
        assertEquals(new AgentSettings(30, 20, 10, 18000, 50000, 2048, 1, false, "auto"), current.agent());
        assertEquals(current.agent(), tools.getAdminSettings().agent());
        assertEquals("使用内置 Python", current.prompts().get("runtime"));
        assertTrue(current.descriptions().containsKey("office_edit"));
        assertEquals("先读文档", current.plan());
        assertEquals("列出结果", current.answer());
        assertFalse(current.allowed().contains("run_command"));
        assertFalse(current.allowed().contains("office_create"));
        assertFalse(current.allowed().contains("office_convert"));
        assertFalse(current.allowed().contains("calculate"));
        assertFalse(current.allowed().contains("mcp_call"));
        assertTrue(current.allowed().contains("mcp_list"));
        assertTrue(current.allowed().contains("file_info"));
        assertThrows(BusinessException.class, () -> tools.updateSettings(
                new UpdateToolSettingRequest(null, null, null, null, null, null, List.of("unknown"), null), 1L));
        prompts.reset(1L);
        tools.updateSettings(new UpdateToolSettingRequest(null, null, null, null, null, null, List.of(), original.agent()), 1L);
        assertEquals(original, controller.desktop().getBody().data());
    }
}
