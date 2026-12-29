package bao.gabriel.cognia.rag.visual;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.util.Map;

public final class VisualContext {
    private VisualContext() {}

    public static void append(ObjectNode user, Map<Integer, String> images) {
        if (images.isEmpty()) return;
        ArrayNode parts;
        if (user.path("content") instanceof ArrayNode existing) {
            parts = existing;
        } else {
            String text = user.path("content").asText("");
            parts = user.putArray("content");
            parts.addObject().put("type", "text").put("text", text);
        }
        images.forEach((number, url) -> {
            parts.addObject().put("type", "text").put("text", "知识库来源 [" + number + "] 的图片");
            parts.addObject().put("type", "image_url").putObject("image_url").put("url", url);
        });
    }

    /** Do not persist image data in either the original messages or a provider-specific payload. */
    public static JsonNode forTrace(JsonNode value) {
        JsonNode copy = value.deepCopy();
        redact(copy);
        return copy;
    }

    private static void redact(JsonNode value) {
        if (value instanceof ObjectNode part && (part.has("image_url")
                || ("image".equals(part.path("type").asText()) && part.has("source")))) {
            part.removeAll();
            part.put("type", "text").put("text", "[图片已省略]");
            return;
        }
        if (value.isContainerNode()) value.forEach(VisualContext::redact);
    }
}
