package bao.gabriel.cognia.bot.service;

import bao.gabriel.cognia.bot.entity.Bot;
import bao.gabriel.cognia.bot.platform.BotCredentialException;
import bao.gabriel.cognia.bot.platform.BotPlatform;
import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.security.SecurityCryptoService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.net.URI;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Owns credential shape, encryption and callback URL construction. Platform
 * adapters only consume the decrypted JSON object.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class BotCredentialService {

    private static final Map<BotPlatform, List<String>> FIELDS = Map.of(
            BotPlatform.FEISHU, List.of("appId", "appSecret", "verificationToken", "encryptKey"),
            BotPlatform.DINGTALK, List.of("appKey", "appSecret", "robotCode", "token", "aesKey"),
            BotPlatform.QQ, List.of("appId", "clientSecret")
    );

    private static final Map<BotPlatform, List<String>> REQUIRED = Map.of(
            BotPlatform.FEISHU, List.of("appId", "appSecret", "verificationToken"),
            BotPlatform.DINGTALK, List.of("appKey", "appSecret"),
            BotPlatform.QQ, List.of("appId", "clientSecret")
    );

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final SecurityCryptoService cryptoService;

    @Value("${app.environment:development}")
    private String environment;

    @Value("${app.public-base-url:http://localhost:8080}")
    private String publicBaseUrl;

    @Value("${app.bot.callback-base-url:}")
    private String configuredCallbackBaseUrl;

    public String callbackBaseUrl() {
        String base;
        if (StringUtils.hasText(configuredCallbackBaseUrl)) {
            // A tunnel URL is the only thing development needs to override.
            base = configuredCallbackBaseUrl;
        } else if (isProduction()) {
            base = publicBaseUrl;
        } else {
            base = "http://localhost:8080";
        }
        base = base.trim().replaceAll("/+$", "");
        if (isProduction() && isLoopback(base)) {
            log.warn("Bot callbacks run in production but app.public-base-url is {}. "
                    + "Group platforms cannot reach this address.", base);
        }
        return base;
    }

    public boolean isProduction() {
        return "production".equalsIgnoreCase(environment == null ? "" : environment.trim());
    }

    public String environment() {
        return isProduction() ? "production" : "development";
    }

    private boolean isLoopback(String base) {
        try {
            String host = URI.create(base).getHost();
            return "localhost".equalsIgnoreCase(host)
                    || "127.0.0.1".equals(host)
                    || "::1".equals(host);
        } catch (Exception ex) {
            return false;
        }
    }

    public String callbackUrl(String platform, String callbackToken) {
        return callbackBaseUrl() + "/api/v1/bots/callback/"
                + platform.toLowerCase() + "/" + callbackToken;
    }

    public String callbackUrl(Bot bot) {
        return callbackUrl(bot.getPlatform(), bot.getCallbackToken());
    }

    /**
     * On create all required fields must be present. On update blank values
     * keep the previous secret, so users never need to retype credentials.
     */
    public String mergeAndEncrypt(BotPlatform platform, Map<String, String> incoming, String existingCiphertext) {
        ObjectNode next = existingCiphertext == null ? objectMapper.createObjectNode()
                : decryptNode(existingCiphertext);
        if (incoming != null) {
            for (String field : FIELDS.get(platform)) {
                String value = incoming.get(field);
                if (value != null) {
                    String trimmed = value.trim();
                    if (!trimmed.isEmpty()) {
                        next.put(field, trimmed);
                    }
                }
            }
        }
        for (String required : REQUIRED.get(platform)) {
            if (!StringUtils.hasText(next.path(required).asText())) {
                throw BusinessException.badRequest("缺少必填凭证：" + fieldLabel(required));
            }
        }
        return cryptoService.encrypt(next.toString());
    }

    public JsonNode decrypt(String ciphertext) {
        return decryptNode(ciphertext);
    }

    public JsonNode decrypt(Bot bot) {
        if (bot == null || !StringUtils.hasText(bot.getCredentials())) {
            throw new BotCredentialException("机器人凭证为空");
        }
        return decryptNode(bot.getCredentials());
    }

    public String fieldLabel(String field) {
        return switch (field) {
            case "appId" -> "App ID";
            case "appSecret" -> "App Secret / Client Secret";
            case "verificationToken" -> "Verification Token";
            case "encryptKey" -> "Encrypt Key";
            case "appKey" -> "App Key / Client ID";
            case "robotCode" -> "Robot Code";
            case "token" -> "回调 Token";
            case "aesKey" -> "EncodingAESKey";
            case "clientSecret" -> "App Secret";
            case "publicKey" -> "Webhook 公钥";
            case "privateKey" -> "Webhook 私钥";
            default -> field;
        };
    }

    public Map<String, String> emptyFieldMap(BotPlatform platform) {
        Map<String, String> map = new LinkedHashMap<>();
        for (String field : FIELDS.get(platform)) {
            map.put(field, "");
        }
        return map;
    }

    private ObjectNode decryptNode(String ciphertext) {
        String plain = cryptoService.decrypt(ciphertext);
        if (!StringUtils.hasText(plain)) {
            throw new BotCredentialException("机器人凭证无法解密，请重新填写");
        }
        try {
            JsonNode node = objectMapper.readTree(plain);
            if (!node.isObject()) {
                throw new BotCredentialException("机器人凭证格式不正确");
            }
            return (ObjectNode) node;
        } catch (BotCredentialException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new BotCredentialException("机器人凭证格式不正确");
        }
    }
}
