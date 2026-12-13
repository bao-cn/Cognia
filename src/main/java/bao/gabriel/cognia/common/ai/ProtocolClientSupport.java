package bao.gabriel.cognia.common.ai;

import bao.gabriel.cognia.common.exception.BusinessException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.InputStream;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;

/** Shared HTTP/SSE plumbing for the model protocol clients. */
public final class ProtocolClientSupport {

    private static final Logger log = LoggerFactory.getLogger(ProtocolClientSupport.class);
    private static final int MAX_ERROR_BYTES = 8192;

    private ProtocolClientSupport() {
    }

    public static void mergeExtraBody(ObjectNode body, String json, ObjectMapper mapper) {
        if (json == null || json.isBlank()) {
            return;
        }
        try {
            JsonNode extra = mapper.readTree(json);
            if (extra.isObject()) {
                extra.fields().forEachRemaining(entry -> body.set(entry.getKey(), entry.getValue()));
            }
        } catch (Exception ex) {
            log.warn("Ignoring invalid extra body JSON: {}", ex.getMessage());
        }
    }

    public static void ensureSuccess(HttpResponse<InputStream> response, OpenAiCompatibleClient client) {
        if (response.statusCode() >= 200 && response.statusCode() < 300) {
            return;
        }
        throw BusinessException.badRequest(client.describeError(response.statusCode(), readBounded(response.body())));
    }

    public static String readBounded(InputStream stream) {
        if (stream == null) {
            return "";
        }
        try (InputStream in = stream) {
            return new String(in.readNBytes(MAX_ERROR_BYTES), StandardCharsets.UTF_8);
        } catch (IOException ex) {
            return "";
        }
    }

    /** Returns the payload of an SSE {@code data:} line, {@code null} otherwise. */
    public static String dataPayload(String line) {
        String trimmed = line == null ? "" : line.trim();
        return trimmed.startsWith("data:") ? trimmed.substring(5).trim() : null;
    }

    public static String errorMessage(JsonNode node) {
        String message = node.path("error").path("message").asText("");
        return message.isEmpty() ? "模型服务返回错误" : message;
    }
}
