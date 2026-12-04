package bao.gabriel.cognia.bot.platform;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;

/**
 * Small JSON-over-HTTP helper shared by platform adapters. Kept separate so
 * payload parsing/verification never depends on the RAG pipeline.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class BotHttpClient {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    public JsonNode postJson(String url, Map<String, String> headers, ObjectNode body, Duration timeout) {
        try {
            HttpRequest.Builder builder = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(timeout == null ? Duration.ofSeconds(20) : timeout)
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json");
            if (headers != null) {
                headers.forEach((key, value) -> {
                    if (value != null && !value.isBlank()) {
                        builder.header(key, value);
                    }
                });
            }
            HttpRequest request = builder.POST(HttpRequest.BodyPublishers.ofString(
                    objectMapper.writeValueAsString(body), StandardCharsets.UTF_8)).build();
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            String raw = response.body() == null ? "" : response.body();
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                log.warn("Bot platform HTTP {} for {}: {}", response.statusCode(), url, abbreviate(raw));
                throw new BotWebhookException("平台接口调用失败（HTTP " + response.statusCode() + "）");
            }
            return raw.isBlank() ? objectMapper.createObjectNode() : objectMapper.readTree(raw);
        } catch (BotWebhookException ex) {
            throw ex;
        } catch (Exception ex) {
            log.warn("Bot platform request failed for {}: {}", url, ex.getMessage());
            throw new BotWebhookException("平台接口调用失败：" + ex.getMessage());
        }
    }

    private String abbreviate(String raw) {
        return raw.length() <= 400 ? raw : raw.substring(0, 400);
    }
}
