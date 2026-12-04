package bao.gabriel.cognia.bot.platform;

import bao.gabriel.cognia.bot.entity.Bot;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

@Component
@RequiredArgsConstructor
public class DingTalkBotAdapter implements BotPlatformAdapter {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final BotHttpClient http;

    @Override
    public String platform() {
        return "DINGTALK";
    }

    @Override
    public BotWebhookResult receive(Bot bot, JsonNode credentials, String rawBody, Map<String, String> headers) {
        try {
            JsonNode root = objectMapper.readTree(rawBody);
            String encrypted = root.path("encrypt").asText("");
            boolean encryptedMode = StringUtils.hasText(encrypted);
            if (encryptedMode) {
                root = decryptAndVerify(credentials, encrypted, headers);
            } else {
                verifyPlainSignature(credentials, rawBody, headers);
            }
            String eventType = root.path("eventType").asText(root.path("EventType").asText(""));
            if ("check_url".equalsIgnoreCase(eventType)) {
                return BotWebhookResult.ack(encryptedMode
                        ? encryptedSuccess(credentials)
                        : Map.of("success", true));
            }
            String text = root.path("text").path("content").asText("").trim();
            boolean inAtList = root.path("isInAtList").asBoolean(true);
            boolean hasAtUsers = !root.path("atUsers").isEmpty();
            if (!inAtList && !hasAtUsers) {
                return BotWebhookResult.ack(encryptedMode
                        ? encryptedSuccess(credentials)
                        : Map.of("success", true));
            }
            text = text.replaceFirst("^@\\S+\\s*", "").trim();
            if (!StringUtils.hasText(text)) {
                return BotWebhookResult.ack(encryptedMode
                        ? encryptedSuccess(credentials)
                        : Map.of("success", true));
            }
            String sessionWebhook = root.path("sessionWebhook").asText("");
            if (!StringUtils.hasText(sessionWebhook)) {
                throw new BotWebhookException("钉钉回调缺少 sessionWebhook");
            }
            BotInboundMessage inbound = new BotInboundMessage(
                    platform(),
                    root.path("msgId").asText(""),
                    root.path("senderStaffId").asText(root.path("senderId").asText("")),
                    root.path("senderNick").asText(""),
                    text,
                    root.path("conversationId").asText(""),
                    sessionWebhook,
                    null,
                    true);
            return new BotWebhookResult(
                    encryptedMode ? encryptedSuccess(credentials) : null,
                    inbound);
        } catch (BotWebhookException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new BotWebhookException("钉钉回调解析失败");
        }
    }

    private Map<String, Object> encryptedSuccess(JsonNode credentials) {
        String token = credentials.path("token").asText("");
        String aesKey = credentials.path("aesKey").asText("");
        String appKey = credentials.path("appKey").asText("");
        String timestamp = String.valueOf(System.currentTimeMillis());
        String nonce = randomNonce();
        String encrypt = BotSignatures.dingTalkEncrypt(aesKey, "success", appKey);
        String signature = BotSignatures.dingTalkSignature(token, timestamp, nonce, encrypt);
        return Map.of(
                "msg_signature", signature,
                "timeStamp", timestamp,
                "nonce", nonce,
                "encrypt", encrypt
        );
    }

    private String randomNonce() {
        String alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        StringBuilder value = new StringBuilder(8);
        java.security.SecureRandom random = new java.security.SecureRandom();
        for (int i = 0; i < 8; i++) {
            value.append(alphabet.charAt(random.nextInt(alphabet.length())));
        }
        return value.toString();
    }

    private JsonNode decryptAndVerify(JsonNode credentials, String encrypted, Map<String, String> headers) throws Exception {
        String token = credentials.path("token").asText("");
        String aesKey = credentials.path("aesKey").asText("");
        if (!StringUtils.hasText(token) || !StringUtils.hasText(aesKey)) {
            throw new BotWebhookException("钉钉已开启加密，请填写回调 Token 和 EncodingAESKey");
        }
        String timestamp = header(headers, "timestamp");
        String nonce = header(headers, "nonce");
        String signature = header(headers, "msg_signature");
        if (!StringUtils.hasText(signature)) {
            signature = header(headers, "signature");
        }
        if (!StringUtils.hasText(timestamp) || !StringUtils.hasText(nonce) || !StringUtils.hasText(signature)) {
            throw new BotWebhookException("钉钉加密回调缺少签名参数");
        }
        verifyTimestamp(timestamp);
        String expected = BotSignatures.dingTalkSignature(token, timestamp, nonce, encrypted);
        if (!expected.equalsIgnoreCase(signature)) {
            throw new BotWebhookException("钉钉加密回调签名校验失败");
        }
        return objectMapper.readTree(BotSignatures.dingTalkDecrypt(aesKey, encrypted));
    }

    private void verifyPlainSignature(JsonNode credentials, String rawBody, Map<String, String> headers) {
        String token = credentials.path("token").asText("");
        String timestamp = header(headers, "timestamp");
        String nonce = header(headers, "nonce");
        String signature = header(headers, "signature");
        if (StringUtils.hasText(token) && StringUtils.hasText(timestamp)
                && StringUtils.hasText(nonce) && StringUtils.hasText(signature)) {
            verifyTimestamp(timestamp);
            String expected = BotSignatures.dingTalkSignature(token, timestamp, nonce, "");
            if (expected.equalsIgnoreCase(signature)) {
                return;
            }
        }
        verifySignature(credentials, rawBody, headers);
    }

    @Override
    public void reply(Bot bot, JsonNode credentials, BotInboundMessage message, String text) {
        ObjectNode body = objectMapper.createObjectNode()
                .put("msgtype", "text");
        body.putObject("text").put("content", text);
        http.postJson(message.sessionWebhook(), Map.of(), body, Duration.ofSeconds(15));
    }

    private void verifySignature(JsonNode credentials, String rawBody, Map<String, String> headers) {
        String timestamp = header(headers, "timestamp");
        String sign = header(headers, "sign");
        if (!StringUtils.hasText(timestamp) || !StringUtils.hasText(sign)) {
            throw new BotWebhookException("钉钉回调缺少签名头");
        }
        verifyTimestamp(timestamp);
        String appSecret = credentials.path("appSecret").asText("");
        String expected = BotSignatures.hmacSha256Base64(appSecret, timestamp + "\n" + appSecret);
        String actual = sign;
        try {
            actual = URLDecoder.decode(sign, StandardCharsets.UTF_8);
        } catch (Exception ignored) {
            // header may already be plain base64
        }
        if (!expected.equals(actual)) {
            throw new BotWebhookException("钉钉回调签名校验失败");
        }
    }

    private void verifyTimestamp(String timestamp) {
        try {
            long sentAt = Long.parseLong(timestamp);
            if (Math.abs(System.currentTimeMillis() - sentAt) > 3_600_000L) {
                throw new BotWebhookException("钉钉回调时间戳已过期");
            }
        } catch (NumberFormatException ex) {
            throw new BotWebhookException("钉钉回调时间戳格式错误");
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
