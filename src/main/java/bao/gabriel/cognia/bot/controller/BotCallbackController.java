package bao.gabriel.cognia.bot.controller;

import bao.gabriel.cognia.bot.entity.Bot;
import bao.gabriel.cognia.bot.mapper.BotMapper;
import bao.gabriel.cognia.bot.platform.BotAdapterRegistry;
import bao.gabriel.cognia.bot.platform.BotPlatform;
import bao.gabriel.cognia.bot.platform.BotPlatformAdapter;
import bao.gabriel.cognia.bot.platform.BotWebhookException;
import bao.gabriel.cognia.bot.platform.BotWebhookResult;
import bao.gabriel.cognia.bot.service.BotCredentialService;
import bao.gabriel.cognia.bot.service.BotDispatchService;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.HashMap;
import java.util.Map;

/**
 * Public platform callbacks. This controller is intentionally outside the
 * management API: it only authenticates the platform signature/token, never a
 * Cognia session.
 */
@Slf4j
@RestController
@RequestMapping("/api/v1/bots/callback")
@RequiredArgsConstructor
public class BotCallbackController {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private final BotMapper botMapper;
    private final BotCredentialService credentialService;
    private final BotAdapterRegistry adapterRegistry;
    private final BotDispatchService dispatchService;

    @PostMapping("/{platform}/{callbackToken}")
    public ResponseEntity<String> receive(
            @PathVariable String platform,
            @PathVariable String callbackToken,
            @RequestHeader Map<String, String> headers,
            @RequestParam Map<String, String> query,
            @RequestBody(required = false) String rawBody) {
        BotPlatform botPlatform;
        try {
            botPlatform = BotPlatform.from(platform);
        } catch (RuntimeException ex) {
            return json(HttpStatus.NOT_FOUND, Map.of("error", "platform not found"));
        }
        Bot bot = botMapper.selectOne(new LambdaQueryWrapper<Bot>()
                .eq(Bot::getPlatform, botPlatform.name())
                .eq(Bot::getCallbackToken, callbackToken)
                .last("LIMIT 1"));
        if (bot == null || !bot.enabled()) {
            return json(HttpStatus.NOT_FOUND, Map.of("error", "bot not found"));
        }

        BotPlatformAdapter adapter = adapterRegistry.get(botPlatform.name());
        JsonNode credentials = credentialService.decrypt(bot);
        try {
            Map<String, String> callbackHeaders = new HashMap<>(headers);
            callbackHeaders.putAll(query);
            BotWebhookResult result = adapter.receive(bot, credentials, rawBody == null ? "" : rawBody, callbackHeaders);
            if (result.message() != null) {
                dispatchService.dispatch(bot, result.message());
            }
            Object body = result.responseBody() == null ? Map.of("code", 0) : result.responseBody();
            return json(HttpStatus.OK, body);
        } catch (BotWebhookException ex) {
            log.warn("Bot {} callback rejected: {}", bot.getId(), ex.getMessage());
            return json(HttpStatus.UNAUTHORIZED, Map.of("error", ex.getMessage()));
        } catch (IllegalArgumentException ex) {
            log.warn("Bot {} callback malformed: {}", bot.getId(), ex.getMessage());
            return json(HttpStatus.BAD_REQUEST, Map.of("error", "invalid callback payload"));
        }
    }

    private ResponseEntity<String> json(HttpStatus status, Object body) {
        try {
            return ResponseEntity.status(status)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(MAPPER.writeValueAsString(body));
        } catch (Exception ex) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body("{\"error\":\"serialization failed\"}");
        }
    }
}
