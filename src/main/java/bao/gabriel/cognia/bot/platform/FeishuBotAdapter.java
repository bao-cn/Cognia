package bao.gabriel.cognia.bot.platform;

import bao.gabriel.cognia.bot.entity.Bot;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

@Slf4j
@Component
@RequiredArgsConstructor
public class FeishuBotAdapter implements BotPlatformAdapter {

    private static final String BASE = "https://open.feishu.cn";

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final BotHttpClient http;

    @Override
    public String platform() {
        return "FEISHU";
    }

    @Override
    public BotWebhookResult receive(Bot bot, JsonNode credentials, String rawBody, Map<String, String> headers) {
        try {
            JsonNode root = objectMapper.readTree(rawBody);
            String encryptKey = credentials.path("encryptKey").asText("");
            if (root.hasNonNull("encrypt")) {
                if (!StringUtils.hasText(encryptKey)) {
                    throw new BotWebhookException("飞书开启了加密推送，请在 Cognia 填写 Encrypt Key");
                }
                root = objectMapper.readTree(BotSignatures.feishuDecrypt(encryptKey, root.path("encrypt").asText()));
            }
            verifyToken(credentials, root);

            if (root.hasNonNull("challenge")) {
                return BotWebhookResult.ack(Map.of("challenge", root.path("challenge").asText()));
            }
            String eventType = root.path("header").path("event_type").asText();
            if (!"im.message.receive_v1".equals(eventType)) {
                return BotWebhookResult.ack(Map.of("code", 0));
            }
            JsonNode event = root.path("event");
            JsonNode message = event.path("message");
            String messageType = message.path("message_type").asText("text");
            if (!"text".equals(messageType)) {
                return BotWebhookResult.ack(Map.of("code", 0));
            }
            JsonNode content = objectMapper.readTree(message.path("content").asText("{}"));
            String text = content.path("text").asText("").trim();
            JsonNode mentions = message.path("mentions");
            if (mentions.isEmpty()) {
                return BotWebhookResult.ack(Map.of("code", 0));
            }
            for (JsonNode mention : mentions) {
                String key = mention.path("key").asText("");
                if (StringUtils.hasText(key)) {
                    text = text.replace(key, "").trim();
                }
            }
            if (!StringUtils.hasText(text)) {
                return BotWebhookResult.ack(Map.of("code", 0));
            }
            JsonNode sender = event.path("sender").path("sender_id");
            BotInboundMessage inbound = new BotInboundMessage(
                    platform(), message.path("message_id").asText(),
                    sender.path("open_id").asText(sender.path("user_id").asText("")),
                    event.path("sender").path("sender_type").asText(""),
                    text, message.path("chat_id").asText(), null, null, true);
            return BotWebhookResult.message(inbound);
        } catch (BotWebhookException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new BotWebhookException("飞书回调解析失败");
        }
    }

    @Override
    public void reply(Bot bot, JsonNode credentials, BotInboundMessage message, String text) {
        String appId = credentials.path("appId").asText();
        String appSecret = credentials.path("appSecret").asText();
        ObjectNode tokenBody = objectMapper.createObjectNode()
                .put("app_id", appId).put("app_secret", appSecret);
        JsonNode tokenResponse = http.postJson(BASE + "/open-apis/auth/v3/tenant_access_token/internal",
                Map.of(), tokenBody, Duration.ofSeconds(15));
        String token = tokenResponse.path("tenant_access_token").asText("");
        if (!StringUtils.hasText(token)) {
            throw new BotWebhookException("飞书 access token 获取失败");
        }
        ObjectNode content = objectMapper.createObjectNode().put("text", text);
        ObjectNode body = objectMapper.createObjectNode()
                .put("receive_id", message.chatId())
                .put("msg_type", "text")
                .put("content", content.toString());
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Authorization", "Bearer " + token);
        http.postJson(BASE + "/open-apis/im/v1/messages?receive_id_type=chat_id",
                headers, body, Duration.ofSeconds(20));
    }

    private void verifyToken(JsonNode credentials, JsonNode root) {
        String expected = credentials.path("verificationToken").asText("");
        if (!StringUtils.hasText(expected)) {
            return;
        }
        String actual = root.path("token").asText(root.path("header").path("token").asText(""));
        if (!expected.equals(actual)) {
            throw new BotWebhookException("飞书 Verification Token 校验失败");
        }
    }
}
