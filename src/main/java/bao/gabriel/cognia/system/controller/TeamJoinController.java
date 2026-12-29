package bao.gabriel.cognia.system.controller;

import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.security.SecurityUtils;
import bao.gabriel.cognia.system.service.TeamJoinService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/teams/{teamId}/requests")
@PreAuthorize("isAuthenticated()")
@RequiredArgsConstructor
public class TeamJoinController {
    private final TeamJoinService joins;
    public record Apply(@Size(max=300) String reason) {}
    public record Review(@NotNull Boolean approve) {}

    @GetMapping
    public ApiResponse<List<TeamJoinService.Request>> pending(@PathVariable long teamId) {
        return ApiResponse.success(joins.pending(teamId, SecurityUtils.getUserId()));
    }

    @PostMapping
    public ApiResponse<Void> apply(@PathVariable long teamId, @Valid @RequestBody Apply body) {
        joins.apply(teamId, SecurityUtils.getUserId(), body.reason());
        return ApiResponse.success();
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> withdraw(@PathVariable long teamId, @PathVariable long id) {
        joins.withdraw(teamId, id, SecurityUtils.getUserId());
        return ApiResponse.success();
    }

    @PostMapping("/{id}/review")
    public ApiResponse<Void> review(@PathVariable long teamId, @PathVariable long id, @Valid @RequestBody Review body) {
        joins.review(teamId, id, SecurityUtils.getUserId(), body.approve());
        return ApiResponse.success();
    }
}
