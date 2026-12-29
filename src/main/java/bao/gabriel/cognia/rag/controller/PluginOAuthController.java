package bao.gabriel.cognia.rag.controller;

import bao.gabriel.cognia.common.api.ApiResponse;
import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.service.ToolSettingService;
import com.alibaba.fastjson2.JSON;
import bao.gabriel.cognia.security.SecurityCryptoService;
import bao.gabriel.cognia.security.SecurityUtils;
import bao.gabriel.cognia.system.service.PluginOAuthService;
import bao.gabriel.cognia.system.service.PluginCallbackService;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;

/** Token exchange for pre-registered desktop clients. No provider secrets in desktop builds.
 * The chat/tools audit policy omits request bodies, including authorization grants. */
@RestController
@RequestMapping("/api/v1/chat/tools/oauth/{provider}")
@PreAuthorize("hasAuthority('chat:use')")
public class PluginOAuthController {
    private final ToolSettingService tools;
    private final PluginOAuthService settings;
    private final SecurityCryptoService crypto;
    private final PluginCallbackService callbacks;
    private final RestClient http;

    public PluginOAuthController(ToolSettingService tools, PluginOAuthService settings,
                                 SecurityCryptoService crypto, PluginCallbackService callbacks) {
        this.tools = tools;
        this.settings = settings;
        this.crypto = crypto;
        this.callbacks = callbacks;
        var factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(8)).followRedirects(HttpClient.Redirect.NEVER).build());
        factory.setReadTimeout(Duration.ofSeconds(15));
        this.http = RestClient.builder().requestFactory(factory).build();
    }

    public record Registration(String clientId, String scope, String tenant, String redirectUri) {}
    public record Start(String state, int port) {}
    public record Grant(String code, String verifier, Integer port, String refreshToken, String state) {}
    public record Tokens(String accessToken, String refreshToken, Long expiresIn) {}

    private PluginOAuthService.Application registration(String provider) {
        if (!tools.getSetting().allowedNativeTools().containsAll(List.of("mcp_list", "mcp_call")))
            throw BusinessException.forbidden("管理员已停用 MCP 插件");
        return settings.required(provider);
    }

    @PostMapping("/start")
    public ResponseEntity<ApiResponse<Registration>> start(@PathVariable String provider, @RequestBody Start start) {
        var client = registration(provider);
        if (client.redirectUri() != null)
            callbacks.register(start.state(), start.port(), provider, SecurityUtils.getUserId());
        var data = new Registration(client.clientId(), client.scope(), client.tenant(), client.redirectUri());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.success(data));
    }

    @PostMapping
    public ResponseEntity<ApiResponse<Tokens>> exchange(@PathVariable String provider, @RequestBody Grant grant) {
        var client = registration(provider);
        String target = switch (provider) {
            case "github" -> "https://github.com/login/oauth/access_token";
            case "drive" -> "https://oauth2.googleapis.com/token";
            default -> "https://login.microsoftonline.com/" + client.tenant() + "/oauth2/v2.0/token";
        };
        var form = new LinkedMultiValueMap<String, String>();
        form.add("client_id", client.clientId());
        if (!provider.equals("onedrive")) form.add("client_secret", crypto.decrypt(client.encryptedSecret()));
        if (grant.refreshToken() != null) {
            if (grant.code() != null || grant.refreshToken().isBlank() || grant.refreshToken().length() > 16384)
                throw BusinessException.badRequest("刷新凭据无效");
            form.add("grant_type", "refresh_token");
            form.add("refresh_token", grant.refreshToken());
        } else {
            if (grant.port() == null || grant.port() < 1024 || grant.port() > 65535
                    || !StringUtils.hasText(grant.code()) || grant.code().length() > 8192
                    || grant.verifier() == null || !grant.verifier().matches("[A-Za-z0-9._~-]{43,128}"))
                throw BusinessException.badRequest("授权回调无效");
            form.add("grant_type", "authorization_code");
            form.add("code", grant.code());
            form.add("code_verifier", grant.verifier());
            if (client.redirectUri() != null) {
                callbacks.consume(grant.state(), grant.port(), provider, SecurityUtils.getUserId());
                form.add("redirect_uri", client.redirectUri());
            } else {
                form.add("redirect_uri", "http://127.0.0.1:" + grant.port() + "/");
            }
        }
        try {
            var body = http.post().uri(target).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .accept(MediaType.APPLICATION_JSON).body(form).retrieve().body(String.class);
            var data = JSON.parseObject(body);
            String access = data.getString("access_token");
            if (StringUtils.hasText(access)) {
                var tokens = new Tokens(access, data.getString("refresh_token"), data.getLong("expires_in"));
                return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.success(tokens));
            }
        } catch (RuntimeException ignored) {
            // Provider responses may contain secrets. Never expose or log the underlying exception.
        }
        throw BusinessException.badRequest("平台未授予访问权限，请重新连接或联系管理员检查 OAuth 配置");
    }
}
