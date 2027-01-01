package bao.gabriel.cognia.system.controller;

import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.rag.service.ChatService;
import bao.gabriel.cognia.rag.service.ChatTools;
import bao.gabriel.cognia.rag.service.ChatUsage;
import bao.gabriel.cognia.system.dto.chat.TurnHistory;
import bao.gabriel.cognia.security.SecurityUtils;
import bao.gabriel.cognia.system.dto.chat.WorkspaceConversationPreview;
import bao.gabriel.cognia.system.dto.chat.ChatRequest;
import bao.gabriel.cognia.system.dto.chat.ForkConversationRequest;
import bao.gabriel.cognia.system.dto.chat.PublicChatModel;
import bao.gabriel.cognia.system.dto.model.PublicModelResponse;
import bao.gabriel.cognia.system.service.ChatConversationService;
import bao.gabriel.cognia.system.service.ModelConfigService;
import bao.gabriel.cognia.system.service.RagSettingService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/chat")
@RequiredArgsConstructor
public class ChatController {

    private final ModelConfigService modelConfigService;
    private final ChatService chatService;
    private final ChatConversationService conversationService;
    private final RagSettingService ragSettingService;
    private final ChatTools tools;

    @GetMapping("/capabilities")
    @PreAuthorize("isAuthenticated()")
    public ApiResponse<Map<String, Object>> capabilities() {
        var web = tools.webAccess(ragSettingService.getSetting(), null, true);
        boolean enabled = web.search() || web.fetch();
        return ApiResponse.success(Map.of(
                "retrievalAvailable", !tools.retrievalDisabled(),
                "webSearchEnabled", web.search(),
                "allowUserWebSearch", enabled && ragSettingService.allowUserWebSearch(),
                "webSearchAvailable", enabled));
    }

    @GetMapping("/models")
    @PreAuthorize("isAuthenticated()")
    public ApiResponse<List<PublicChatModel>> models() {
        return ApiResponse.success(modelConfigService.publicModels().stream()
                .map(this::toChatModel).toList());
    }

    @PostMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @PreAuthorize("hasAuthority('chat:use')")
    public SseEmitter stream(@Valid @RequestBody ChatRequest request) {
        return chatService.stream(request, SecurityUtils.getUserId());
    }

    @GetMapping("/conversations")
    @PreAuthorize("hasAuthority('chat:read')")
    public ApiResponse<List<bao.gabriel.cognia.system.dto.chat.ConversationSummaryResponse>> conversations(
            @RequestParam(defaultValue = "false") boolean archived,
            @RequestParam(required = false) String workspaceId,
            @RequestParam(defaultValue = "0") int offset) {
        return ApiResponse.success(conversationService.list(SecurityUtils.getUserId(), archived, workspaceId, offset));
    }

    @GetMapping("/workspaces/preview")
    @PreAuthorize("hasAuthority('chat:read')")
    public ApiResponse<List<WorkspaceConversationPreview>> workspacePreviews() {
        return ApiResponse.success(conversationService.workspacePreviews(SecurityUtils.getUserId()));
    }

    @PostMapping("/turns")
    @PreAuthorize("hasAuthority('chat:use')")
    public ApiResponse<ChatService.Submitted> submit(@Valid @RequestBody ChatRequest request) {
        return ApiResponse.success(chatService.submit(request, SecurityUtils.getUserId()));
    }

    @PostMapping("/conversations/{id}/interrupt")
    @PreAuthorize("hasAuthority('chat:use')")
    public ApiResponse<String> interrupt(@PathVariable String id, @Valid @RequestBody TurnHistory.Interrupted request) {
        var metrics = com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.objectNode();
        metrics.putPOJO("execution", request.execution());
        metrics.set("usage", new ChatUsage().snapshot(request.planning(), 0));
        var message = conversationService.finishTurn(id, SecurityUtils.getUserId(), request.execution().userMessageId(),
                null, request.content(), "", null, metrics.toString());
        return ApiResponse.success(message.toString());
    }

    public record RenameConversation(String title) {}

    @PutMapping("/conversations/{id}/title")
    @PreAuthorize("hasAuthority('chat:read')")
    public ApiResponse<Void> rename(@PathVariable String id, @RequestBody RenameConversation request) {
        conversationService.rename(id, SecurityUtils.getUserId(), request.title());
        return ApiResponse.success();
    }

    public record MoveConversation(String workspaceId) {}

    @PutMapping("/conversations/{id}/workspace")
    @PreAuthorize("hasAuthority('chat:read')")
    public ApiResponse<Void> move(@PathVariable String id, @RequestBody MoveConversation request) {
        conversationService.move(id, SecurityUtils.getUserId(), request.workspaceId());
        return ApiResponse.success();
    }

    @PutMapping("/workspaces/{id}/reset")
    @PreAuthorize("hasAuthority('chat:read')")
    public ApiResponse<Void> resetWorkspace(@PathVariable String id) {
        conversationService.resetWorkspace(id, SecurityUtils.getUserId());
        return ApiResponse.success();
    }

    @GetMapping("/conversations/{id}")
    @PreAuthorize("hasAuthority('chat:read')")
    public ApiResponse<bao.gabriel.cognia.system.dto.chat.ConversationDetailResponse> conversation(
            @PathVariable String id) {
        return ApiResponse.success(conversationService.detail(id, SecurityUtils.getUserId()));
    }

    @PostMapping("/conversations/{id}/fork")
    @PreAuthorize("hasAuthority('chat:use')")
    public ApiResponse<bao.gabriel.cognia.system.dto.chat.ConversationDetailResponse> forkConversation(
            @PathVariable String id, @Valid @RequestBody ForkConversationRequest request) {
        return ApiResponse.success(conversationService.fork(id, SecurityUtils.getUserId(), request.messageIndex()));
    }

    @PutMapping("/conversations/{id}/pin")
    @PreAuthorize("hasAuthority('chat:read')")
    public ApiResponse<Void> pinConversation(@PathVariable String id,
                                             @Valid @RequestBody bao.gabriel.cognia.system.dto.chat.PinConversationRequest request) {
        conversationService.setPinned(id, SecurityUtils.getUserId(), Boolean.TRUE.equals(request.pinned()));
        return ApiResponse.success();
    }

    @PutMapping("/conversations/{id}/archive")
    @PreAuthorize("hasAuthority('chat:read')")
    public ApiResponse<Void> archiveConversation(@PathVariable String id,
                                                 @RequestBody(required = false) bao.gabriel.cognia.system.dto.chat.ArchiveConversationRequest request) {
        boolean archived = request == null || request.archived() == null || request.archived();
        conversationService.archive(id, SecurityUtils.getUserId(), archived);
        return ApiResponse.success();
    }

    private PublicChatModel toChatModel(PublicModelResponse model) {
        return new PublicChatModel(model.id(), model.providerName(), model.modelId(),
                model.displayName(), model.supportsTools(), model.thinkingEnabled(), model.supportsVision(),
                model.reasoningEffort(), model.reasoningLevels());
    }
}
