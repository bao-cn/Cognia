package bao.gabriel.cognia.mcp;

import bao.gabriel.cognia.common.api.PageQuery;
import bao.gabriel.cognia.common.api.PageResult;
import bao.gabriel.cognia.common.exception.BusinessException;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonUnwrapped;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;

import static bao.gabriel.cognia.mcp.McpOAuth.*;

/** Registry shared by administrator-created clients and public MCP dynamic registrations. */
@Service
@RequiredArgsConstructor
public class McpClients {
    private final JdbcTemplate jdbc;

    public enum ClientType { PUBLIC, CONFIDENTIAL }

    public record Draft(String clientName, List<String> redirectUris, List<String> scopes, Boolean enabled,
                        Integer revision, ClientType clientType) {}
    public record App(String clientId, String clientName, List<String> redirectUris, List<String> scopes,
                      boolean enabled, int revision, Long expiresAt, long grantCount, ClientType clientType) {}

    // Only the two write endpoints that mint credentials may return this type.
    public record Issued(@JsonUnwrapped App client, @JsonInclude(JsonInclude.Include.NON_NULL) String clientSecret) {
        @Override public String toString() { return "Issued[clientId=" + client.clientId() + "]"; }
    }
    public record Reset(int revision, boolean revokeGrants) {}
    public record Authorization(UUID id, String username, String redirectUri, List<String> scopes,
                                long issuedAt, long expiresAt) {}

    private static final String LIVE = "(c.expires_at IS NULL OR c.expires_at>now())";
    private static final String FIELDS = """
            SELECT c.client_id,c.client_name,c.redirect_uris,c.scopes,c.enabled,c.revision,c.expires_at,
                   c.client_secret_hash IS NOT NULL AS confidential,
            """;
    private static final String SELECT = FIELDS + """
            (SELECT count(*) FROM sys_mcp_grant g
                         WHERE g.client_id=c.client_id AND g.expires_at>now()) AS grant_count
            FROM sys_mcp_client c WHERE
            """ + LIVE;
    private static final String SEARCH = " AND (strpos(lower(c.client_name),lower(?))>0 OR strpos(c.client_id,?)>0)";
    private static final String GRANTS = """
            FROM sys_mcp_grant g JOIN sys_user u ON u.id=g.user_id
            WHERE g.client_id=? AND g.expires_at>now() AND strpos(lower(u.username),lower(?))>0
            """;

    private static App app(ResultSet rs, int index) throws SQLException {
        var expiry = rs.getTimestamp("expires_at");
        return new App(rs.getString("client_id"), rs.getString("client_name"),
                List.of((String[]) rs.getArray("redirect_uris").getArray()),
                List.of((String[]) rs.getArray("scopes").getArray()), rs.getBoolean("enabled"),
                rs.getInt("revision"), expiry == null ? null : expiry.getTime(), rs.getLong("grant_count"),
                rs.getBoolean("confidential") ? ClientType.CONFIDENTIAL : ClientType.PUBLIC);
    }

    static boolean validCallbacks(List<String> urls) {
        return urls != null && !urls.isEmpty() && urls.size() <= 8 && new HashSet<>(urls).size() == urls.size()
                && urls.stream().allMatch(url -> safeUrl(url, false));
    }

    static boolean validName(String name) {
        return name != null && !name.isBlank() && name.matches("[^\\p{Cc}\\p{Cf}]{1,100}");
    }

    private void validate(Draft draft) {
        if (!validName(draft.clientName())) throw BusinessException.badRequest("请输入 1 至 100 个字符的应用名称");
        if (!validCallbacks(draft.redirectUris()))
            throw BusinessException.badRequest("请填写 1 至 8 个不同的 HTTPS 或本机 HTTP 回调地址，不能包含用户信息或片段");
        var scopes = draft.scopes();
        if (scopes == null || scopes.isEmpty() || scopes.size() > SCOPES.size()
                || scopes.stream().anyMatch(s -> s == null || !SCOPES.contains(s))
                || new HashSet<>(scopes).size() != scopes.size())
            throw BusinessException.badRequest("请选择有效且不重复的授权范围");
        if (draft.enabled() == null) throw BusinessException.badRequest("请选择启用状态");
    }

    PageResult<App> list(PageQuery page, String keyword) {
        long total = jdbc.queryForObject("SELECT count(*) FROM sys_mcp_client c WHERE " + LIVE + SEARCH,
                Long.class, keyword, keyword);
        var rows = jdbc.query(SELECT + SEARCH + " ORDER BY c.created_at DESC,c.client_id LIMIT ? OFFSET ?",
                McpClients::app, keyword, keyword, page.getSize(), (page.getPage() - 1) * page.getSize());
        return PageResult.of(rows, total, page.getPage(), page.getSize());
    }

    App get(String id) {
        return jdbc.query(SELECT + " AND c.client_id=?", McpClients::app, id).stream().findFirst()
                .orElseThrow(() -> BusinessException.notFound("客户端不存在或已过期，请刷新列表"));
    }

    App active(String clientId) {
        return jdbc.query(FIELDS + "0 AS grant_count FROM sys_mcp_client c WHERE " + LIVE
                + " AND c.enabled AND c.client_id=?", McpClients::app, clientId).stream().findFirst().orElse(null);
    }

