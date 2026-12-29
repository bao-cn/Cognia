package bao.gabriel.cognia.rag.controller;

import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.rag.service.MemoryService;
import bao.gabriel.cognia.security.SecurityUtils;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/chat/memory")
@PreAuthorize("hasAuthority('chat:use')")
@RequiredArgsConstructor
public class MemoryController {
    private final MemoryService memory;

    public record Setting(@NotNull Boolean enabled) {}
    public record Input(@NotBlank @Size(max=600) String content, @Size(max=36) String workspaceId, @Positive Integer version) {}
    public record Action(@NotNull java.util.UUID ticket, @NotBlank @Size(max=32) String conversationId,
                         @NotNull @Positive Long userMessageId, @NotBlank @Size(max=24) String tool) {}

    @GetMapping
    public ApiResponse<MemoryService.Settings> list() {
        return ApiResponse.success(memory.settings(SecurityUtils.getUserId()));
    }

    @PutMapping
    public ApiResponse<Void> toggle(@RequestBody @Valid Setting input) {
        memory.toggle(SecurityUtils.getUserId(), input.enabled());
        return ApiResponse.success();
    }

    @PostMapping("/manual")
    public ApiResponse<Void> add(@RequestBody @Valid Input input) {
        memory.manual(SecurityUtils.getUserId(), null, input.workspaceId(), input.content(), null);
        return ApiResponse.success();
    }

    @PutMapping("/manual/{id}")
    public ApiResponse<Void> change(@PathVariable long id, @RequestBody @Valid Input input) {
        memory.manual(SecurityUtils.getUserId(), id, input.workspaceId(), input.content(), input.version());
        return ApiResponse.success();
    }

    @DeleteMapping("/manual/{id}")
    public ApiResponse<Void> remove(@PathVariable long id, @RequestParam int version) {
        memory.remove(SecurityUtils.getUserId(), id, version);
        return ApiResponse.success();
    }

    // The client can redeem a single planned operation, never submit arbitrary automatic memory edits.
    @PostMapping("/execute")
    public ApiResponse<String> execute(@RequestBody @Valid Action action) {
        return ApiResponse.success(memory.execute(SecurityUtils.getUserId(), action.conversationId(),
                action.userMessageId(), action.tool(), action.ticket()));
    }
}
