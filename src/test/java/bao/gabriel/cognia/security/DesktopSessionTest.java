package bao.gabriel.cognia.security;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.config.properties.JwtProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;

import java.util.concurrent.ThreadLocalRandom;

import static org.junit.jupiter.api.Assertions.*;

/** Run against a disposable local Redis to exercise the atomic enrollment script. */
class DesktopSessionTest {
    @Test
    @EnabledIfEnvironmentVariable(named = "COGNIA_TEST_REDIS_PORT", matches = "[0-9]+")
    void desktopGrantHasIndependentLifetimeAndCanBeRevoked() {
        var factory = new LettuceConnectionFactory("127.0.0.1", Integer.parseInt(System.getenv("COGNIA_TEST_REDIS_PORT")));
        factory.afterPropertiesSet();
        try {
            var redis = new StringRedisTemplate(factory);
            var settings = new JwtProperties();
            settings.setSecret("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
            var tokens = new TokenService(new JwtUtil(settings), redis, settings);
            Long id = ThreadLocalRandom.current().nextLong(1, Long.MAX_VALUE);
            var user = LoginUser.builder().userId(id).username("desktop-test").build();
            var first = tokens.issue(user, false, null, "desktop");
            var second = tokens.issue(user, false, null, "desktop");
            var principal = tokens.authenticate(first.accessToken());
            assertThrows(BusinessException.class, () -> tokens.enrollDesktop(principal, second.refreshToken()));
            String grant = tokens.enrollDesktop(principal, first.refreshToken());
            assertThrows(BusinessException.class, () -> tokens.refreshSession(first.refreshToken()));
            assertThrows(BusinessException.class, () -> tokens.enrollDesktop(principal, first.refreshToken()));
            assertEquals(id, tokens.authenticate(first.accessToken()).getUserId());
            assertTrue(redis.getExpire("auth:session:" + principal.getJti()) > 0);
            String other = tokens.enrollDesktop(tokens.authenticate(second.accessToken()), second.refreshToken());
            var web = tokens.issue(user, true, null, "browser");
            assertEquals(settings.getRememberMeExpiration().toSeconds(), web.refreshExpiresIn());
            assertEquals(-1L, redis.getExpire("auth:desktop:" + id));
            assertEquals(id, tokens.desktopOwner(grant));
            var renewed = tokens.desktopAccess(user, grant, null, "desktop");
            assertEquals(id, tokens.authenticate(renewed.accessToken()).getUserId());
            assertThrows(BusinessException.class, () -> tokens.desktopOwner(grant + "1"));
            tokens.forgetDesktop(grant);
            assertThrows(BusinessException.class, () -> tokens.desktopOwner(grant));
            assertThrows(BusinessException.class, () -> tokens.authenticate(renewed.accessToken()));
            assertThrows(BusinessException.class, () -> tokens.authenticate(first.accessToken()));
            assertEquals(id, tokens.desktopOwner(other));
            var webUser = tokens.authenticate(web.accessToken(), "1.2.3.4", "Firefox/15");
            var devices = tokens.devices(webUser);
            assertEquals(2, devices.size());
            assertTrue(devices.getFirst().current());
            assertEquals("1.2.3.4", devices.getFirst().ip());
            assertThrows(BusinessException.class, () -> tokens.revokeDevice(webUser, devices.getFirst().id()));
            var previous = tokens.refreshSession(web.refreshToken());
            var rotated = tokens.rotate(user, previous, null, "Firefox/15");
            assertThrows(BusinessException.class, () -> tokens.rotate(user, previous, null, "Firefox/15"));
            var current = tokens.authenticate(rotated.accessToken());
            assertEquals(devices.getFirst().id(), tokens.devices(current).getFirst().id());
            assertEquals(devices.getFirst().loginTime(), tokens.devices(current).getFirst().loginTime());
            var extra = tokens.issue(user, false, null, "another");
            var extraUser = tokens.authenticate(extra.accessToken());
            var pending = tokens.refreshSession(extra.refreshToken());
            tokens.revokeDevice(current, tokens.devices(extraUser).getFirst().id());
            assertThrows(BusinessException.class, () -> tokens.rotate(user, pending, null, null));
            assertThrows(BusinessException.class, () -> tokens.authenticate(extra.accessToken()));
            var desktop = tokens.authenticate(tokens.desktopAccess(user, other, null, "desktop").accessToken());
            tokens.revokeOthers(desktop);
            assertEquals(1, tokens.devices(desktop).size());
            assertEquals(id, tokens.desktopOwner(other));
            assertThrows(BusinessException.class, () -> tokens.refreshSession(rotated.refreshToken()));
            assertThrows(BusinessException.class, () -> tokens.authenticate(rotated.accessToken()));
            tokens.revokeAll(id);
            assertThrows(BusinessException.class, () -> tokens.desktopOwner(other));
            assertThrows(BusinessException.class, () -> tokens.authenticate(second.accessToken()));
        } finally {
            factory.destroy();
        }
    }
}
