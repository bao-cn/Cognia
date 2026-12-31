package bao.gabriel.cognia.mcp;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.security.LoginUser;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.MultiValueMap;
import tools.jackson.databind.json.JsonMapper;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.*;

/** Explicit per-request consent and authorization code + PKCE only. */
@Service
public class McpOAuth {
    static final String READ = "channels:read";
    static final String MANAGE = "channels:write";
    static final String SUBSCRIBE = "subscriptions:write";
    static final String UPLOAD = "documents:upload";
    static final List<String> SCOPES = List.of(READ, MANAGE, SUBSCRIBE, UPLOAD);
    static final String API = "/api/v1/oauth2";
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String PREFIX = "cognia:mcp:";
    private final StringRedisTemplate redis;
    private final McpClients clients;
    final String issuer;
    final String resource;
    final String ui;

    McpOAuth(StringRedisTemplate redis, McpClients clients, @Value("${app.public-base-url}") String base,
             @Value("${app.mcp.ui-origin:}") String uiOrigin) {
        this.redis = redis;
        this.clients = clients;
        issuer = base.trim().replaceFirst("/+$", "");
        resource = issuer + "/mcp";
        ui = !uiOrigin.isBlank() ? uiOrigin.trim().replaceFirst("/+$", "")
                : issuer.equals("http://localhost:8080") ? "http://localhost:5173" : issuer;
    }

    record Client(String client_name, List<String> redirect_uris, String token_endpoint_auth_method,
                  List<String> grant_types, List<String> response_types, String scope) {}
    record Request(String clientId, String clientName, String redirectUri, String challenge, String state,
                   String resource, List<String> scopes, int revision, boolean dynamic) {}
    record Code(Request request, long userId, String scope) {}
    record Decision(String username, boolean allow, List<String> scopes) {}
    record Consent(String clientId, String clientName, boolean dynamic, String redirectUri,
                   List<String> scopes, String username) {}
    public record Connection(String resource, String authorizationEndpoint, String tokenEndpoint, List<String> scopes) {}

    Connection connection() {
        checkServer();
        return new Connection(resource, issuer + API + "/authorize", issuer + API + "/token", SCOPES);
    }

    static class Failure extends RuntimeException {
        Failure(String error) { super(error); }
    }

