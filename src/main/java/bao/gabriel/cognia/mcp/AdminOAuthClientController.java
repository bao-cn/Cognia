package bao.gabriel.cognia.mcp;

import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.common.api.PageQuery;
import bao.gabriel.cognia.common.api.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/admin/oauth/clients")
@RequiredArgsConstructor
@PreAuthorize("hasAuthority('settings:read')")
public class AdminOAuthClientController {
    private static final String WRITE = "hasAuthority('settings:read') and hasAuthority('settings:update')";
    private final McpClients clients;
    private final McpOAuth oauth;

    @GetMapping("/guide")
    public ApiResponse<McpOAuth.Connection> guide() {
        return ApiResponse.success(oauth.connection());
    }

    @GetMapping
    public ApiResponse<PageResult<McpClients.App>> list(@Valid PageQuery page,
            @RequestParam(defaultValue = "") @Size(max = 100) String keyword) {
        return ApiResponse.success(clients.list(page, keyword.strip()));
    }

    @PostMapping
    @PreAuthorize(WRITE)
    public ResponseEntity<ApiResponse<McpClients.Issued>> create(@RequestBody McpClients.Draft draft) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(ApiResponse.success(clients.create(draft, false)));
    }

    @PostMapping("/{id}/reset-secret")
    @PreAuthorize(WRITE)
    public ResponseEntity<ApiResponse<McpClients.Issued>> resetSecret(@PathVariable String id,
                                                                     @RequestBody McpClients.Reset reset) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(ApiResponse.success(clients.resetSecret(id, reset)));
    }

    @PutMapping("/{id}")
    @PreAuthorize(WRITE)
    public ApiResponse<McpClients.App> update(@PathVariable String id, @RequestBody McpClients.Draft draft) {
        return ApiResponse.success(clients.update(id, draft));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize(WRITE)
    public ApiResponse<Void> delete(@PathVariable String id, @RequestParam int revision) {
        clients.delete(id, revision);
        return ApiResponse.success();
    }

    @GetMapping("/{id}/grants")
    public ApiResponse<PageResult<McpClients.Authorization>> grants(@PathVariable String id, @Valid PageQuery page,
            @RequestParam(defaultValue = "") @Size(max = 100) String keyword) {
        return ApiResponse.success(clients.grants(id, page, keyword.strip()));
    }

    @DeleteMapping("/{id}/grants/{grant}")
    @PreAuthorize(WRITE)
    public ApiResponse<Void> revoke(@PathVariable String id, @PathVariable UUID grant) {
        clients.revoke(id, grant);
        return ApiResponse.success();
    }

    @DeleteMapping("/{id}/grants")
    @PreAuthorize(WRITE)
    public ApiResponse<Void> revokeAll(@PathVariable String id) {
        clients.revokeAll(id);
        return ApiResponse.success();
    }
}
