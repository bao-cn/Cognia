package bao.gabriel.cognia.mcp;

import bao.gabriel.cognia.security.LoginUser;
import bao.gabriel.cognia.system.service.UserService;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static bao.gabriel.cognia.mcp.McpOAuth.*;

@Service
@RequiredArgsConstructor
public class McpGrants {
    private final JdbcTemplate jdbc;
    private final UserService users;
    private final McpOAuth oauth;
    private final McpClients clients;
    private static final int LIFETIME = 3600;

    record Identity(LoginUser user, Set<String> scopes, String clientId) {}
    record Grant(UUID id, String clientName, String redirectUri, String scope, long expiresAt) {}
    record Tokens(String access_token, String refresh_token, String token_type, long expires_in, String scope) {}
    private record Row(UUID id, long userId, String clientId, String scope) {}

    private LoginUser activeUser(long userId) {
        var user = users.getById(userId);
        return user == null || !user.isEnabled() ? null : users.buildLoginUser(user);
    }

    Identity authenticate(String token) {
        if (token == null || !token.matches("cog_mcp_at_[A-Za-z0-9_-]{43}")) return null;
        var row = find(token, false);
        if (row == null) return null;
        LoginUser user = activeUser(row.userId());
        return user == null ? null : new Identity(user, Set.of(row.scope().split(" ")), row.clientId());
    }

    private Row find(String token, boolean refresh) {
        String condition = refresh ? "g.refresh_hash=? FOR UPDATE OF g" : "g.access_hash=? AND g.access_until>now()";
        return jdbc.query("""
                SELECT g.id,g.user_id,g.client_id,g.scope FROM sys_mcp_grant g
                JOIN sys_mcp_client c ON c.client_id=g.client_id
                WHERE c.enabled AND (c.expires_at IS NULL OR c.expires_at>now())
                    AND g.resource=? AND g.expires_at>now() AND
                """ + condition, (rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getLong(2),
                        rs.getString(3), rs.getString(4)), oauth.resource, hash(token))
                .stream().findFirst().orElse(null);
    }

    @Transactional
    public Tokens issue(Map<String, String> params) {
        clients.authenticate(params.get("client_id"), params.get("client_secret"));
        var code = oauth.redeem(params);
        if (activeUser(code.userId()) == null) throw new Failure("invalid_grant");
        var request = code.request();
        clients.checkForIssue(request);
        Tokens pair = pair(code.scope(), LIFETIME);
        jdbc.update("DELETE FROM sys_mcp_grant WHERE expires_at<=now()");
        jdbc.update("""
                INSERT INTO sys_mcp_grant(id,user_id,client_id,client_name,redirect_uri,resource,scope,
                    access_hash,access_until,refresh_hash,expires_at)
                VALUES (?,?,?,?,?,?,?,?,now()+interval '1 hour',?,now()+interval '30 days')
                """, UUID.randomUUID(), code.userId(), request.clientId(), request.clientName(),
                request.redirectUri(), oauth.resource, code.scope(), hash(pair.access_token()), hash(pair.refresh_token()));
        return pair;
    }

    private Tokens pair(String scope, long lifetime) {
        return new Tokens("cog_mcp_at_" + random(), "cog_mcp_rt_" + random(), "Bearer", lifetime, scope);
    }

    // A reused refresh token invalidates the whole family, including a concurrent winner.
    @Transactional(noRollbackFor = Failure.class)
    public Tokens refresh(Map<String, String> params) {
        oauth.checkResource(params);
        String token = params.getOrDefault("refresh_token", "");
        String client = params.get("client_id");
        clients.authenticate(client, params.get("client_secret"));
        Row row = find(token, true);
        if (row == null) {
            jdbc.update("""
                    DELETE FROM sys_mcp_grant WHERE client_id=? AND resource=? AND id IN
                    (SELECT grant_id FROM sys_mcp_used_refresh WHERE token_hash=?)
                    """, client, oauth.resource, hash(token));
            throw new Failure("invalid_grant");
        }
        if (!row.clientId().equals(client) || activeUser(row.userId()) == null) throw new Failure("invalid_grant");
        if (!row.scope().equals(params.getOrDefault("scope", row.scope()))) throw new Failure("invalid_scope");
        jdbc.update("INSERT INTO sys_mcp_used_refresh(token_hash,grant_id) VALUES (?,?)", hash(token), row.id());
        var pair = pair(row.scope(), LIFETIME);
        long seconds = jdbc.queryForObject("""
                UPDATE sys_mcp_grant SET access_hash=?, refresh_hash=?, access_until=least(expires_at,now()+interval '1 hour')
                WHERE id=? RETURNING floor(extract(epoch FROM access_until-now()))::bigint
                """, Long.class, hash(pair.access_token()), hash(pair.refresh_token()), row.id());
        return new Tokens(pair.access_token(), pair.refresh_token(), pair.token_type(), seconds, row.scope());
    }

    @Transactional
    public void revoke(Map<String, String> params) {
        String client = params.get("client_id");
        clients.authenticate(client, params.get("client_secret"));
        String token = params.get("token");
        if (token == null || token.isBlank()) throw new Failure("invalid_request");
        jdbc.update("DELETE FROM sys_mcp_grant WHERE client_id=? AND resource=? AND (access_hash=? OR refresh_hash=?)",
                client, oauth.resource, hash(token), hash(token));
    }

    List<Grant> list(long userId) {
        return jdbc.query("""
                SELECT g.id,c.client_name,g.redirect_uri,g.scope,g.expires_at FROM sys_mcp_grant g
                JOIN sys_mcp_client c ON c.client_id=g.client_id
                WHERE g.user_id=? AND g.expires_at>now() ORDER BY g.expires_at DESC
                """, (rs,n) -> new Grant(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3),
                rs.getString(4), rs.getTimestamp(5).getTime()), userId);
    }

    void remove(long userId, UUID id) {
        jdbc.update("DELETE FROM sys_mcp_grant WHERE user_id=? AND id=?", userId, id);
    }
}
