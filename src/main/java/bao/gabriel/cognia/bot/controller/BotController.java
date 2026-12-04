package bao.gabriel.cognia.bot.controller;

import bao.gabriel.cognia.bot.dto.BotChannelOption;
import bao.gabriel.cognia.bot.dto.BotEnabledRequest;
import bao.gabriel.cognia.bot.dto.BotResponse;
import bao.gabriel.cognia.bot.dto.BotUserBindingResponse;
import bao.gabriel.cognia.bot.dto.CreateBotBindingRequest;
import bao.gabriel.cognia.bot.dto.SaveBotRequest;
import bao.gabriel.cognia.bot.service.BotChannelCatalog;
import bao.gabriel.cognia.bot.service.BotCredentialService;
import bao.gabriel.cognia.bot.service.BotService;
import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.security.SecurityUtils;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/bots")
@RequiredArgsConstructor
public class BotController {

    private final BotService botService;
    private final BotChannelCatalog channelCatalog;
    private final BotCredentialService credentialService;

    @GetMapping
    @PreAuthorize("hasAuthority('bot:read')")
    public ApiResponse<List<BotResponse>> list() {
        return ApiResponse.success(botService.list(SecurityUtils.getUserId()));
    }

    @GetMapping("/callback-base")
    @PreAuthorize("hasAuthority('bot:read')")
    public ApiResponse<Map<String, String>> callbackBase() {
        return ApiResponse.success(Map.of(
                "baseUrl", credentialService.callbackBaseUrl(),
                "environment", credentialService.environment()));
    }

    @GetMapping("/channels")
    @PreAuthorize("hasAuthority('bot:read')")
    public ApiResponse<List<BotChannelOption>> channels() {
        return ApiResponse.success(channelCatalog.eligible(SecurityUtils.getUserId()));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('bot:read')")
    public ApiResponse<BotResponse> get(@PathVariable Long id) {
        return ApiResponse.success(botService.get(id, SecurityUtils.getUserId()));
    }

    @PostMapping
    @PreAuthorize("hasAuthority('bot:manage')")
    public ApiResponse<BotResponse> create(@Valid @RequestBody SaveBotRequest request) {
        return ApiResponse.success(botService.create(SecurityUtils.getUserId(), request));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('bot:manage')")
    public ApiResponse<BotResponse> update(@PathVariable Long id, @Valid @RequestBody SaveBotRequest request) {
        return ApiResponse.success(botService.update(id, SecurityUtils.getUserId(), request));
    }

    @PatchMapping("/{id}/enabled")
    @PreAuthorize("hasAuthority('bot:manage')")
    public ApiResponse<BotResponse> setEnabled(@PathVariable Long id, @Valid @RequestBody BotEnabledRequest request) {
        return ApiResponse.success(botService.setEnabled(id, SecurityUtils.getUserId(), request.enabled()));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('bot:manage')")
    public ApiResponse<Void> delete(@PathVariable Long id) {
        botService.delete(id, SecurityUtils.getUserId());
        return ApiResponse.success();
    }

    @GetMapping("/{id}/bindings")
    @PreAuthorize("hasAuthority('bot:read')")
    public ApiResponse<List<BotUserBindingResponse>> bindings(@PathVariable Long id) {
        return ApiResponse.success(botService.listBindings(id, SecurityUtils.getUserId()));
    }

    @PostMapping("/{id}/bindings")
    @PreAuthorize("hasAuthority('bot:manage')")
    public ApiResponse<BotUserBindingResponse> addBinding(
            @PathVariable Long id, @Valid @RequestBody CreateBotBindingRequest request) {
        return ApiResponse.success(botService.addBinding(id, SecurityUtils.getUserId(), request));
    }

    @DeleteMapping("/{id}/bindings/{bindingId}")
    @PreAuthorize("hasAuthority('bot:manage')")
    public ApiResponse<Void> removeBinding(@PathVariable Long id, @PathVariable Long bindingId) {
        botService.removeBinding(id, bindingId, SecurityUtils.getUserId());
        return ApiResponse.success();
    }


}
