package bao.gabriel.cognia.system.controller;

import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.security.SecurityUtils;
import bao.gabriel.cognia.system.service.PluginOAuthService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/admin/oauth/plugins")
@RequiredArgsConstructor
public class AdminPluginOAuthController {
    private final PluginOAuthService service;

    @GetMapping
    @PreAuthorize("hasAuthority('settings:read')")
    public ApiResponse<List<PluginOAuthService.View>> list() {
        return ApiResponse.success(service.list());
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('settings:update')")
    public ApiResponse<PluginOAuthService.View> update(@PathVariable String id, @Valid @RequestBody PluginOAuthService.Update input) {
        return ApiResponse.success(service.update(id, input, SecurityUtils.getUserId()));
    }
}
