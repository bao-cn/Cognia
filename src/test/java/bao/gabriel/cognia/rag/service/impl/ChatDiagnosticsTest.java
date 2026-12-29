package bao.gabriel.cognia.rag.service.impl;

import bao.gabriel.cognia.common.exception.BusinessException;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ChatDiagnosticsTest {
    @Test
    void extractsOnlyRecognizedCodesWithoutCopyingProviderText() {
        assertEquals("HTTP_429", ChatServiceImpl.diagnosticCode(BusinessException.badRequest("模型服务错误（HTTP 429）：private")));
        assertEquals("APP_40300", ChatServiceImpl.diagnosticCode(BusinessException.forbidden("private")));
        assertNull(ChatServiceImpl.diagnosticCode(new RuntimeException("text containing 429")));
    }
}
