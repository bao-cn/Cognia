package bao.gabriel.cognia.system.controller;

import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.security.SecurityUtils;
import bao.gabriel.cognia.system.service.SkillService;
import bao.gabriel.cognia.system.service.SkillService.Draft;
import bao.gabriel.cognia.system.service.SkillService.Skill;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/skills")
@PreAuthorize("hasAuthority('chat:use')")
@RequiredArgsConstructor
public class SkillController {
    private final SkillService skills;

    @GetMapping
    public ApiResponse<List<Skill>> list(@RequestParam(required = false) String ownerType,
                                         @RequestParam(required = false) Long ownerId,
                                         @RequestParam(defaultValue = "false") boolean discover) {
        return ApiResponse.success(skills.list(SecurityUtils.getUserId(), ownerType, ownerId, discover));
    }

    @PostMapping
    public ApiResponse<Skill> create(@Valid @RequestBody Draft draft) {
        return ApiResponse.success(skills.save(SecurityUtils.getUserId(), null, draft));
    }

    @PutMapping("/{id}")
    public ApiResponse<Skill> update(@PathVariable Long id, @Valid @RequestBody Draft draft) {
        return ApiResponse.success(skills.save(SecurityUtils.getUserId(), id, draft));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@PathVariable Long id) {
        skills.delete(SecurityUtils.getUserId(), id);
        return ApiResponse.success();
    }

    @PutMapping("/{id}/subscription")
    public ApiResponse<Void> subscribe(@PathVariable Long id, @RequestParam boolean enabled) {
        skills.subscribe(SecurityUtils.getUserId(), id, enabled);
        return ApiResponse.success();
    }
}