    @Transactional
    public Issued create(Draft draft, boolean dynamic) {
        validate(draft);
        if (dynamic && draft.clientType() == ClientType.CONFIDENTIAL)
            throw BusinessException.badRequest("动态注册仅支持公开客户端");
        String secret = draft.clientType() == ClientType.CONFIDENTIAL ? newSecret() : null;
        String id = random();
        jdbc.update("DELETE FROM sys_mcp_client WHERE expires_at<=now()");
        jdbc.update("""
                INSERT INTO sys_mcp_client(client_id,client_name,redirect_uris,scopes,enabled,expires_at,client_secret_hash)
                VALUES (?,?,?,?,?,CASE WHEN ? THEN now()+interval '1 hour' END,?)
                """, id, draft.clientName().strip(), draft.redirectUris().toArray(String[]::new),
                draft.scopes().toArray(String[]::new), draft.enabled(), dynamic, secret == null ? null : hash(secret));
        return new Issued(get(id), secret);
    }

    private static String newSecret() {
        return "cog_mcp_cs_" + random();
    }

    @Transactional
    public Issued resetSecret(String id, Reset reset) {
        String secret = newSecret();
        int changed = jdbc.update("""
                UPDATE sys_mcp_client SET client_secret_hash=?,revision=revision+1
                WHERE client_id=? AND revision=? AND client_secret_hash IS NOT NULL
                """, hash(secret), id, reset.revision());
        if (changed != 1) {
            if (get(id).clientType() == ClientType.PUBLIC)
                throw BusinessException.badRequest("公开客户端没有密钥");
            throw BusinessException.conflict("客户端配置已变更，请刷新后重试");
        }
        if (reset.revokeGrants()) jdbc.update("DELETE FROM sys_mcp_grant WHERE client_id=?", id);
        return new Issued(get(id), secret);
    }

    // The grant transaction holds this lock through exchange, refresh or revocation.
    // A reset therefore cannot interleave with successful client authentication.
    void authenticate(String id, String secret) {
        if (id == null || id.isBlank()) throw new Failure("invalid_client");
        var valid = jdbc.query("SELECT client_secret_hash FROM sys_mcp_client c WHERE " + LIVE
                + " AND c.enabled AND c.client_id=? FOR UPDATE", (rs, n) -> {
            String expected = rs.getString(1);
            if (expected == null) return secret == null;
            return secret != null && MessageDigest.isEqual(expected.getBytes(StandardCharsets.US_ASCII),
                    hash(secret).getBytes(StandardCharsets.US_ASCII));
        }, id);
        if (valid.isEmpty() || !valid.getFirst()) throw new Failure("invalid_client");
    }

    // Serialize issuance with edits/deletion. A stale code cannot recreate a revoked grant.
    void checkForIssue(Request request) {
        int changed = jdbc.update("""
                UPDATE sys_mcp_client c
                SET expires_at=CASE WHEN expires_at IS NOT NULL THEN now()+interval '90 days' END
                WHERE c.client_id=? AND c.enabled AND c.revision=? AND ?=ANY(c.redirect_uris)
                AND ?::text[] <@ c.scopes AND
                """ + LIVE, request.clientId(), request.revision(), request.redirectUri(),
                request.scopes().toArray(String[]::new));
        if (changed != 1) throw new Failure("invalid_grant");
    }

    @Transactional
    public App update(String id, Draft draft) {
        validate(draft);
        if (draft.clientType() != null && draft.clientType() != get(id).clientType())
            throw BusinessException.badRequest("客户端类型在创建后不可更改");
        int changed = jdbc.update("""
                UPDATE sys_mcp_client c SET client_name=?,redirect_uris=?,scopes=?,enabled=?,revision=revision+1
                WHERE client_id=? AND revision=? AND
                """ + LIVE, draft.clientName().strip(), draft.redirectUris().toArray(String[]::new),
                draft.scopes().toArray(String[]::new), draft.enabled(), id, draft.revision());
        if (changed == 0) throw BusinessException.conflict("客户端已变更或过期，请刷新后重试");
        // Preserve compatible grants. Expanding the allowlist never expands a user's consent.
        jdbc.update("""
                DELETE FROM sys_mcp_grant g USING sys_mcp_client c
                WHERE c.client_id=? AND g.client_id=c.client_id
                  AND (NOT c.enabled OR NOT (g.redirect_uri=ANY(c.redirect_uris))
                       OR NOT (string_to_array(g.scope,' ') <@ c.scopes))
                """, id);
        return get(id);
    }

    void delete(String id, int revision) {
        if (jdbc.update("DELETE FROM sys_mcp_client WHERE client_id=? AND revision=?", id, revision) != 1)
            throw BusinessException.conflict("客户端已变更或不存在，请刷新后重试");
    }

    PageResult<Authorization> grants(String id, PageQuery page, String keyword) {
        get(id);
        long total = jdbc.queryForObject("SELECT count(*) " + GRANTS, Long.class, id, keyword);
        var rows = jdbc.query("""
                SELECT g.id,u.username,g.redirect_uri,g.scope,
                       coalesce(g.issued_at,g.expires_at-interval '30 days'),g.expires_at
                """ + GRANTS + " ORDER BY g.expires_at DESC,g.id LIMIT ? OFFSET ?",
                (rs,n) -> new Authorization(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                        List.of(rs.getString(4).split(" ")), rs.getTimestamp(5).getTime(), rs.getTimestamp(6).getTime()),
                id, keyword, page.getSize(), (page.getPage() - 1) * page.getSize());
        return PageResult.of(rows, total, page.getPage(), page.getSize());
    }

    void revoke(String id, UUID grant) {
        if (jdbc.update("DELETE FROM sys_mcp_grant WHERE client_id=? AND id=?", id, grant) != 1)
            throw BusinessException.notFound("授权已失效或不存在，请刷新后重试");
    }

    @Transactional
    public void revokeAll(String id) {
        if (jdbc.update("UPDATE sys_mcp_client SET revision=revision+1 WHERE client_id=?", id) != 1)
            throw BusinessException.notFound("客户端不存在，请刷新列表");
        jdbc.update("DELETE FROM sys_mcp_grant WHERE client_id=?", id);
    }
}
