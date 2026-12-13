package bao.gabriel.cognia.system.controller;

import bao.gabriel.cognia.system.service.ObjectStorageService;
import bao.gabriel.cognia.system.service.PublicFileLinkService;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;

/** Public, signed, time-limited access to objects in the private bucket. */
@RestController
@RequestMapping("/api/v1/public/files")
public class PublicFileController {

    private final PublicFileLinkService linkService;
    private final ObjectStorageService storageService;

    public PublicFileController(PublicFileLinkService linkService, ObjectStorageService storageService) {
        this.linkService = linkService;
        this.storageService = storageService;
    }

    @GetMapping
    public ResponseEntity<byte[]> file(@RequestParam("token") String token) {
        PublicFileLinkService.Share share;
        try {
            share = linkService.verify(token);
        } catch (PublicFileLinkService.ExpiredLinkException ex) {
            return ResponseEntity.status(HttpStatus.GONE).build();
        } catch (RuntimeException ex) {
            return ResponseEntity.notFound().build();
        }

        byte[] bytes;
        try {
            bytes = storageService.readObject(share.key());
        } catch (RuntimeException ex) {
            return ResponseEntity.status(HttpStatus.BAD_GATEWAY).build();
        }

        MediaType mediaType = mediaType(share.contentType());
        String filename = share.filename() == null || share.filename().isBlank()
                ? "file" : share.filename();
        ContentDisposition disposition = isInline(mediaType)
                ? ContentDisposition.inline().filename(filename, StandardCharsets.UTF_8).build()
                : ContentDisposition.attachment().filename(filename, StandardCharsets.UTF_8).build();
        long remaining = Math.max(0, share.expiresAt() - Instant.now().getEpochSecond());

        return ResponseEntity.ok()
                .contentType(mediaType)
                .contentLength(bytes.length)
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .header("X-Content-Type-Options", "nosniff")
                .cacheControl(CacheControl.maxAge(Duration.ofSeconds(Math.min(remaining, 3600))).cachePublic())
                .body(bytes);
    }

    private MediaType mediaType(String value) {
        if (value == null || value.isBlank()) {
            return MediaType.APPLICATION_OCTET_STREAM;
        }
        try {
            return MediaType.parseMediaType(value);
        } catch (RuntimeException ex) {
            return MediaType.APPLICATION_OCTET_STREAM;
        }
    }

    private boolean isInline(MediaType mediaType) {
        return MediaType.IMAGE_PNG.equals(mediaType)
                || MediaType.IMAGE_JPEG.equals(mediaType)
                || MediaType.IMAGE_GIF.equals(mediaType)
                || MediaType.APPLICATION_PDF.equals(mediaType)
                || mediaType.getSubtype().equals("webp")
                || mediaType.getType().equals("text");
    }
}
