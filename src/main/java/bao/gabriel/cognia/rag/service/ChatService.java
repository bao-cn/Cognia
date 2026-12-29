package bao.gabriel.cognia.rag.service;

import bao.gabriel.cognia.system.dto.chat.ChatRequest;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

public interface ChatService {
    record Submitted(String conversationId, String userMessageId, java.util.List<Object> memoryTools) {}
    Submitted submit(ChatRequest request, Long userId);
    SseEmitter stream(ChatRequest request, Long userId);
}
