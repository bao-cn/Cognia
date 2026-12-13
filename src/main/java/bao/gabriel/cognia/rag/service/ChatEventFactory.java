package bao.gabriel.cognia.rag.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import bao.gabriel.cognia.rag.dto.CitationSource;

import java.util.List;

/** Builds and writes the JSON events used by the chat SSE protocol. */
@Component
public class ChatEventFactory {

    private final ObjectMapper mapper = new ObjectMapper();

    public ObjectNode event(String type) {
        return mapper.createObjectNode().put("type", type);
    }

    public ObjectNode citationsEvent(List<CitationSource> sources) {
        ObjectNode payload = event("citations");
        ArrayNode array = payload.putArray("sources");
        for (CitationSource source : sources) {
            ObjectNode node = array.addObject();
            node.put("index", source.index());
            node.put("documentId", source.documentId());
            node.put("channelId", source.channelId());
            node.put("channelName", source.channelName());
            node.put("channelSlug", source.channelSlug());
            node.put("ownerType", source.ownerType());
            node.put("ownerId", source.ownerId());
            node.put("fileName", source.fileName());
            node.put("title", source.title());
            node.put("documentType", source.documentType());
            node.put("pageNumber", source.pageNumber());
            node.put("chunkIndex", source.chunkIndex());
            node.put("snippet", source.snippet());
            node.put("score", source.score());
            node.put("url", source.url());
            node.put("kind", source.kind());
        }
        return payload;
    }

    public ObjectNode doneEvent(String hitType, double similarity, String cacheKey, Long assistantMessageId) {
        ObjectNode node = event("done");
        if (hitType != null && !"NONE".equals(hitType)) {
            node.put("cacheHit", true).put("hitType", hitType).put("similarity", similarity);
        }
        if (cacheKey != null) node.put("cacheKey", cacheKey);
        if (assistantMessageId != null) node.put("assistantMessageId", assistantMessageId);
        return node;
    }

    public void send(SseEmitter emitter, ObjectNode payload) throws Exception {
        emitter.send(SseEmitter.event().data(mapper.writeValueAsString(payload), MediaType.APPLICATION_JSON));
    }
}
