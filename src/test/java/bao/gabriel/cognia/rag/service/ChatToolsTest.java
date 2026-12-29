package bao.gabriel.cognia.rag.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.rag.service.impl.RetrievalServiceImpl;
import bao.gabriel.cognia.system.entity.RagSetting;
import bao.gabriel.cognia.system.entity.ToolSetting;
import bao.gabriel.cognia.system.service.*;
import org.junit.jupiter.api.Test;

import java.net.UnknownHostException;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ChatToolsTest {
    @Test
    void enforcesPerCallScopeAndUsesAuthenticatedViewer() throws Exception {
        var retrieval = mock(RetrievalService.class);
        var channels = mock(ChannelService.class);
        var rag = mock(RagSettingService.class);
        var settings = mock(ToolSettingService.class);
        when(rag.getSetting()).thenReturn(new RagSetting());
        when(settings.webFetchEnabled()).thenReturn(true);
        when(settings.getSetting()).thenReturn(new ToolSetting());
        var tools = new ChatTools(retrieval, channels, settings, rag, new WebToolService(null, settings, null), null);
        var scope = new ChatTools.Scope(null, List.of(11L), true);
        var empty = new ChatTools.Scope(null, null, false);
        var args = new ChatTools.Arguments("hello", null, null, null);
        assertThrows(BusinessException.class, () -> tools.execute("rag_retrieve", empty, args, 3L));
        assertThrows(BusinessException.class, () -> tools.execute("read_file", scope, args, 3L));
        assertThrows(BusinessException.class, () -> tools.execute("web_fetch", scope, args, 3L));
        assertThrows(BusinessException.class, () -> tools.execute("web_fetch", empty, args, 3L));
        assertEquals("[]", tools.execute("rag_retrieve", scope, args, 3L));
        verify(retrieval).retrieve("hello", 3L, List.of(11L));
        var service = new RetrievalServiceImpl(null, null, null, rag, null, null, null, null, settings);
        assertEquals(1, service.rerankTexts("hello", List.of("other", "hello world")).getFirst().index());
    }

    @Test
    void revokedToolsDisappearAndStaleCallsAreRejected() throws Exception {
        var settings = mock(ToolSettingService.class, CALLS_REAL_METHODS);
        var setting = new ToolSetting();
        doReturn(setting).when(settings).getSetting();
        var rag = mock(RagSettingService.class);
        when(rag.getSetting()).thenReturn(new RagSetting());
        var retrieval = mock(RetrievalService.class);
        var tools = new ChatTools(retrieval, mock(ChannelService.class), settings, rag,
                new WebToolService(null, settings, null), null);
        var scope = new ChatTools.Scope(null, List.of(11L), false);
        assertEquals(2, tools.definitions(scope).size());
        setting.setDisabledTools("rag_retrieve,rerank,read_file,run_command");
        assertFalse(setting.allowedNativeTools().contains("run_command"));
        assertTrue(setting.allowedNativeTools().contains("calculate"));
        assertTrue(tools.definitions(scope).isEmpty());
        for (String name : List.of("rag_retrieve", "rerank")) {
            assertThrows(BusinessException.class, () -> tools.execute(name, scope,
                    new ChatTools.Arguments("hello", null, List.of("hello world"), null), 3L));
        }
        verifyNoInteractions(retrieval);
    }

    @Test
    void fetchRejectsLocalAddresses() throws Exception {
        for (String host : List.of("127.0.0.1", "::1", "10.0.0.2", "169.254.169.254", "fd00::1")) {
            assertThrows(UnknownHostException.class, () -> WebToolService.publicAddresses(host));
        }
    }
}
