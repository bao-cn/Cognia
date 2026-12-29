package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.system.entity.SiteSetting;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import javax.imageio.ImageIO;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.util.Base64;
import java.util.Map;

@Slf4j
@Service
public class MailLogoService {
    public static final String CONTENT_ID = "site-logo@cognia";
    private static final Map<String, String> TYPES = Map.of(
            "png", "image/png", "jpeg", "image/jpeg", "jpg", "image/jpeg",
            "gif", "image/gif", "webp", "image/webp");
    private final MinioStorageService storage;
    private final String baseUrl;

    public MailLogoService(MinioStorageService storage, @Value("${app.public-base-url:http://localhost:8080}") String baseUrl) {
        this.storage = storage;
        this.baseUrl = baseUrl;
    }

    public record InlineImage(ByteArrayResource resource, String mimeType) {
        String previewUrl() {
            return "data:" + mimeType + ";base64," + Base64.getEncoder().encodeToString(resource.getByteArray());
        }
    }

    // Local branding must work in a recipient's mailbox even for private installations.
    public record Logo(String url, InlineImage image) {
        public String source(boolean preview) {
            if (image == null) return url;
            return preview ? image.previewUrl() : "cid:" + CONTENT_ID;
        }
    }

    public Logo resolve(SiteSetting setting) {
        String url = setting.getLogoUrl() == null ? "" : setting.getLogoUrl().strip();
        String path = url.split("[?#]", 2)[0];
        if (path.equals("/api/v1/settings/logo")) {
            String key = setting.getLogoObjectKey();
            if (key != null && key.matches("branding/site-logo\\.(png|jpeg|jpg|gif|webp)")) {
                try {
                    byte[] bytes = storage.readObject(key);
                    // Large assets stay linked so they cannot exceed SMTP attachment limits.
                    if (bytes.length > 2 * 1024 * 1024) return linkedLogo(url);
                    if (bytes.length > 0) {
                        String type = TYPES.get(key.substring(key.lastIndexOf('.') + 1));
                        return new Logo(null, new InlineImage(new ByteArrayResource(bytes), type));
                    }
                } catch (RuntimeException ex) {
                    log.warn("Mail logo unavailable, using the bundled logo ({})", ex.getClass().getSimpleName());
                }
            }
        } else if (!path.isEmpty() && !path.equals("/logo.png") && !path.equals("logo.png")) {
            return linkedLogo(url);
        }
        return new Logo("", Bundled.IMAGE);
    }

    private Logo linkedLogo(String url) {
        // Leave HTTP(S) images to the mail client. Never fetch arbitrary URLs here.
        try {
            URI uri = URI.create(baseUrl).resolve(url);
            if (uri.getHost() != null && uri.getUserInfo() == null
                    && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme())))
                return new Logo(uri.toASCIIString(), null);
        } catch (IllegalArgumentException ignored) {
            // A malformed setting should not block verification emails.
        }
        return new Logo("", Bundled.IMAGE);
    }

    private static final class Bundled {
        private static final InlineImage IMAGE = load();

        // Only resize the trusted, full-resolution application asset, once per process.
        private static InlineImage load() {
            try (var input = new ClassPathResource("mail/logo.png").getInputStream()) {
                var logo = ImageIO.read(input);
                var small = new BufferedImage(96, 96, BufferedImage.TYPE_INT_ARGB);
                var g = small.createGraphics();
                try {
                    g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
                    g.drawImage(logo, 0, 0, 96, 96, null);
                } finally { g.dispose(); }
                var bytes = new ByteArrayOutputStream();
                ImageIO.write(small, "png", bytes);
                return new InlineImage(new ByteArrayResource(bytes.toByteArray()), "image/png");
            } catch (IOException | RuntimeException ex) {
                log.warn("Cannot load bundled mail logo", ex);
                return null;
            }
        }
    }
}
