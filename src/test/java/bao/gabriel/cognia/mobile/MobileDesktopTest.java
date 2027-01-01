package bao.gabriel.cognia.mobile;

import bao.gabriel.cognia.config.AuditRequestCacheFilter;
import bao.gabriel.cognia.config.CorsConfig;
import bao.gabriel.cognia.config.SecurityConfig;
import bao.gabriel.cognia.config.properties.CorsProperties;
import bao.gabriel.cognia.security.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.ai.vectorstore.pgvector.autoconfigure.PgVectorStoreAutoConfiguration;
import org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration;
import org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration;
import org.springframework.boot.test.context.TestComponent;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;

/** Isolated Boot server with the production security chain and a disposable identity. */
@EnabledIfEnvironmentVariable(named = "COGNIA_MOBILE_E2E", matches = "1")
@SpringBootTest(classes = MobileDesktopTest.Relay.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class MobileDesktopTest {
    @Configuration
    @TestComponent
    @EnableAutoConfiguration(exclude = {DataSourceAutoConfiguration.class, PgVectorStoreAutoConfiguration.class, UserDetailsServiceAutoConfiguration.class})
    @EnableConfigurationProperties(CorsProperties.class)
    @Import({SecurityConfig.class, CorsConfig.class, JwtAuthenticationFilter.class, RestAuthenticationEntryPoint.class,
            RestAccessDeniedHandler.class, AuditRequestCacheFilter.class, MobileRelayController.class})
    static class Relay {}

    @LocalServerPort int port;
    @MockitoBean TokenService tokens;

    @Test
    void desktopAndPhone() throws Exception {
        var user = LoginUser.builder().userId(77L).permissions(List.of("chat:use")).build();
        when(tokens.authenticate(eq("test-only"), any(), any())).thenReturn(user);
        var builder = new ProcessBuilder("pnpm", "exec", "electron", "tests/mobile-desktop.cjs");
        builder.directory(Path.of("cognia-ui").toFile());
        builder.environment().put("TEST_RELAY_PORT", String.valueOf(port));
        var child = builder.redirectErrorStream(true).start();
        var output = Thread.startVirtualThread(() -> child.inputReader().lines().forEach(System.out::println));
        try {
            assertTrue(child.waitFor(70, TimeUnit.SECONDS));
            output.join(2000);
            assertEquals(0, child.exitValue());
        } finally {
            if (child.isAlive()) child.destroyForcibly();
        }
    }
}
