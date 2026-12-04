package bao.gabriel.cognia.bot.platform;

import bao.gabriel.cognia.bot.entity.Bot;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

@Component
@RequiredArgsConstructor
public class QqBotAdapter implements BotPlatformAdapter {

    private static final String TOKEN_URL = "https://bots.qq.com/app/getAppAccessToken";
    private static final String API_BASE = "https://api.sgroup.qq.com";

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final BotHttpClient http;

    @Override
    public String platform() {
        return "QQ";
    }

    @Override
    public BotWebhookResult receive(Bot bot, JsonNode credentials, String rawBody, Map<String, String> headers) {
        try {
            JsonNode root = objectMapper.readTree(rawBody);
            int op = root.path("op").asInt(-1);
            if (op == 13) {
                // QQ's URL-verification request is intentionally unsigned. Sign with
                // the Ed25519 key pair derived from the bot AppSecret.
                String secret = credentials.path("clientSecret").asText("");
                if (!StringUtils.hasText(secret)) {
                    throw new BotWebhookException("QQ 回调校验需要配置 AppSecret");
                }
                String plainToken = root.path("d").path("plain_token").asText("");
                String eventTs = root.path("d").path("event_ts").asText("");
                String signature = BotSignatures.signQq(secret, eventTs + plainToken);
                return BotWebhookResult.ack(Map.of("plain_token", plainToken, "signature", signature));
            }
            verifySignature(credentials, rawBody, headers);
            if (op != 0) {
                return BotWebhookResult.ack(Map.of("op", 12));
            }
            String eventType = root.path("t").asText("");
            if (!"GROUP_AT_MESSAGE_CREATE".equals(eventType)) {
                return BotWebhookResult.ack(Map.of("op", 12));
            }
            JsonNode data = root.path("d");
            String text = data.path("content").asText("")
                    .replaceAll("<@!?[^>]+>", "")
                    .trim();
            if (!StringUtils.hasText(text)) {
                return BotWebhookResult.ack(Map.of("op", 12));
            }
            String authorId = data.path("author").path("member_openid").asText(
                    data.path("author").path("id").asText(""));
            BotInboundMessage inbound = new BotInboundMessage(
                    platform(), data.path("id").asText(), authorId, "",
                    text, data.path("group_openid").asText(), null,
                    data.path("group_openid").asText(), true);
            return BotWebhookResult.message(inbound);
        } catch (BotWebhookException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new BotWebhookException("QQ 回调解析失败");
        }
    }

    @Override
    public void reply(Bot bot, JsonNode credentials, BotInboundMessage message, String text) {
        String appId = credentials.path("appId").asText();
        String clientSecret = credentials.path("clientSecret").asText();
        ObjectNode tokenBody = objectMapper.createObjectNode()
                .put("appId", appId).put("clientSecret", clientSecret);
        JsonNode tokenResponse = http.postJson(TOKEN_URL, Map.of(), tokenBody, Duration.ofSeconds(15));
        String token = tokenResponse.path("access_token").asText("");
        if (!StringUtils.hasText(token)) {
            throw new BotWebhookException("QQ access token 获取失败");
        }
        ObjectNode body = objectMapper.createObjectNode()
                .put("content", text)
                .put("msg_type", 0)
                .put("msg_id", message.messageId());
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "QQBot " + token);
        headers.put("X-Union-Appid", appId);
        http.postJson(API_BASE + "/v2/groups/" + message.groupOpenId() + "/messages",
                headers, body, Duration.ofSeconds(20));
    }

    private void verifySignature(JsonNode credentials, String rawBody, Map<String, String> headers) {
        String signature = header(headers, "x-signature-ed25519");
        String timestamp = header(headers, "x-signature-timestamp");
        if (!StringUtils.hasText(signature) || !StringUtils.hasText(timestamp)) {
            throw new BotWebhookException("QQ 回调缺少签名头");
        }
        String secret = credentials.path("clientSecret").asText("");
        if (!StringUtils.hasText(secret)) {
            throw new BotWebhookException("QQ 回调未配置 AppSecret");
        }
        if (!BotSignatures.verifyQq(secret, timestamp + rawBody, signature)) {
            throw new BotWebhookException("QQ 回调签名校验失败");
        }
    }

    private String header(Map<String, String> headers, String name) {
        for (Map.Entry<String, String> entry : headers.entrySet()) {
            if (entry.getKey().equalsIgnoreCase(name)) {
                return entry.getValue();
            }
        }
        return "";
    }
}
