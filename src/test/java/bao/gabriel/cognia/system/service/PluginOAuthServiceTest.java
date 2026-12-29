package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.security.SecurityCryptoService;
import bao.gabriel.cognia.system.entity.OAuthProvider;
import bao.gabriel.cognia.system.mapper.OAuthProviderMapper;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PluginOAuthServiceTest {
    @Test
    void consoleCanReferenceLoginButNotExposeOrCopyItsSecret() {
        var db = mock(JdbcTemplate.class);
        var mapper = mock(OAuthProviderMapper.class);
        var crypto = mock(SecurityCryptoService.class);
        var service = new PluginOAuthService(db,mapper,crypto);
        var login = new OAuthProvider();
        login.setEnabled(true);
        login.setClientId("login-id");
        login.setClientSecret("encrypted-login");
        when(mapper.selectOne(any())).thenReturn(login);
        var shared = new PluginOAuthService.Update(true,true,null,null,false,null,
                "https://app.example/oauth/callback?provider=GITHUB","read:user");
        var view = service.update("github",shared,7L);
        assertTrue(view.ready());
        assertTrue(view.reuseLogin());
        assertNull(view.clientId());
        assertFalse(view.secretConfigured());
        assertFalse(view.toString().contains("encrypted-login"));
        verifyNoInteractions(crypto);
        assertThrows(BusinessException.class, () -> service.update("drive",shared,7L));
        assertThrows(BusinessException.class, () -> service.update("onedrive",shared,7L));
        login.setEnabled(false);
        assertThrows(BusinessException.class, () -> service.update("github",shared,7L));
        when(crypto.encrypt("secret")).thenReturn("encrypted");
        var own = service.update("github", new PluginOAuthService.Update(true,false,"app","secret",false,null,null,null),7L);
        verify(crypto).encrypt("secret");
        assertTrue(own.secretConfigured());
        assertFalse(own.toString().contains("encrypted"));
        assertThrows(BusinessException.class, () -> service.required("custom"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void sharedCallbackIsBoundToAccountProviderAndPortAndConsumedOnce() {
        var redis = mock(StringRedisTemplate.class);
        ValueOperations<String,String> ops = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(ops);
        var callbacks = new PluginCallbackService(redis);
        String state = "mcp-" + UUID.randomUUID();
        String key = "oauth:plugin:" + state;
        when(ops.setIfAbsent(eq(key),eq("44100:drive:7"),any(java.time.Duration.class))).thenReturn(true);
        callbacks.register(state,44100,"drive",7L);
        when(ops.get(key)).thenReturn("44100:drive:7");
        assertEquals(44100,callbacks.port(state));
        when(ops.getAndDelete(key)).thenReturn("44100:drive:7","44100:drive:7",null);
        assertThrows(BusinessException.class,()->callbacks.consume(state,44100,"github",7L));
        callbacks.consume(state,44100,"drive",7L);
        assertThrows(BusinessException.class,()->callbacks.consume(state,44100,"drive",7L));
        assertThrows(BusinessException.class,()->callbacks.port("login"));
    }
}
