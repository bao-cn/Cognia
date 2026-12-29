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
                int limit = body.path("max_tokens").asInt(body.path("max_output_tokens").asInt(0));
                extra.fields().forEachRemaining(entry -> {
                    String key = entry.getKey();
                    if (limit > 0 && ("max_tokens".equals(key) || "max_output_tokens".equals(key)
                            || "max_completion_tokens".equals(key))) {
                        body.put(key, Math.max(1, Math.min(limit, entry.getValue().asInt(limit))));
                    } else {
                        body.set(key, entry.getValue());
                    }
                });
            }
        } catch (Exception ex) {
            log.warn("Ignoring invalid extra body JSON: {}", ex.getMessage());
        }
    }

    // Only retry a rejected format option, before reading a single SSE event.
    // Never override an administrator's explicit output format or replay a started stream.
    static HttpResponse<InputStream> openStream(OpenAiCompatibleClient client, String path,
            ChatProtocolClient.Request request, ObjectNode body, ChatProtocolClient.Listener listener) {
        var model = request.model();
        ObjectNode wire = body;
        if (request.jsonOutput() && !request.includeTools()) {
            if ("/chat/completions".equals(path) && !body.has("response_format")) {
                wire = body.deepCopy();
                wire.putObject("response_format").put("type", "json_object");
            } else if ("/responses".equals(path) && !body.path("text").has("format")
                    && (!body.has("text") || body.path("text").isObject())) {
                wire = body.deepCopy();
                wire.withObject("/text").putObject("format").put("type", "json_object");
            }
        }
        while (true) {
            try {
                listener.onRequest(wire);
            } catch (Exception ignored) {
                // Diagnostics must not break a stream.
            }
            var response = client.stream(model.baseUrl(), path, model.apiKey(), wire);
            int status = response.statusCode();
            if (wire != body && (status == 400 || status == 422)) {
                String error = readBounded(response.body());
                String reason = error.toLowerCase(java.util.Locale.ROOT);
                if (reason.contains("response_format") || reason.contains("json_object")
                        || reason.contains("text.format") || reason.contains("json mode")) {
                    wire = body;
                    continue;
                }
                throw BusinessException.badRequest(client.describeError(status, error));
            }
            ensureSuccess(response, client);
            return response;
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
