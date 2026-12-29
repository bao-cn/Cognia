package bao.gabriel.cognia.system.controller;

import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.common.api.PageResult;
import bao.gabriel.cognia.system.service.AdminSkillService;
import jakarta.validation.constraints.*;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/admin/skills")
@RequiredArgsConstructor
public class AdminSkillController {
    private final AdminSkillService service;

    @GetMapping
    @PreAuthorize("hasAuthority('console:access') and hasAuthority('skill:read')")
    public ApiResponse<PageResult<AdminSkillService.Entry>> page(
            @RequestParam(defaultValue = "1") @Min(1) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(defaultValue = "") @Size(max = 100) String keyword,
            @RequestParam(required = false) Boolean isPublic,
            @RequestParam(required = false) Boolean enabled) {
        return ApiResponse.success(service.page(page, size, keyword, isPublic, enabled));
    }

    @PutMapping("/{id}/enabled")
    @PreAuthorize("hasAuthority('console:access') and hasAuthority('skill:update')")
    public ApiResponse<Void> setEnabled(@PathVariable Long id, @RequestParam boolean enabled) {
        service.setEnabled(id, enabled);
        return ApiResponse.success();
    }
}
