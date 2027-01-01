package bao.gabriel.cognia.config;

import bao.gabriel.cognia.security.JwtAuthenticationFilter;
import bao.gabriel.cognia.security.RestAccessDeniedHandler;
import bao.gabriel.cognia.security.RestAuthenticationEntryPoint;
import lombok.RequiredArgsConstructor;
import jakarta.servlet.DispatcherType;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfigurationSource;

/**
 * Stateless JWT security. Public endpoints are limited to registration/login
 * and refresh; everything else requires a valid Redis-backed access token.
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
@RequiredArgsConstructor
public class SecurityConfig {

    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final RestAuthenticationEntryPoint authenticationEntryPoint;
    private final RestAccessDeniedHandler accessDeniedHandler;
    private final CorsConfigurationSource corsConfigurationSource;

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
                .csrf(AbstractHttpConfigurer::disable)
                .cors(cors -> cors.configurationSource(corsConfigurationSource))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .formLogin(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .exceptionHandling(handling -> handling
                        .authenticationEntryPoint(authenticationEntryPoint)
                        .accessDeniedHandler(accessDeniedHandler))
                .authorizeHttpRequests(auth -> auth
                        .dispatcherTypeMatchers(DispatcherType.ASYNC, DispatcherType.ERROR).permitAll()
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        // The MCP resource validates its own audience-bound credentials.
                        .requestMatchers(HttpMethod.GET, "/mcp", "/.well-known/oauth-protected-resource",
                                "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server",
                                "/api/v1/oauth2/authorize").permitAll()
                        .requestMatchers(HttpMethod.POST, "/mcp", "/api/v1/oauth2/register",
                                "/api/v1/oauth2/token", "/api/v1/oauth2/revoke").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/mobile/events").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/mobile/event", "/api/v1/mobile/call", "/api/v1/mobile/poll",
                                "/api/v1/mobile/reply", "/api/v1/mobile/close").permitAll()
                        .requestMatchers(HttpMethod.POST,
                                "/api/v1/auth/register",
                                "/api/v1/auth/register/code",
                                "/api/v1/auth/register/verify-code",
                                "/api/v1/auth/login",
                                "/api/v1/auth/login/options", "/api/v1/auth/login/code", "/api/v1/auth/login/email-code",
                                "/api/v1/auth/login/2fa",
                                "/api/v1/auth/password/forgot/code",
                                "/api/v1/auth/password/reset",
                                "/api/v1/auth/desktop/restore", "/api/v1/auth/desktop/logout",
                                "/api/v1/auth/refresh").permitAll()
                        .requestMatchers(HttpMethod.GET,
                                "/api/v1/settings/public",
                                "/api/v1/settings/logo",
                                "/api/v1/settings/downloads/public",
                                "/api/v1/legal/documents",
                                "/api/v1/profiles/owner/**",
                                "/api/v1/storage/avatar/**",
                                "/api/v1/auth/oauth/providers",
                                "/api/v1/auth/oauth/*/authorize-url",
                                "/api/v1/auth/oauth/*/callback",
                                "/api/v1/auth/register/check-email",
                                "/api/v1/auth/register/check-username",
                                "/api/v1/auth/register/suggestions").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/auth/oauth/link", "/api/v1/auth/oauth/register", "/api/v1/auth/oauth/plugin-return").permitAll()
                        .requestMatchers("/api/v1/public/**", "/error", "/favicon.ico").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/bots/callback/**").permitAll()
                        .anyRequest().authenticated())
                .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }
}
