package bao.gabriel.cognia.security;

import bao.gabriel.cognia.common.api.ResultCode;
import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.config.properties.JwtProperties;
import bao.gabriel.cognia.system.dto.auth.LoginDevice;
import com.alibaba.fastjson2.JSON;
import com.alibaba.fastjson2.JSONObject;
import org.springframework.core.io.ClassPathResource;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.HexFormat;
import java.util.List;
import java.util.Comparator;
import java.util.UUID;

/**
 * Issues and validates JWT based sessions.
 *
 * <p>Redis keys:
 * <ul>
 *   <li>{@code auth:session:{accessJti}} &rarr; access session JSON (TTL = access token TTL)</li>
 *   <li>{@code auth:refresh:{refreshJti}} &rarr; user id and stable web session id</li>
 *   <li>{@code auth:desktop:{userId}} &rarr; hashes of revocable device credentials</li>
 *   <li>{@code auth:user:tokens:{userId}} &rarr; stable web session ids</li>
 * </ul>
 * Keeping a server-side allow-list makes logout and permission changes take
 * effect immediately, which plain JWT cannot do.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TokenService {

    private static final String SESSION_PREFIX = "auth:session:";
    private static final String REFRESH_PREFIX = "auth:refresh:";
    private static final String USER_TOKENS_PREFIX = "auth:user:tokens:";

    // Separate from the expiring JWT index so a later web login cannot shorten a device grant.
    private static final String DEVICES = "auth:desktop:";
    private static final String INFO = "auth:device:";
    private static final RedisScript<Long> WEB_SESSION = RedisScript.of(
            new ClassPathResource("auth/web-session.lua"), Long.class);
    private static final RedisScript<Long> ACTIVITY = RedisScript.of(
            new ClassPathResource("auth/device-activity.lua"), Long.class);
    private static final RedisScript<List> MANAGE = RedisScript.of(
            new ClassPathResource("auth/devices.lua"), List.class);
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final RedisScript<Long> ENROLL = RedisScript.of("""
            if redis.call('GET', KEYS[1]) ~= ARGV[1] or redis.call('GET', KEYS[2]) ~= ARGV[2] then
              return 0
            end
            if redis.call('EXISTS', KEYS[5]) == 0 then return 0 end
            redis.call('RENAME', KEYS[5], KEYS[6])
            redis.call('PERSIST', KEYS[6])
            redis.call('HDEL', KEYS[6], 'access', 'refresh')
            redis.call('SADD', KEYS[3], ARGV[3])
            redis.call('SET', KEYS[1], ARGV[4], 'KEEPTTL')
            redis.call('DEL', KEYS[2])
            redis.call('SREM', KEYS[4], ARGV[5])
            return 1
            """, Long.class);

    private final JwtUtil jwtUtil;
    private final StringRedisTemplate redis;
    private final JwtProperties properties;

    public TokenPair issue(LoginUser user, boolean rememberMe, String ip, String userAgent) {
        return issueWeb(user, rememberMe, ip, userAgent, null);
    }

    public record RefreshSession(Long userId, String jti, String webId, String expected) {}

    public TokenPair rotate(LoginUser user, RefreshSession previous, String ip, String userAgent) {
        if (!user.getUserId().equals(previous.userId())) throw new BusinessException(ResultCode.TOKEN_INVALID);
        return issueWeb(user, false, ip, userAgent, previous);
    }

    private TokenPair issueWeb(LoginUser user, boolean rememberMe, String ip, String userAgent, RefreshSession previous) {
        Duration accessTtl = properties.getAccessExpiration();
        Duration refreshTtl = rememberMe ? properties.getRememberMeExpiration() : properties.getRefreshExpiration();

        String accessJti = UUID.randomUUID().toString();
        String refreshJti = UUID.randomUUID().toString();

        String accessToken = jwtUtil.createToken(user.getUserId(), user.getUsername(),
                JwtUtil.TOKEN_TYPE_ACCESS, accessJti, accessTtl);
        String refreshToken = jwtUtil.createToken(user.getUserId(), user.getUsername(),
                JwtUtil.TOKEN_TYPE_REFRESH, refreshJti, refreshTtl);

        AccessSession session = snapshot(user, accessJti, ip, userAgent);
        session.setRefreshJti(refreshJti);
        String id = previous == null ? refreshJti : previous.webId();
        session.setWebId(id);
        Long uid = user.getUserId();
        Long issued = redis.execute(WEB_SESSION, List.of(USER_TOKENS_PREFIX + uid, info(uid, id),
                        SESSION_PREFIX + accessJti, REFRESH_PREFIX + refreshJti,
                        REFRESH_PREFIX + (previous == null ? refreshJti : previous.jti())),
                uid.toString(), id, accessJti, refreshJti, JSON.toJSONString(session),
                Long.toString(accessTtl.toMillis()), Long.toString(refreshTtl.toMillis()),
                Long.toString(session.getLoginTime()), value(ip), value(userAgent),
                previous == null ? "" : previous.expected());
        if (!Long.valueOf(1).equals(issued)) throw new BusinessException(ResultCode.TOKEN_INVALID);

        return new TokenPair(accessToken, refreshToken, "Bearer",
                accessTtl.toSeconds(), refreshTtl.toSeconds());
    }

    private AccessSession snapshot(LoginUser user, String accessJti, String ip, String userAgent) {
        return AccessSession.builder()
                .userId(user.getUserId())
                .username(user.getUsername())
                .nickname(user.getNickname())
                .email(user.getEmail())
                .avatar(user.getAvatar())
                .jti(accessJti)
                .roles(user.getRoles())
                .permissions(user.getPermissions())
                .loginTime(System.currentTimeMillis())
                .ip(ip)
                .userAgent(userAgent)
                .build();
    }

    /** Exchange only a matching, live pair. Never store the device secret in Redis. */
    public String enrollDesktop(LoginUser user, String refreshToken) {
        String sessionKey = SESSION_PREFIX + user.getJti();
        String json = redis.opsForValue().get(sessionKey);
        AccessSession session = json == null ? null : JSON.parseObject(json, AccessSession.class);
        String refreshJti = parse(refreshToken, JwtUtil.TOKEN_TYPE_REFRESH).getId();
        if (session == null || refreshJti == null || !refreshJti.equals(session.getRefreshJti())
                || !user.getUserId().equals(session.getUserId())) {
            throw new BusinessException(ResultCode.TOKEN_INVALID);
        }
        byte[] secret = new byte[32];
        RANDOM.nextBytes(secret);
        String token = user.getUserId() + "." + HexFormat.of().formatHex(secret);
        session.setDeviceId(deviceId(token));
        String webId = session.getWebId() == null ? refreshJti : session.getWebId();
        String owner = session.getWebId() == null ? user.getUserId().toString() : user.getUserId() + ":" + webId;
        session.setRefreshJti(null);
        session.setWebId(null);
        Long enrolled = redis.execute(ENROLL, List.of(sessionKey, REFRESH_PREFIX + refreshJti,
                        DEVICES + user.getUserId(), USER_TOKENS_PREFIX + user.getUserId(),
                        info(user.getUserId(), webId), info(user.getUserId(), session.getDeviceId())),
                json, owner, session.getDeviceId(), JSON.toJSONString(session), webId);
        if (!Long.valueOf(1).equals(enrolled)) throw new BusinessException(ResultCode.TOKEN_INVALID);
        return token;
    }

    private static String deviceId(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    public Long desktopOwner(String token) {
        if (!token.matches("[1-9][0-9]{0,18}[.][0-9a-f]{64}")) throw new BusinessException(ResultCode.TOKEN_INVALID);
        try {
            Long userId = Long.valueOf(token.substring(0, token.indexOf('.')));
            requireDevice(userId, deviceId(token));
            return userId;
        } catch (NumberFormatException e) {
            throw new BusinessException(ResultCode.TOKEN_INVALID);
        }
    }

    private void requireDevice(Long userId, String id) {
        if (!Boolean.TRUE.equals(redis.opsForSet().isMember(DEVICES + userId, id))) {
            throw new BusinessException(ResultCode.TOKEN_INVALID);
        }
    }

    public void forgetDesktop(String token) {
        manage(desktopOwner(token), "one", "", deviceId(token));
    }

    public TokenPair desktopAccess(LoginUser user, String token, String ip, String userAgent) {
        Duration ttl = properties.getAccessExpiration();
        String jti = UUID.randomUUID().toString();
        AccessSession session = snapshot(user, jti, ip, userAgent);
        session.setDeviceId(deviceId(token));
        recordActivity(session, ip, userAgent);
        String access = jwtUtil.createToken(user.getUserId(), user.getUsername(), JwtUtil.TOKEN_TYPE_ACCESS, jti, ttl);
        redis.opsForValue().set(SESSION_PREFIX + jti, JSON.toJSONString(session), ttl);
        return new TokenPair(access, "", "Bearer", ttl.toSeconds(), 0);
    }

    /**
     * Validates an access token and rebuilds the principal from the Redis
     * session snapshot.
     */
    public LoginUser authenticate(String token) {
        return authenticate(token, null, null);
    }

    public LoginUser authenticate(String token, String ip, String agent) {
        Claims claims = parse(token, JwtUtil.TOKEN_TYPE_ACCESS);
        String jti = claims.getId();
        if (jti == null || jti.isBlank()) {
            throw new BusinessException(ResultCode.TOKEN_INVALID);
        }

        String json = redis.opsForValue().get(SESSION_PREFIX + jti);
        if (json == null) {
            throw new BusinessException(ResultCode.TOKEN_EXPIRED, "登录状态已失效，请重新登录");
        }

        AccessSession session;
        try {
            session = JSON.parseObject(json, AccessSession.class);
        } catch (Exception ex) {
            log.warn("Corrupted access session for jti {}", jti, ex);
            throw new BusinessException(ResultCode.TOKEN_INVALID);
        }
        if (session == null || session.getUserId() == null) {
            throw new BusinessException(ResultCode.TOKEN_INVALID);
        }

        String sessionId = recordActivity(session, ip, agent);
        return LoginUser.builder()
                .sessionId(sessionId)
                .userId(session.getUserId())
                .username(session.getUsername())
                .nickname(session.getNickname())
                .email(session.getEmail())
                .avatar(session.getAvatar())
                .jti(session.getJti() == null ? jti : session.getJti())
                .roles(session.getRoles())
                .permissions(session.getPermissions())
                .build();
    }

    private static String info(Long uid, String id) {
        return INFO + uid + ":" + id;
    }

    private static String value(String field) {
        return field == null ? "" : field;
    }

    private String recordActivity(AccessSession session, String ip, String agent) {
        Long uid = session.getUserId();
        boolean desktop = session.getDeviceId() != null;
        String id = desktop ? session.getDeviceId() :
                (session.getWebId() != null ? session.getWebId() : session.getRefreshJti());
        if (id == null) throw new BusinessException(ResultCode.TOKEN_INVALID);
        String grant = desktop ? DEVICES + uid : REFRESH_PREFIX + session.getRefreshJti();
        Long valid = redis.execute(ACTIVITY, List.of(info(uid, id), grant), uid.toString(), id,
                desktop ? "desktop" : "web", Long.toString(System.currentTimeMillis()), value(ip), value(agent),
                !desktop && session.getWebId() == null ? Long.toString(session.getLoginTime()) : "",
                session.getJti(), value(session.getRefreshJti()));
        if (!Long.valueOf(1).equals(valid)) throw new BusinessException(ResultCode.TOKEN_INVALID);
        return id;
    }

    /** The rotation script consumes this exact grant atomically with issuing its replacement. */
    public RefreshSession refreshSession(String token) {
        Claims claims = parse(token, JwtUtil.TOKEN_TYPE_REFRESH);
        String jti = claims.getId();
        Long uid = jwtUtil.userId(claims);
        if (jti == null || jti.isBlank() || uid == null) throw new BusinessException(ResultCode.TOKEN_INVALID);
        String owner = redis.opsForValue().get(REFRESH_PREFIX + jti);
        if (uid.toString().equals(owner)) return new RefreshSession(uid, jti, jti, owner);
        String prefix = uid + ":";
        if (owner == null || !owner.startsWith(prefix)) throw new BusinessException(ResultCode.TOKEN_INVALID);
        return new RefreshSession(uid, jti, owner.substring(prefix.length()), owner);
    }

    @SuppressWarnings("unchecked")
    private List<String> manage(Long uid, String mode, String current, String target) {
        return redis.execute(MANAGE, List.of(USER_TOKENS_PREFIX + uid, DEVICES + uid, info(uid, "")),
                mode, current, target);
    }

    public List<LoginDevice> devices(LoginUser user) {
        return manage(user.getUserId(), "list", user.getSessionId(), "").stream()
                .map(JSON::parseObject)
                .map(row -> device(row, user.getSessionId()))
                .sorted(Comparator.comparing(LoginDevice::current).reversed()
                        .thenComparing(LoginDevice::lastActiveTime, Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();
    }

    private static LoginDevice device(JSONObject row, String current) {
        String id = row.getString("id");
        String agent = row.getString("agent");
        String os = agent.contains("Android") ? "Android" :
                agent.contains("iPhone") ? "iPhone" : agent.contains("iPad") ? "iPad" :
                agent.contains("Windows") ? "Windows" : agent.contains("Macintosh") ? "macOS" :
                agent.contains("CrOS") ? "ChromeOS" : agent.contains("Linux") ? "Linux" : "";
        String app = "desktop".equals(row.getString("kind")) || agent.contains("Electron/") ? "Cognia 客户端" :
                agent.contains("Edg") ? "Edge" : agent.contains("Firefox/") || agent.contains("FxiOS/") ? "Firefox" :
                agent.contains("OPR/") ? "Opera" : agent.contains("Chrome/") || agent.contains("CriOS/") ? "Chrome" :
                agent.contains("Safari/") ? "Safari" : "网页端";
        long login = row.getLongValue("login");
        long active = row.getLongValue("active");
        return new LoginDevice(deviceId(id), os.isEmpty() ? app : app + " · " + os,
                agent.contains("Mobile") || agent.contains("Android") || agent.contains("iPad"),
                row.getString("ip"), login == 0 ? null : login, active == 0 ? null : active, id.equals(current));
    }

    public void revokeDevice(LoginUser user, String handle) {
        String target = manage(user.getUserId(), "list", user.getSessionId(), "").stream()
                .map(JSON::parseObject).map(row -> row.getString("id"))
                .filter(id -> deviceId(id).equals(handle)).findFirst()
                .orElseThrow(() -> new BusinessException(ResultCode.NOT_FOUND, "设备已退出登录"));
        if (target.equals(user.getSessionId())) throw new BusinessException(ResultCode.BAD_REQUEST, "请在当前设备上退出登录");
        manage(user.getUserId(), "one", user.getSessionId(), target);
    }

    public void revokeOthers(LoginUser user) {
        if (user.getSessionId() == null) throw new BusinessException(ResultCode.TOKEN_INVALID);
        manage(user.getUserId(), "others", user.getSessionId(), "");
    }

    public void logout(LoginUser user) {
        if (user != null && user.getUserId() != null && user.getSessionId() != null)
            manage(user.getUserId(), "one", "", user.getSessionId());
    }

    public void revokeAll(Long userId) {
        if (userId != null) manage(userId, "all", "", "");
    }

    private Claims parse(String token, String expectedType) {
        Claims claims;
        try {
            claims = jwtUtil.parse(token);
        } catch (ExpiredJwtException ex) {
            throw new BusinessException(ResultCode.TOKEN_EXPIRED);
        } catch (JwtException | IllegalArgumentException ex) {
            throw new BusinessException(ResultCode.TOKEN_INVALID);
        }

        if (!expectedType.equals(jwtUtil.tokenType(claims))) {
            throw new BusinessException(ResultCode.TOKEN_INVALID);
        }
        return claims;
    }
}