    static String random() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return encode(bytes);
    }

    private static String encode(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String hash(String value) {
        try {
            return encode(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static boolean safeUrl(String value, boolean origin) {
        if (value == null || value.length() > 2048 || !value.matches("[!-~]+")) return false;
        try {
            URI uri = URI.create(value);
            String host = uri.getHost();
            if (host == null || uri.getRawUserInfo() != null || uri.getRawFragment() != null
                    || uri.getPort() == 0 || uri.getPort() > 65535) return false;
            if (origin && (!uri.getRawPath().isEmpty() || uri.getRawQuery() != null)) return false;
            return "https".equals(uri.getScheme()) || ("http".equals(uri.getScheme())
                    && Set.of("localhost", "127.0.0.1", "[::1]").contains(host));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    void checkServer() {
        if (!safeUrl(issuer, true) || !safeUrl(ui, true)) throw new Failure("server_error");
    }

    void limit(String operation, String address, int maximum) {
        String key = PREFIX + operation + ":" + address;
        Long count = redis.opsForValue().increment(key);
        if (Long.valueOf(1).equals(count)) redis.expire(key, Duration.ofMinutes(1));
        if (count == null || count > maximum) throw new Failure("temporarily_unavailable");
    }

    McpClients.App register(Client client) {
        checkServer();
        if (!McpClients.validCallbacks(client.redirect_uris())) throw new Failure("invalid_redirect_uri");
        if (!McpClients.validName(client.client_name())
                || (client.token_endpoint_auth_method() != null && !"none".equals(client.token_endpoint_auth_method()))
                || (client.response_types() != null && !List.of("code").equals(client.response_types()))
                || (client.grant_types() != null && (!client.grant_types().contains("authorization_code")
                    || client.grant_types().size() > 2
                    || client.grant_types().stream().anyMatch(g -> !"authorization_code".equals(g) && !"refresh_token".equals(g)))))
            throw new Failure("invalid_client_metadata");
        var scopes = client.scope() == null ? SCOPES : parseScopes(client.scope());
        return clients.create(new McpClients.Draft(client.client_name(), client.redirect_uris(), scopes, true, null,
                McpClients.ClientType.PUBLIC), true).client();
    }

    private List<String> parseScopes(String value) {
        var scopes = Arrays.stream(value.trim().split(" +")).distinct().toList();
        if (!SCOPES.containsAll(scopes)) throw new Failure("invalid_scope");
        return scopes;
    }

    private void store(String kind, String id, Object value, Duration ttl) {
        redis.opsForValue().set(PREFIX + kind + ":" + hash(id), JSON.writeValueAsString(value), ttl);
    }

    private <T> T load(String kind, String id, Class<T> type, boolean consume) {
        String key = PREFIX + kind + ":" + hash(id);
        String value = consume ? redis.opsForValue().getAndDelete(key) : redis.opsForValue().get(key);
        return value == null ? null : JSON.readValue(value, type);
    }

    static Map<String, String> single(MultiValueMap<String, String> params) {
        if (params.values().stream().anyMatch(values -> values.size() != 1
                || values.getFirst() == null || values.getFirst().length() > 2048)) throw new Failure("invalid_request");
        return params.toSingleValueMap();
    }

    void checkResource(Map<String, String> params) {
        if (!resource.equals(params.get("resource"))) throw new Failure("invalid_target");
    }

    URI authorize(Map<String, String> params) {
        checkServer();
        if (params.containsKey("client_secret")) throw new Failure("invalid_request");
        var client = clients.active(params.get("client_id"));
        String redirect = params.get("redirect_uri");
        if (client == null || redirect == null || !client.redirectUris().contains(redirect))
            throw new Failure("invalid_request");
        checkResource(params);
        if (!"code".equals(params.get("response_type"))) throw new Failure("unsupported_response_type");
        String challenge = params.getOrDefault("code_challenge", "");
        if (!"S256".equals(params.get("code_challenge_method")) || !challenge.matches("[A-Za-z0-9_-]{43}"))
            throw new Failure("invalid_request");
        // MCP clients may request all scopes advertised by the resource. Limit the
        // consent ticket itself, so neither the UI nor a forged decision can exceed registration.
        var scopes = parseScopes(params.getOrDefault("scope", READ)).stream()
                .filter(client.scopes()::contains).toList();
        if (scopes.isEmpty()) throw new Failure("invalid_scope");
        String id = random();
        store("request", id, new Request(client.clientId(), client.clientName(), redirect,
                challenge, params.get("state"), resource, scopes, client.revision(),
                client.expiresAt() != null), Duration.ofMinutes(10));
        return URI.create(ui + "/oauth/consent?request=" + id);
    }

    private Request pending(String id, boolean consume) {
        var request = load("request", id, Request.class, consume);
        if (request == null || !resource.equals(request.resource()))
            throw BusinessException.badRequest("授权请求已失效，请返回客户端重新连接");
        var client = clients.active(request.clientId());
        if (client == null || request.revision() != client.revision())
            throw BusinessException.badRequest("客户端配置已变更，请返回客户端重新连接");
        return request;
    }

    Consent consent(String id, String username) {
        var r = pending(id, false);
        return new Consent(r.clientId(), r.clientName(), r.dynamic(), r.redirectUri(), r.scopes(), username);
    }

    String decide(String id, Decision decision, LoginUser user) {
        if (!user.getUsername().equals(decision.username()))
            throw BusinessException.badRequest("登录账户已变更，请重新授权");
        var r = pending(id, true);
        String result = "error=access_denied";
        if (decision.allow()) {
            List<String> selected = decision.scopes();
            if (selected == null || selected.isEmpty() || selected.size() > SCOPES.size()
                    || selected.stream().anyMatch(scope -> scope == null || !r.scopes().contains(scope)))
                throw BusinessException.badRequest("无效的授权范围");
            String code = random();
            store("code", code, new Code(r, user.getUserId(), String.join(" ", selected.stream().distinct().toList())),
                    Duration.ofMinutes(1));
            result = "code=" + code;
        }
        String state = r.state() == null ? "" : "&state=" + URLEncoder.encode(r.state(), StandardCharsets.UTF_8);
        return r.redirectUri() + (r.redirectUri().contains("?") ? "&" : "?") + result + state;
    }

    Code redeem(Map<String, String> params) {
        checkResource(params);
        String id = params.getOrDefault("code", "");
        var code = load("code", id, Code.class, false);
        String verifier = params.getOrDefault("code_verifier", "");
        if (code == null || !verifier.matches("[a-zA-Z0-9._~-]{43,128}")
                || !code.request().clientId().equals(params.get("client_id"))
                || !code.request().resource().equals(resource)
                || !code.request().redirectUri().equals(params.get("redirect_uri"))
                || !code.request().challenge().equals(hash(verifier))) throw new Failure("invalid_grant");
        if (!code.equals(load("code", id, Code.class, true))) throw new Failure("invalid_grant");
        return code;
    }
}
