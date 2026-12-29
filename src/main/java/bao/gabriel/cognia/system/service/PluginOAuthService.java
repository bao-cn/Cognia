package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.security.SecurityCryptoService;
import bao.gabriel.cognia.system.entity.OAuthProvider;
import bao.gabriel.cognia.system.mapper.OAuthProviderMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class PluginOAuthService {
    private final JdbcTemplate jdbc;
    private final OAuthProviderMapper logins;
    private final SecurityCryptoService crypto;
    private static final List<String> PROVIDERS = List.of("github", "drive", "onedrive");

    public record Update(boolean enabled, boolean reuseLogin, @Size(max=512) String clientId,
                         @Size(max=4096) String clientSecret, boolean clearSecret, @Size(max=36) String tenant,
                         @Size(max=2048) String redirectUri, @Size(max=2048) String scope) {}
    public record View(String provider, boolean enabled, boolean reuseLogin, String clientId, boolean secretConfigured,
                       String tenant, String redirectUri, String scope, String defaultScope, boolean ready) {}
    public record Application(String clientId, String encryptedSecret, String tenant, String redirectUri, String scope) {}
    private record Config(boolean enabled, boolean reuseLogin, String clientId, String encryptedSecret,
                          String tenant, String redirectUri, String scope) {}

    private static String defaultScope(String id) {
        return switch (id) {
            case "github" -> "read:user public_repo";
            case "drive" -> "https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file";
            case "onedrive" -> "offline_access ea9ffc3e-8a23-4a7d-836d-234d7c7565c1/McpServers.OneDrive.All";
            default -> throw BusinessException.notFound("不支持的 OAuth 服务");
        };
    }

    private Config read(String id) {
        if (!PROVIDERS.contains(id)) throw BusinessException.notFound("不支持的 OAuth 服务");
        return jdbc.query("SELECT * FROM sys_plugin_oauth WHERE provider = ?", (rs, n) ->
                new Config(rs.getBoolean("enabled"), rs.getBoolean("reuse_login"), rs.getString("client_id"),
                        rs.getString("client_secret"), rs.getString("tenant_id"), rs.getString("redirect_uri"),
                        rs.getString("scope")), id).stream().findFirst()
                .orElse(new Config(false, false, null, null, null, null, null));
    }

    private String clean(String value) {
        return StringUtils.hasText(value) ? value.strip() : null;
    }

    private Application resolve(String id, Config row) {
        String clientId = row.clientId(), secret = row.encryptedSecret(), redirect = null;
        if (row.reuseLogin()) {
            String code = switch (id) {
                case "github" -> "GITHUB";
                case "drive" -> "GOOGLE";
                default -> throw BusinessException.badRequest("该平台不支持复用登录应用");
            };
            var login = logins.selectOne(new LambdaQueryWrapper<OAuthProvider>().eq(OAuthProvider::getCode, code));
            if (login == null || !login.enabled()) throw BusinessException.badRequest("请先启用对应的第三方登录");
            clientId = login.getClientId();
            secret = login.getClientSecret();
            redirect = StringUtils.hasText(login.getRedirectUri()) ? login.getRedirectUri() : row.redirectUri();
            checkRedirect(redirect, code);
        }
        if (!StringUtils.hasText(clientId) || (!id.equals("onedrive") && !StringUtils.hasText(secret)))
            throw BusinessException.badRequest("请先配置 OAuth 应用 ID 和密钥");
        if (id.equals("onedrive") && (row.tenant() == null ||
                !row.tenant().matches("(?i)[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}")))
            throw BusinessException.badRequest("请填写有效的 Microsoft Entra 租户 ID");
        return new Application(clientId, secret, row.tenant(), redirect,
                row.scope() == null ? defaultScope(id) : row.scope());
    }

    static void checkRedirect(String value, String code) {
        try {
            URI uri = URI.create(value == null ? "" : value);
            String host = uri.getHost();
            if (host != null && uri.getRawUserInfo() == null && uri.getRawFragment() == null
                    && ("https".equalsIgnoreCase(uri.getScheme()) || ("http".equalsIgnoreCase(uri.getScheme())
                        && List.of("localhost","127.0.0.1","[::1]").contains(host.toLowerCase(Locale.ROOT))))
                    && "/oauth/callback".equals(uri.getRawPath())
                    && (uri.getRawQuery() == null || ("provider=" + code).equalsIgnoreCase(uri.getRawQuery()))) return;
        } catch (IllegalArgumentException ignored) { }
        throw BusinessException.badRequest("请使用本站 HTTPS 或本机登录回调地址 /oauth/callback?provider=" + code);
    }

    public Application required(String id) {
        var row = read(id);
        if (row.enabled()) {
            try { return resolve(id, row); }
            catch (BusinessException ignored) { /* Keep details in the admin console. */ }
        }
        throw BusinessException.badRequest("此插件的 OAuth 应用未启用或配置不完整，请联系站点管理员");
    }

    private View view(String id, Config row) {
        boolean ready = false;
        try { resolve(id, row); ready = true; } catch (BusinessException ignored) { }
        return new View(id, row.enabled(), row.reuseLogin(), row.clientId(), StringUtils.hasText(row.encryptedSecret()),
                row.tenant(), row.redirectUri(), row.scope(), defaultScope(id), ready);
    }

    public List<View> list() {
        return PROVIDERS.stream().map(id -> view(id, read(id))).toList();
    }

    @Transactional
    public View update(String id, Update input, Long user) {
        Config old = read(id);
        boolean microsoft = id.equals("onedrive");
        if (microsoft && input.reuseLogin()) throw BusinessException.badRequest("OneDrive 需要独立的 Microsoft 应用");
        String clientId = clean(input.clientId());
        String secret = input.clearSecret() || microsoft ? null : old.encryptedSecret();
        if (!microsoft && StringUtils.hasText(input.clientSecret())) secret = crypto.encrypt(input.clientSecret().strip());
        else if (!java.util.Objects.equals(clientId, old.clientId())) secret = null;
        // Only store separately entered credentials. Shared applications always resolve live.
        var row = new Config(input.enabled(), input.reuseLogin(), clientId, secret, microsoft ? clean(input.tenant()) : null,
                microsoft ? null : clean(input.redirectUri()), clean(input.scope()));
        if (row.enabled()) resolve(id, row);
        jdbc.update("""
                INSERT INTO sys_plugin_oauth(provider,enabled,reuse_login,client_id,client_secret,tenant_id,redirect_uri,scope,updated_by)
                VALUES (?,?,?,?,?,?,?,?,?)
                ON CONFLICT (provider) DO UPDATE SET enabled=excluded.enabled,reuse_login=excluded.reuse_login,
                    client_id=excluded.client_id,client_secret=excluded.client_secret,tenant_id=excluded.tenant_id,
                    redirect_uri=excluded.redirect_uri,scope=excluded.scope,updated_by=excluded.updated_by,update_time=now()
                """, id, row.enabled(), row.reuseLogin(), row.clientId(), row.encryptedSecret(), row.tenant(),
                row.redirectUri(), row.scope(), user);
        return view(id, row);
    }
}
