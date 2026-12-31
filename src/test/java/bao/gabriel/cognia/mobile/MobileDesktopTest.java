package bao.gabriel.cognia.mobile;

import bao.gabriel.cognia.security.LoginUser;
import org.apache.catalina.startup.Tomcat;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.config.annotation.DelegatingWebMvcConfiguration;

import java.nio.file.Path;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

/** Disposable MVC relay and profile. No account, model or database required. */
@EnabledIfEnvironmentVariable(named = "COGNIA_MOBILE_E2E", matches = "1")
class MobileDesktopTest {
    @Test
    void desktopAndPhone(@TempDir Path temp) throws Exception {
        Tomcat server = new Tomcat();
        server.setBaseDir(temp.toString());
        server.setPort(0);
        server.getConnector();
        var context = server.addContext("", temp.toString());
        var mvc = new AnnotationConfigWebApplicationContext();
        mvc.register(DelegatingWebMvcConfiguration.class, MobileRelayController.class);
        var dispatcher = Tomcat.addServlet(context, "mobile", new DispatcherServlet(mvc));
        dispatcher.setAsyncSupported(true);
        dispatcher.setLoadOnStartup(1);
        context.addServletMappingDecoded("/", "mobile");
        try {
            server.start();
            var user = LoginUser.builder().userId(77L).build();
            SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user, null));
            var registration = mvc.getBean(MobileRelayController.class).open().getBody();
            assertNotNull(registration);
            var builder = new ProcessBuilder("pnpm", "exec", "electron", "tests/mobile-desktop.cjs");
            builder.directory(Path.of("cognia-ui").toFile());
            builder.environment().put("TEST_RELAY_PORT", String.valueOf(server.getConnector().getLocalPort()));
            builder.environment().put("TEST_ROOM", registration.room());
            builder.environment().put("TEST_DESKTOP", registration.desktop());
            var child = builder.redirectErrorStream(true).start();
            var output = Thread.startVirtualThread(() -> child.inputReader().lines().forEach(System.out::println));
            try {
                assertTrue(child.waitFor(70, TimeUnit.SECONDS));
                output.join(2000);
                assertEquals(0, child.exitValue());
            } finally {
                if (child.isAlive()) child.destroyForcibly();
            }
        } finally {
            SecurityContextHolder.clearContext();
            server.stop();
            server.destroy();
        }
    }
}
