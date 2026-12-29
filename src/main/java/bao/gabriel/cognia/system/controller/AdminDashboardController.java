package bao.gabriel.cognia.system.controller;

import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.rag.service.ChatTraceService;
import bao.gabriel.cognia.common.exception.BusinessException;
import java.util.Map;
import bao.gabriel.cognia.common.api.PageQuery;
import bao.gabriel.cognia.common.api.PageResult;
import bao.gabriel.cognia.system.dto.dashboard.AdminDashboardResponse;
import bao.gabriel.cognia.system.dto.dashboard.AdminDashboardResponse.TrendPoint;
import bao.gabriel.cognia.system.service.AdminDashboardService;
import bao.gabriel.cognia.system.service.DashboardQueries;
import bao.gabriel.cognia.system.service.DashboardQueries.*;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/v1/admin/dashboard")
@RequiredArgsConstructor
@PreAuthorize(AdminDashboardController.READ)
public class AdminDashboardController {
    static final String READ = "hasAnyAuthority('dashboard:read', 'user:read', 'settings:read')";
    private final AdminDashboardService dashboardService;
    private final DashboardQueries details;
    private final ChatTraceService traces;

    public record Stage(String name, String status, long startMs, long durationMs) {}

    @GetMapping("/stages/{traceId}")
    @PreAuthorize(READ + " and hasAnyAuthority('trace:read','settings:read')")
    public ApiResponse<List<Stage>> stages(@PathVariable String traceId) {
        var detail = traces.detail(traceId);
        if (detail == null) throw BusinessException.notFound("链路记录不存在或已过期");
        if (!(detail.trace().get("stages") instanceof List<?> stages)) return ApiResponse.success(List.of());
        // Never return the full trace, prompts, provider body, or arbitrary stage details here.
        var result = new java.util.ArrayList<Stage>();
        for (Object raw : stages) {
            if (raw instanceof Map<?, ?> stage && stage.get("name") instanceof String name
                    && name.matches("retrieval|prompt|llm[.]round[0-9]+|postprocess|done")
                    && stage.get("status") instanceof String status && status.matches("SUCCESS|FAILED|TRUNCATED")
                    && stage.get("startMs") instanceof Number start && stage.get("durationMs") instanceof Number duration) {
                result.add(new Stage(name, status, start.longValue(), duration.longValue()));
            }
        }
        return ApiResponse.success(result);
    }

    @GetMapping
    public ApiResponse<AdminDashboardResponse> overview() {
        return ApiResponse.success(dashboardService.overview());
    }

    @GetMapping("/trends")
    public ApiResponse<List<TrendPoint>> trends(@RequestParam LocalDate start, @RequestParam LocalDate end) {
        return ApiResponse.success(details.trends(start, end));
    }

    @GetMapping("/usage")
    public ApiResponse<PageResult<Usage>> usage(@RequestParam Group group,
            @RequestParam(defaultValue = "TOKENS") Order order, @RequestParam(required = false) String keyword,
            @Valid PageQuery page) {
        return ApiResponse.success(details.usage(group, order, keyword, page));
    }

    @GetMapping("/requests")
    public ApiResponse<PageResult<Request>> requests(@RequestParam(defaultValue = "ALL") Filter filter,
            @RequestParam(required = false) String model, @RequestParam(required = false) String error,
            @RequestParam(required = false) String keyword, @Valid PageQuery page) {
        return ApiResponse.success(details.requests(filter, model, error, keyword, page));
    }

    @GetMapping("/ingestion")
    @PreAuthorize(READ + " and hasAnyAuthority('ingestion:read','settings:read')")
    public ApiResponse<PageResult<Event>> ingestion(@RequestParam(defaultValue = "false") boolean embedding,
            @RequestParam(required = false) String keyword, @RequestParam(required = false) String status,
            @Valid PageQuery page) {
        return ApiResponse.success(details.events(embedding ? Feed.EMBEDDING : Feed.JOBS, keyword, status, page));
    }

    @GetMapping("/tasks")
    @PreAuthorize(READ + " and hasAnyAuthority('audit:read','settings:read')")
    public ApiResponse<PageResult<Event>> tasks(@RequestParam(required = false) String keyword,
            @RequestParam(required = false) String status, @Valid PageQuery page) {
        return ApiResponse.success(details.events(Feed.TASKS, keyword, status, page));
    }
}
