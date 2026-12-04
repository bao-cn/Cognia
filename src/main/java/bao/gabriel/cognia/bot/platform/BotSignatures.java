package bao.gabriel.cognia.bot.platform;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.SecureRandom;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.EdECPoint;
import java.security.spec.EdECPrivateKeySpec;
import java.security.spec.EdECPublicKeySpec;
import java.security.spec.NamedParameterSpec;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Arrays;

public final class BotSignatures {

    private BotSignatures() {
    }

    public static String hmacSha256Base64(String secret, String message) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return Base64.getEncoder().encodeToString(mac.doFinal(message.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception ex) {
            throw new BotWebhookException("无法校验机器人签名");
        }
    }

    public static boolean verifyEd25519(String publicKeyText, String message, String signatureText) {
        try {
            PublicKey key = ed25519PublicKey(publicKeyText);
            Signature verifier = Signature.getInstance("Ed25519");
            verifier.initVerify(key);
            verifier.update(message.getBytes(StandardCharsets.UTF_8));
            return verifier.verify(decodeSignature(signatureText));
        } catch (Exception ex) {
            return false;
        }
    }

    /** QQ derives the Ed25519 key pair deterministically from the bot secret. */
    public static String signQq(String secret, String message) {
        try {
            KeyPair pair = qqKeyPair(secret);
            Signature signer = Signature.getInstance("Ed25519");
            signer.initSign(pair.getPrivate());
            signer.update(message.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(signer.sign());
        } catch (Exception ex) {
            throw new BotWebhookException("无法生成 QQ 校验签名");
        }
    }

    public static boolean verifyQq(String secret, String message, String signatureText) {
        try {
            KeyPair pair = qqKeyPair(secret);
            Signature verifier = Signature.getInstance("Ed25519");
            verifier.initVerify(pair.getPublic());
            verifier.update(message.getBytes(StandardCharsets.UTF_8));
            return verifier.verify(decodeSignature(signatureText));
        } catch (Exception ex) {
            return false;
        }
    }

    private static KeyPair qqKeyPair(String secret) throws Exception {
        String seed = secret == null ? "" : secret;
        if (seed.isEmpty()) {
            throw new IllegalArgumentException("QQ secret is empty");
        }
        while (seed.length() < 32) {
            seed = seed + seed;
        }
        seed = seed.substring(0, 32);
        KeyPairGenerator generator = KeyPairGenerator.getInstance("Ed25519");
        generator.initialize(255, new SeedSecureRandom(seed.getBytes(StandardCharsets.UTF_8)));
        return generator.generateKeyPair();
    }

    /** SecureRandom that yields a caller-supplied seed; used only for Ed25519 seed injection. */
    private static final class SeedSecureRandom extends SecureRandom {
        private final byte[] seed;
        private int position;

        private SeedSecureRandom(byte[] seed) {
            this.seed = seed.clone();
        }

        @Override
        public void nextBytes(byte[] bytes) {
            for (int i = 0; i < bytes.length; i++) {
                bytes[i] = seed[position++ % seed.length];
            }
        }
    }

    public static String signEd25519(String privateKeyText, String message) {
        try {
            PrivateKey key = ed25519PrivateKey(privateKeyText);
            Signature signer = Signature.getInstance("Ed25519");
            signer.initSign(key);
            signer.update(message.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(signer.sign());
        } catch (Exception ex) {
            throw new BotWebhookException("无法生成 QQ 校验签名");
        }
    }

    /**
     * Feishu encrypt-key mode: AES-256-CBC with SHA-256(encryptKey) as the key,
     * the first 16 bytes of the payload as IV.
     */
    public static String feishuDecrypt(String encryptKey, String encrypted) {
        try {
            byte[] key = MessageDigest.getInstance("SHA-256").digest(encryptKey.getBytes(StandardCharsets.UTF_8));
            byte[] combined = Base64.getDecoder().decode(encrypted);
            byte[] iv = new byte[16];
            byte[] cipherText = new byte[combined.length - 16];
            System.arraycopy(combined, 0, iv, 0, 16);
            System.arraycopy(combined, 16, cipherText, 0, cipherText.length);
            Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(iv));
            return new String(cipher.doFinal(cipherText), StandardCharsets.UTF_8);
        } catch (Exception ex) {
            throw new BotWebhookException("飞书加密事件解密失败");
        }
    }

    /**
     * DingTalk event subscription signature:
     * sha1(sort(token, timestamp, nonce, encrypt)).
     */
    public static String dingTalkSignature(String token, String timestamp, String nonce, String encrypt) {
        try {
            String[] parts = {token, timestamp, nonce, encrypt};
            Arrays.sort(parts);
            byte[] digest = MessageDigest.getInstance("SHA-1")
                    .digest(String.join("", parts).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new BotWebhookException("无法校验钉钉回调签名");
        }
    }

    /**
     * DingTalk encrypted callback body:
     * AESKey = Base64Decode(EncodingAESKey + "=");
     * AES/CBC/NoPadding, IV = first 16 bytes of AESKey;
     * plaintext = random(16) + msgLength(4, big endian) + msg + appKey.
     */
    public static String dingTalkDecrypt(String encodingAesKey, String encrypted) {
        try {
            String value = encodingAesKey == null ? "" : encodingAesKey.trim();
            if (value.length() != 43) {
                throw new IllegalArgumentException("DingTalk EncodingAESKey must be 43 characters");
            }
            byte[] key = Base64.getDecoder().decode(value + "=");
            byte[] iv = Arrays.copyOfRange(key, 0, 16);
            Cipher cipher = Cipher.getInstance("AES/CBC/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(iv));
            byte[] plain = cipher.doFinal(Base64.getDecoder().decode(encrypted));
            plain = pkcs7Unpad(plain, 32);
            int length = ((plain[16] & 0xff) << 24)
                    | ((plain[17] & 0xff) << 16)
                    | ((plain[18] & 0xff) << 8)
                    | (plain[19] & 0xff);
            if (length < 0 || 20 + length > plain.length) {
                throw new IllegalArgumentException("Invalid DingTalk message length");
            }
            return new String(plain, 20, length, StandardCharsets.UTF_8);
        } catch (BotWebhookException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new BotWebhookException("钉钉加密事件解密失败");
        }
    }

    /** Encrypt a plain callback response ("success") for DingTalk HTTP mode. */
    public static String dingTalkEncrypt(String encodingAesKey, String message, String appKey) {
        try {
            String value = encodingAesKey == null ? "" : encodingAesKey.trim();
            if (value.length() != 43) {
                throw new IllegalArgumentException("DingTalk EncodingAESKey must be 43 characters");
            }
            byte[] key = Base64.getDecoder().decode(value + "=");
            byte[] messageBytes = message.getBytes(StandardCharsets.UTF_8);
            byte[] random = new byte[16];
            new SecureRandom().nextBytes(random);
            byte[] raw = new byte[16 + 4 + messageBytes.length + appKey.getBytes(StandardCharsets.UTF_8).length];
            System.arraycopy(random, 0, raw, 0, 16);
            raw[16] = (byte) ((messageBytes.length >>> 24) & 0xff);
            raw[17] = (byte) ((messageBytes.length >>> 16) & 0xff);
            raw[18] = (byte) ((messageBytes.length >>> 8) & 0xff);
            raw[19] = (byte) (messageBytes.length & 0xff);
            System.arraycopy(messageBytes, 0, raw, 20, messageBytes.length);
            System.arraycopy(appKey.getBytes(StandardCharsets.UTF_8), 0,
                    raw, 20 + messageBytes.length, appKey.getBytes(StandardCharsets.UTF_8).length);
            byte[] padded = pkcs7Pad(raw, 32);
            Cipher cipher = Cipher.getInstance("AES/CBC/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"),
                    new IvParameterSpec(Arrays.copyOfRange(key, 0, 16)));
            return Base64.getEncoder().encodeToString(cipher.doFinal(padded));
        } catch (BotWebhookException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new BotWebhookException("钉钉加密响应生成失败");
        }
    }

    private static byte[] pkcs7Pad(byte[] data, int blockSize) {
        int pad = blockSize - (data.length % blockSize);
        byte[] result = Arrays.copyOf(data, data.length + pad);
        Arrays.fill(result, data.length, result.length, (byte) pad);
        return result;
    }

    private static byte[] pkcs7Unpad(byte[] data, int blockSize) {
        if (data.length == 0 || data.length % blockSize != 0) {
            throw new IllegalArgumentException("Invalid padded data");
        }
        int pad = data[data.length - 1] & 0xff;
        if (pad < 1 || pad > blockSize || pad > data.length) {
            throw new IllegalArgumentException("Invalid padding");
        }
        for (int i = data.length - pad; i < data.length; i++) {
            if ((data[i] & 0xff) != pad) {
                throw new IllegalArgumentException("Invalid padding");
            }
        }
        return Arrays.copyOfRange(data, 0, data.length - pad);
    }

    private static PublicKey ed25519PublicKey(String text) throws Exception {
        byte[] raw = decodeKey(text);
        if (raw.length != 32) {
            throw new IllegalArgumentException("Ed25519 public key must be 32 bytes");
        }
        byte[] x = raw.clone();
        x[31] &= (byte) 0x7f;
        boolean xOdd = (raw[31] & 0x80) != 0;
        BigInteger y = new BigInteger(1, reverse(x));
        EdECPoint point = new EdECPoint(xOdd, y);
        return KeyFactory.getInstance("Ed25519")
                .generatePublic(new EdECPublicKeySpec(NamedParameterSpec.ED25519, point));
    }

    private static PrivateKey ed25519PrivateKey(String text) throws Exception {
        byte[] raw = decodeKey(text);
        if (raw.length != 32) {
            throw new IllegalArgumentException("Ed25519 private key must be 32 bytes");
        }
        return KeyFactory.getInstance("Ed25519")
                .generatePrivate(new EdECPrivateKeySpec(NamedParameterSpec.ED25519, raw));
    }

    private static byte[] decodeKey(String text) {
        String value = text == null ? "" : text.trim();
        String hex = value.replace("0x", "").replaceAll("\\s+", "");
        if (hex.matches("[0-9a-fA-F]{64}")) {
            return HexFormat.of().parseHex(hex);
        }
        return Base64.getDecoder().decode(value);
    }

    private static byte[] decodeSignature(String text) {
        String value = text == null ? "" : text.trim();
        if (value.matches("[0-9a-fA-F]{128}")) {
            return HexFormat.of().parseHex(value);
        }
        return Base64.getDecoder().decode(value);
    }

    private static byte[] reverse(byte[] bytes) {
        byte[] result = new byte[bytes.length];
        for (int i = 0; i < bytes.length; i++) {
            result[i] = bytes[bytes.length - 1 - i];
        }
        return result;
    }
}
