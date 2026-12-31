package bao.gabriel.cognia.mcp;

import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.security.SecurityUtils;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static bao.gabriel.cognia.mcp.McpOAuth.*;

@RestController
@RequiredArgsConstructor
public class McpOAuthController {
    private static final int MAX_METADATA_BYTES = 32 * 1024;
    private static final JsonMapper METADATA = JsonMapper.builder()
            .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .build();
    private static final List<String> CLIENT_AUTH = List.of("client_secret_basic", "client_secret_post", "none");
    private final McpOAuth oauth;
    private final McpGrants grants;

    @GetMapping({"/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"})
    public Map<String, Object> resource() {
        oauth.checkServer();
        return Map.of("resource", oauth.resource, "authorization_servers", List.of(oauth.issuer),
                "bearer_methods_supported", List.of("header"), "scopes_supported", SCOPES);
    }

    @GetMapping("/.well-known/oauth-authorization-server")
    public Map<String, Object> metadata() {
        var connection = oauth.connection();
        String base = oauth.issuer + API;
        return Map.ofEntries(
                Map.entry("issuer", oauth.issuer),
                Map.entry("authorization_endpoint", connection.authorizationEndpoint()),
                Map.entry("token_endpoint", connection.tokenEndpoint()),
                Map.entry("registration_endpoint", base + "/register"),
                Map.entry("revocation_endpoint", base + "/revoke"),
                Map.entry("response_types_supported", List.of("code")),
                Map.entry("grant_types_supported", List.of("authorization_code", "refresh_token")),
                Map.entry("token_endpoint_auth_methods_supported", CLIENT_AUTH),
                Map.entry("revocation_endpoint_auth_methods_supported", CLIENT_AUTH),
                Map.entry("code_challenge_methods_supported", List.of("S256")),
                Map.entry("scopes_supported", connection.scopes()));
    }

    @PostMapping(value = API + "/register", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<?> register(HttpServletRequest request) throws IOException {
        oauth.limit("register", request.getRemoteAddr(), 30);
        byte[] bytes = request.getInputStream().readNBytes(MAX_METADATA_BYTES + 1);
        if (bytes.length > MAX_METADATA_BYTES) throw new Failure("invalid_client_metadata");
        var client = METADATA.readValue(bytes, Client.class);
        if (client == null) throw new Failure("invalid_client_metadata");
        var registered = oauth.register(client);
        return ResponseEntity.status(201).body(Map.of("client_id", registered.clientId(),
                "scope", String.join(" ", registered.scopes()),
                "client_name", registered.clientName(), "redirect_uris", client.redirect_uris(),
                "token_endpoint_auth_method", "none", "response_types", List.of("code"),
                "grant_types", List.of("authorization_code", "refresh_token")));
    }

    @GetMapping(API + "/authorize")
    public ResponseEntity<Void> authorize(@RequestParam MultiValueMap<String, String> params, HttpServletRequest request) {
        oauth.limit("authorize", request.getRemoteAddr(), 120);
        return ResponseEntity.status(302).location(oauth.authorize(single(params))).build();
    }

    @PostMapping(value = API + "/token", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    public ResponseEntity<?> token(@RequestParam MultiValueMap<String, String> body, HttpServletRequest request) {
        var params = clientForm(body, request);
        var tokens = switch (params.getOrDefault("grant_type", "")) {
            case "authorization_code" -> grants.issue(params);
            case "refresh_token" -> grants.refresh(params);
            default -> throw new Failure("unsupported_grant_type");
        };
        return ResponseEntity.ok().header("Cache-Control", "no-store").header("Pragma", "no-cache").body(tokens);
    }

    @PostMapping(value = API + "/revoke", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    public ResponseEntity<Void> revoke(@RequestParam MultiValueMap<String, String> body, HttpServletRequest request) {
        grants.revoke(clientForm(body, request));
        return ResponseEntity.ok().build();
    }

    private Map<String, String> clientForm(MultiValueMap<String, String> body, HttpServletRequest request) {
        // Keep credentials out of URLs and reject duplicate parameters and mixed authentication.
        if (request.getQueryString() != null) throw new Failure("invalid_request");
        var params = new HashMap<>(single(body));
        var headers = request.getHeaders("Authorization");
        if (!headers.hasMoreElements() && !params.containsKey("client_secret")) return params;
        oauth.limit("client-auth", request.getRemoteAddr(), 300);
        if (!headers.hasMoreElements()) return params;
        String header = headers.nextElement();
        if (headers.hasMoreElements() || params.containsKey("client_secret")) throw new Failure("invalid_request");
        if (!header.regionMatches(true, 0, "Basic ", 0, 6)) throw new Failure("invalid_client");
        try {
            String pair = new String(Base64.getDecoder().decode(header.substring(6).trim()), StandardCharsets.UTF_8);
            int colon = pair.indexOf(':');
            if (colon < 1 || colon == pair.length()-1) throw new Failure("invalid_client");
            String id = URLDecoder.decode(pair.substring(0, colon), StandardCharsets.UTF_8);
            if (!id.equals(params.getOrDefault("client_id", id))) throw new Failure("invalid_request");
            params.put("client_id", id);
            params.put("client_secret", URLDecoder.decode(pair.substring(colon + 1), StandardCharsets.UTF_8));
            return params;
        } catch (IllegalArgumentException malformed) {
            throw new Failure("invalid_client");
        }
    }

    @ExceptionHandler({Failure.class, JacksonException.class, HttpMessageNotReadableException.class})
    public ResponseEntity<?> oauthError(Exception error, HttpServletRequest request) {
        String code = error instanceof Failure ? error.getMessage() : "invalid_request";
        if ("invalid_client".equals(code) && request.getHeader("Authorization") != null)
            return ResponseEntity.status(401).header("WWW-Authenticate", "Basic realm=\"Cognia OAuth\"")
                    .body(Map.of("error", code));
        int status = switch (code) {
            case "temporarily_unavailable" -> 429;
            case "server_error" -> 500;
            default -> 400;
        };
        return ResponseEntity.status(status).body(Map.of("error", code));
    }

    // These endpoints require an ordinary logged-in web session. MCP credentials cannot call them.
    @GetMapping("/api/v1/auth/mcp/consent/{id}")
    public ApiResponse<Consent> consent(@PathVariable String id) {
        return ApiResponse.success(oauth.consent(id, SecurityUtils.getLoginUser().getUsername()));
    }

    @PostMapping("/api/v1/auth/mcp/consent/{id}")
    public ApiResponse<String> decide(@PathVariable String id, @RequestBody Decision decision) {
        return ApiResponse.success(oauth.decide(id, decision, SecurityUtils.getLoginUser()));
    }

    @GetMapping("/api/v1/auth/mcp/grants")
    public ApiResponse<?> grants() {
        return ApiResponse.success(Map.of("endpoint", oauth.resource, "grants", grants.list(SecurityUtils.getUserId())));
    }

    @DeleteMapping("/api/v1/auth/mcp/grants/{id}")
    public ApiResponse<Void> remove(@PathVariable UUID id) {
        grants.remove(SecurityUtils.getUserId(), id);
        return ApiResponse.success();
    }
}
