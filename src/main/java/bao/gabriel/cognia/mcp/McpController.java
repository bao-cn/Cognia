package bao.gabriel.cognia.mcp;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.common.util.WebUtils;
import bao.gabriel.cognia.mcp.McpGrants.Identity;
import bao.gabriel.cognia.system.entity.AuditLog;
import bao.gabriel.cognia.system.service.AuditService;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.util.List;
import java.util.Map;

@RestController
@RequiredArgsConstructor
@Slf4j
class McpController {
    private static final List<String> VERSIONS = List.of("2025-11-25", "2025-06-18", "2025-03-26");
    private static final int BODY_LIMIT = McpUpload.MAX_BASE64 + 16384;
    private static final JsonMapper JSON = JsonMapper.builder()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS, DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY)
            .build();
    private final McpOAuth oauth;
    private final McpGrants grants;
    private final McpTools tools;
    private final AuditService audit;

    // Stateless Streamable HTTP. No session ID, server-initiated requests or SSE stream.
    @RequestMapping(value = "/mcp", method = {RequestMethod.POST, RequestMethod.GET})
    public ResponseEntity<?> handle(HttpServletRequest request) throws IOException {
        String origin = request.getHeader("Origin");
        if (origin != null && !origin.equals(oauth.issuer) && !origin.equals(oauth.ui))
            return ResponseEntity.status(403).build();
        String token = WebUtils.bearerToken(request);
        Identity identity = grants.authenticate(token);
        if (identity == null) return challenge(401, token == null ? null : "invalid_token", null);
        if (!"POST".equals(request.getMethod())) return ResponseEntity.status(405).header("Allow", "POST").build();
        String type = request.getContentType();
        if (type == null || !"application/json".equalsIgnoreCase(type.split(";", 2)[0].trim()))
            return ResponseEntity.status(415).build();
        String version = request.getHeader("MCP-Protocol-Version");
        if (version != null && !VERSIONS.contains(version)) return ResponseEntity.badRequest().build();
        if (request.getContentLengthLong() > BODY_LIMIT) return ResponseEntity.status(413).build();
        byte[] bytes = request.getInputStream().readNBytes(BODY_LIMIT + 1);
        if (bytes.length > BODY_LIMIT) return ResponseEntity.status(413).build();
        JsonNode rpc;
        try {
            rpc = JSON.readTree(bytes);
        } catch (JacksonException e) {
            return error(null, -32700, "Parse error");
        }
        if (rpc == null || !rpc.isObject() || !"2.0".equals(rpc.path("jsonrpc").asString("")))
            return error(null, -32600, "Invalid Request");
        JsonNode id = rpc.get("id");
        if (id != null && !id.isString() && !id.isIntegralNumber()) return error(null, -32600, "Invalid Request");
        if (!rpc.path("method").isString()) return error(id, -32600, "Invalid Request");
        String method = rpc.get("method").asString();
        if (id == null) return ResponseEntity.accepted().build();
        var params = rpc.has("params") ? rpc.get("params") : JSON.createObjectNode();
        if (!params.isObject()) return error(id, -32602, "Invalid params");
        return switch (method) {
            case "initialize" -> {
                String requested = params.path("protocolVersion").asString("");
                yield result(id, Map.of("protocolVersion", VERSIONS.contains(requested) ? requested : VERSIONS.getFirst(),
                        "capabilities", Map.of("tools", Map.of("listChanged", false)),
                        "serverInfo", Map.of("name", "cognia", "version", "1.0.0")));
            }
            case "ping" -> result(id, Map.of());
            case "tools/list" -> result(id, Map.of("tools", tools.list(identity)));
            case "tools/call" -> call(request, identity, id, params);
            default -> error(id, -32601, "Method not found");
        };
    }

    private ResponseEntity<?> call(HttpServletRequest request, Identity identity, JsonNode id, JsonNode params) {
        var tool = tools.find(params.path("name").asString(""));
        if (tool == null) return error(id, -32602, "Unknown tool");
        if (!identity.scopes().contains(tool.scope())) return challenge(403, "insufficient_scope", tool.scope());
        if (!tool.allowed(identity)) return toolResult(id, "账户没有执行该工具的权限", true);
        boolean success = false;
        try {
            var args = params.has("arguments") ? params.get("arguments") : JSON.createObjectNode();
            Object value = tool.execute(identity, args);
            String content = value instanceof String text ? text : JSON.writeValueAsString(value);
            success = true;
            return toolResult(id, content, false);
        } catch (BusinessException e) {
            return toolResult(id, e.getResultCode().getHttpStatus().is5xxServerError() ? "工具执行失败" : e.getMessage(), true);
        } catch (RuntimeException e) {
            log.warn("MCP {} failed ({})", tool.name(), e.getClass().getSimpleName());
            return toolResult(id, "工具执行失败", true);
        } finally {
            if (!McpOAuth.READ.equals(tool.scope())) record(request, identity, tool.name(), success);
        }
    }

    private void record(HttpServletRequest request, Identity identity, String name, boolean success) {
        AuditLog entry = new AuditLog();
        entry.setUserId(identity.user().getUserId());
        entry.setUsername(identity.user().getUsername());
        entry.setModule("MCP");
        entry.setAction(name);
        entry.setDescription("MCP · " + name);
        entry.setResourceType("OAuthClient");
        entry.setResourceId(identity.clientId());
        entry.setPath("/mcp");
        entry.setMethod("POST");
        entry.setStatus(success ? "SUCCESS" : "FAILED");
        entry.setIp(WebUtils.getClientIp(request));
        entry.setUserAgent(WebUtils.getUserAgent(request));
        audit.record(entry);
    }

    private ResponseEntity<?> challenge(int status, String error, String scope) {
        String header = "Bearer resource_metadata=\"" + oauth.issuer + "/.well-known/oauth-protected-resource/mcp\"";
        if (error != null) header += ", error=\"" + error + "\"";
        if (scope != null) header += ", scope=\"" + scope + "\"";
        return ResponseEntity.status(status).header("WWW-Authenticate", header).build();
    }

    private ResponseEntity<?> toolResult(JsonNode id, String text, boolean failed) {
        return result(id, Map.of("content", List.of(Map.of("type", "text", "text", text)), "isError", failed));
    }

    private ResponseEntity<?> result(JsonNode id, Object value) {
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("jsonrpc", "2.0", "id", id, "result", value));
    }

    private ResponseEntity<?> error(JsonNode id, int code, String message) {
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(Map.of(
                "jsonrpc", "2.0", "id", id == null ? JSON.nullNode() : id,
                "error", Map.of("code", code, "message", message)));
    }
}
