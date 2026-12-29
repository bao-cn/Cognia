package bao.gabriel.cognia.rag.controller;

import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.rag.service.ChatTools;
import bao.gabriel.cognia.security.SecurityUtils;
import bao.gabriel.cognia.system.service.ToolSettingService;
import bao.gabriel.cognia.system.service.PromptSettingService;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import java.util.List;
import bao.gabriel.cognia.system.dto.tool.AgentSettings;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/chat/tools")
@PreAuthorize("hasAuthority('chat:use')")
@RequiredArgsConstructor
public class ChatToolsController {
    private final ChatTools tools;
    private final ToolSettingService settings;
    private final PromptSettingService prompts;

    public record DesktopPolicy(String account, List<String> allowed, String plan, String answer, AgentSettings agent,
                                java.util.Map<String, String> prompts, java.util.Map<String, String> descriptions) {}

    @GetMapping("/desktop")
    public ResponseEntity<ApiResponse<DesktopPolicy>> desktop() {
        var prompt = prompts.getSetting();
        var toolsSetting = settings.getSetting();
        var templates = prompt.templates();
        var login = SecurityUtils.getLoginUserOrNull();
        var policy = new DesktopPolicy(login == null ? null : login.getUserId().toString(), toolsSetting.allowedNativeTools(),
                prompt.agentPlanPrompt(), prompt.agentAnswerPrompt(), toolsSetting.agentSettings(),
                bao.gabriel.cognia.system.service.PromptTemplates.group(templates, "agent."),
                bao.gabriel.cognia.system.service.PromptTemplates.group(templates, "tools."));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.success(policy));
    }

    public record Call(@Valid @NotNull ChatTools.Scope scope, @Valid @NotNull ChatTools.Arguments arguments) {}

    @PostMapping
    public ApiResponse<Object> definitions(@RequestBody @Valid ChatTools.Scope scope) {
        return ApiResponse.success(new com.fasterxml.jackson.databind.ObjectMapper()
                .convertValue(tools.definitions(scope), Object.class));
    }

    @PostMapping("/{name}")
    public ApiResponse<String> execute(@PathVariable String name, @RequestBody @Valid Call request) throws Exception {
        String result = tools.execute(name, request.scope(), request.arguments(), SecurityUtils.getUserId());
        return ApiResponse.success(result.length() <= 20000 ? result : result.substring(0, 20000) + "…");
    }
}
