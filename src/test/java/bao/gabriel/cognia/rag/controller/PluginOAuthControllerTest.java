package bao.gabriel.cognia.rag.controller;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.entity.ToolSetting;
import bao.gabriel.cognia.system.service.PluginOAuthService;
import bao.gabriel.cognia.system.service.ToolSettingService;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PluginOAuthControllerTest {
    @Test
    void onlyConfiguredEnabledProvidersExposePublicRegistration() {
        var tools = mock(ToolSettingService.class);
        var setting = new ToolSetting();
        when(tools.getSetting()).thenReturn(setting);
        var app = mock(PluginOAuthService.class);
        when(app.required("github")).thenReturn(new PluginOAuthService.Application("id", "private-key", null, null, "read:user"));
        var controller = new PluginOAuthController(tools, app, mock(bao.gabriel.cognia.security.SecurityCryptoService.class), null);
        var start = new PluginOAuthController.Start("test", 48291);
        var info = controller.start("github", start);
        assertEquals("id", info.getBody().data().clientId());
        assertFalse(info.toString().contains("private-key"));
        assertTrue(info.getHeaders().getCacheControl().contains("no-store"));
        assertThrows(BusinessException.class, () -> controller.exchange("github",
                new PluginOAuthController.Grant("code", "x".repeat(43), 80, null, null)));
        assertThrows(BusinessException.class, () -> controller.exchange("github",
                new PluginOAuthController.Grant("code", "invalid", 49812, null, null)));
        setting.setDisabledTools("mcp_call");
        assertThrows(BusinessException.class, () -> controller.start("github", start));
    }
}
