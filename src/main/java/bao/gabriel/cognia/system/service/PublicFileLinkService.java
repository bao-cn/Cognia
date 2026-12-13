package bao.gabriel.cognia.system.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;

/**
 * Issues and verifies short-lived, self-contained links to objects in the
 * private S3 bucket. The object store itself never has to be publicly
 * reachable: the token is signed by this service and the file is streamed by
 * the backend.
 */
@Service
public class PublicFileLinkService {

    private static final Base64.Encoder URL_ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder URL_DECODER = Base64.getUrlDecoder();

    private final ObjectStorageService storageService;
    private final ObjectMapper objectMapper;
    private final String publicBaseUrl;
    private final byte[] signingKey;

    public PublicFileLinkService(ObjectStorageService storageService,
                                 @Value("${app.public-base-url:http://localhost:8080}") String publicBaseUrl,
                                 @Value("${jwt.secret:}") String jwtSecret) {
        this.storageService = storageService;
        this.objectMapper = new ObjectMapper();
        this.publicBaseUrl = trimTrailingSlash(publicBaseUrl);
        this.signingKey = sha256(jwtSecret == null ? "" : jwtSecret);
    }

    public String link(String key, String filename, String contentType) {
        return link(key, filename, contentType, storageService.publicFileExpirySeconds());
    }

    public String link(String key, String filename, String contentType, int ttlSeconds) {
        if (key == null || key.isBlank()) {
            return null;
        }
        int ttl = Math.max(60, Math.min(ttlSeconds, 604800));
        Share share = new Share(key, filename, contentType, Instant.now().plusSeconds(ttl).getEpochSecond());
        try {
            String payload = URL_ENCODER.encodeToString(objectMapper.writeValueAsBytes(share));
            return publicBaseUrl + "/api/v1/public/files?token=" + payload + "." + sign(payload);
        } catch (Exception ex) {
            return null;
        }
    }

    public Share verify(String token) {
        if (token == null || token.isBlank()) {
            throw new InvalidLinkException();
        }
        int dot = token.lastIndexOf('.');
        if (dot <= 0 || dot == token.length() - 1) {
            throw new InvalidLinkException();
        }
        String payload = token.substring(0, dot);
        String signature = token.substring(dot + 1);
        if (!MessageDigest.isEqual(sign(payload).getBytes(StandardCharsets.US_ASCII),
                signature.getBytes(StandardCharsets.US_ASCII))) {
            throw new InvalidLinkException();
        }
        try {
            Share share = objectMapper.readValue(URL_DECODER.decode(payload), Share.class);
            if (share.expiresAt() <= Instant.now().getEpochSecond()) {
                throw new ExpiredLinkException();
            }
            if (share.key() == null || share.key().isBlank()) {
                throw new InvalidLinkException();
            }
            return share;
        } catch (ExpiredLinkException | InvalidLinkException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new InvalidLinkException();
        }
    }

    private String sign(String payload) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(signingKey, "HmacSHA256"));
            return URL_ENCODER.encodeToString(mac.doFinal(payload.getBytes(StandardCharsets.US_ASCII)));
        } catch (Exception ex) {
            throw new IllegalStateException("无法签发公开文件链接", ex);
        }
    }

    private static byte[] sha256(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ex) {
            throw new IllegalStateException("无法初始化文件链接签名", ex);
        }
    }

    private static String trimTrailingSlash(String value) {
        if (value == null || value.isBlank()) {
            return "http://localhost:8080";
        }
        return value.replaceAll("/+$", "");
    }

    public record Share(String key, String filename, String contentType, long expiresAt) {
    }

    public static class InvalidLinkException extends RuntimeException {
    }

    public static class ExpiredLinkException extends RuntimeException {
    }
}
