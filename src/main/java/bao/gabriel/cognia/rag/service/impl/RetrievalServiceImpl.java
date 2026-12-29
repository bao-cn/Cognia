package bao.gabriel.cognia.rag.service.impl;

import bao.gabriel.cognia.system.service.PromptTemplates;
import bao.gabriel.cognia.common.ai.OpenAiCompatibleClient;
import bao.gabriel.cognia.rag.visual.VisualSearchService;
import bao.gabriel.cognia.rag.dto.RetrievedChunk;
import bao.gabriel.cognia.rag.dto.RetrievalOutcome;
import bao.gabriel.cognia.rag.service.EmbeddingService;
import bao.gabriel.cognia.rag.service.RetrievalService;
import bao.gabriel.cognia.rag.ingestion.IngestionSetting;
import bao.gabriel.cognia.rag.ingestion.IngestionSettingService;
import bao.gabriel.cognia.system.entity.RagSetting;
import bao.gabriel.cognia.system.service.ModelConfigService;
import bao.gabriel.cognia.system.service.ModelConfigService.ResolvedModel;
import bao.gabriel.cognia.system.service.RagSettingService;
import bao.gabriel.cognia.system.service.ToolSettingService;
import bao.gabriel.cognia.common.exception.BusinessException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

@Slf4j
@Service
@RequiredArgsConstructor
public class RetrievalServiceImpl implements RetrievalService {
    @org.springframework.beans.factory.annotation.Autowired
    private PromptTemplates templates = PromptTemplates.defaults();


    private final EmbeddingService embeddingService;
    private final VisualSearchService visualSearch;
    private final TransactionTemplate transactions;
    private final RagSettingService ragSettingService;
    private final ModelConfigService modelConfigService;
    private final NamedParameterJdbcTemplate jdbcTemplate;
    private final OpenAiCompatibleClient client;
    private final IngestionSettingService ingestionSettingService;
    private final ToolSettingService tools;

    @Override
    public List<RetrievedChunk> retrieve(String query, Long viewerId, List<Long> channelIds) {
        if (!StringUtils.hasText(query)) {
            return List.of();
        }
        float[] vector;
        try {
            vector = embeddingService.embed(query).vector();
        } catch (RuntimeException ex) {
            if (!ragSettingService.getSetting().visualEmbeddingEnabled()) throw ex;
            vector = null;
        }
        return retrieve(query, vector, viewerId, channelIds);
    }

    @Override
    public List<RetrievedChunk> retrieve(String query, float[] queryVector, Long viewerId, List<Long> channelIds) {
        return retrieve(query, queryVector, viewerId, channelIds, null, null);
    }

    @Override
    public List<RetrievedChunk> retrieve(String query, float[] queryVector, Long viewerId, List<Long> channelIds,
                                         Integer topKOverride, Boolean rerankOverride) {
        return retrieveOutcome(query, queryVector, viewerId, channelIds, topKOverride, rerankOverride).chunks();
    }

    @Override
    public RetrievalOutcome retrieveOutcome(String query, float[] queryVector, Long viewerId, List<Long> channelIds,
                                            Integer topKOverride, Boolean rerankOverride) {
        return retrieveOutcome(query, queryVector, viewerId, channelIds, topKOverride, rerankOverride, null);
    }

    @Override
    public RetrievalOutcome retrieveOutcome(String query, float[] queryVector, Long viewerId, List<Long> channelIds,
                                            Integer topKOverride, Boolean rerankOverride, String imageDataUrl) {
        if (tools.disabled("rag_retrieve")) throw BusinessException.forbidden("知识库检索已停用");
        if (!StringUtils.hasText(query) && imageDataUrl == null) return new RetrievalOutcome(List.of(), false, 0, null);
        RagSetting setting = ragSettingService.getSetting();
        int topK = topKOverride != null
                ? Math.max(1, Math.min(topKOverride, 200))
                : Math.max(setting.retrievalTopK(), setting.retrievalTopN());
        int topN = Math.max(1, setting.retrievalTopN());
        var images = visualSearch.search(setting, query, imageDataUrl, viewerId, channelIds, topK);
        var text = textOutcome(query, queryVector, viewerId, channelIds, rerankOverride, setting, topK,
                images.isEmpty() ? topN : topK);
        if (images.isEmpty()) return text;
        var fused = VisualSearchService.fuse(text.chunks(), images, topN, imageDataUrl != null);
        return new RetrievalOutcome(fused, text.rerankUsed(), text.rerankDurationMs(), text.rerankError());
    }

    private RetrievalOutcome textOutcome(String query, float[] queryVector, Long viewerId, List<Long> channelIds,
                                         Boolean rerankOverride, RagSetting setting, int topK, int topN) {
        if (!StringUtils.hasText(query) || queryVector == null || queryVector.length == 0) {
            return new RetrievalOutcome(List.of(), false, 0, null);
        }
        String activeModel = embeddingService.activeModelLabel();
        if (activeModel == null) {
            log.warn("No embedding model configured; vector retrieval skipped");
            return new RetrievalOutcome(List.of(), false, 0, "NO_EMBEDDING_MODEL");
        }
        IngestionSetting ingestion = ingestionSettingService.get();
        String vector = toVector(queryVector);

        StringBuilder sql = new StringBuilder("""
                SELECT dc.id, dc.document_id, dc.chunk_text, dc.chunk_index, dc.page_number,
                       dc.title, dc.author, dc.document_type, dc.s3_path, dc.embedding_model,
                       dc.expiration_time, d.name AS file_name, d.channel_id,
                       c.name AS channel_name, c.slug AS channel_slug, c.owner_type, c.owner_id,
                       c.is_public,
                       1 - (dc.embedding <=> CAST(:vector AS vector)) AS vector_score
                FROM document_chunk dc
                JOIN kb_document d ON d.id = dc.document_id AND d.version = dc.version AND d.status = 'READY'
                JOIN kb_channel c ON c.id = d.channel_id
                WHERE dc.embedding IS NOT NULL
                  AND dc.embedding_status = 'READY'
                  AND dc.embedding_model = :activeModel
                """).append(VisualSearchService.CHANNEL_ACCESS);
        MapSqlParameterSource params = new MapSqlParameterSource();
        params.addValue("vector", vector);
        params.addValue("activeModel", activeModel);
        params.addValue("viewerId", viewerId == null ? -1L : viewerId);
        if (channelIds != null && !channelIds.isEmpty()) {
            sql.append(" AND d.channel_id IN (:channelIds)");
            params.addValue("channelIds", channelIds);
        }
        sql.append(" ORDER BY dc.embedding <=> CAST(:vector AS vector) LIMIT :limit");
        params.addValue("limit", topK);

        List<RetrievedChunk> candidates = new ArrayList<>();
        try {
            transactions.executeWithoutResult(status -> {
                jdbcTemplate.getJdbcTemplate().execute("SET LOCAL hnsw.ef_search = " + ingestion.hnswEfSearch());
                jdbcTemplate.query(sql.toString(), params, rs -> {
                    LocalDateTime expiration = rs.getTimestamp("expiration_time") == null
                            ? null : rs.getTimestamp("expiration_time").toLocalDateTime();
                    boolean expired = expiration != null && expiration.isBefore(LocalDateTime.now());
                    candidates.add(new RetrievedChunk(
                            rs.getLong("id"), rs.getLong("document_id"), rs.getLong("channel_id"),
                            rs.getString("channel_name"), rs.getString("channel_slug"),
                            rs.getString("owner_type"), rs.getLong("owner_id"), rs.getBoolean("is_public"),
                            rs.getString("file_name"), rs.getString("chunk_text"), rs.getInt("chunk_index"),
                            rs.getInt("page_number"), rs.getString("title"), rs.getString("author"),
                            rs.getString("document_type"), rs.getString("s3_path"),
                            rs.getString("embedding_model"), expiration, expired,
                            rs.getDouble("vector_score"), null));
                });
            });
        } catch (Exception ex) {
            log.error("Vector retrieval failed", ex);
            return new RetrievalOutcome(List.of(), false, 0, "VECTOR_RETRIEVAL_FAILED");
        }
        if (candidates.isEmpty()) {
            log.warn("Vector retrieval returned no chunks for viewer {} channels {}", viewerId, channelIds);
            return new RetrievalOutcome(List.of(), false, 0, null);
        }
        boolean rerankOn = rerankOverride != null ? rerankOverride : setting.rerankEnabled();
        if (rerankOn && !tools.disabled("rerank") && setting.getRerankModelId() != null) {
            long started = System.nanoTime();
            try {
                List<RetrievedChunk> reranked = rerank(query, candidates, setting.getRerankModelId(), topN);
                long duration = (System.nanoTime() - started) / 1_000_000;
                if (!reranked.isEmpty()) {
                    return new RetrievalOutcome(reranked, true, duration, null);
                }
                log.warn("Rerank returned no usable scores; using lexical weighting");
                List<RetrievedChunk> degraded = lexicalWeighted(query, candidates, topN);
                return new RetrievalOutcome(degraded, false, duration, "RERANK_EMPTY");
            } catch (Exception ex) {
                long duration = (System.nanoTime() - started) / 1_000_000;
                log.warn("Rerank failed after {} ms: {}", duration, ex.getMessage());
                List<RetrievedChunk> degraded = lexicalWeighted(query, candidates, topN);
                return new RetrievalOutcome(degraded, false, duration,
                        "RERANK_FAILED: " + (ex.getMessage() == null ? ex.getClass().getSimpleName() : ex.getMessage()));
            }
        }
        return new RetrievalOutcome(lexicalWeighted(query, candidates, topN), false, 0, null);
    }

    private List<RetrievedChunk> rerank(String query, List<RetrievedChunk> candidates, Long modelId, int topN) {
        return scoreTexts(query, candidates.stream().map(RetrievedChunk::chunkText).toList(), modelId, topN)
                .stream().map(rank -> {
                    var chunk = candidates.get(rank.index());
                    return chunk.ranked(rank.score(), chunk.visual());
                }).toList();
    }

    @Override
    public List<Rank> rerankTexts(String query, List<String> documents) {
        if (tools.disabled("rerank")) throw BusinessException.forbidden("重排已停用");
        RagSetting setting = ragSettingService.getSetting();
        if (setting.rerankEnabled() && setting.getRerankModelId() != null) {
            try {
                var ranks = scoreTexts(query, documents, setting.getRerankModelId(), documents.size());
                if (!ranks.isEmpty()) return ranks;
            } catch (RuntimeException ex) {
                log.warn("Rerank unavailable, falling back to lexical scores");
            }
        }
        List<String> queryTerms = terms(query);
        List<Rank> ranks = new ArrayList<>();
        for (int i = 0; i < documents.size(); i++) {
            ranks.add(new Rank(i, lexicalScore(queryTerms, documents.get(i))));
        }
        ranks.sort(Comparator.comparingDouble(Rank::score).reversed());
        return ranks;
    }

    private double lexicalScore(List<String> queryTerms, String text) {
        List<String> tokens = terms(text);
        long matches = queryTerms.stream().distinct().filter(tokens::contains).count();
        return queryTerms.isEmpty() ? 0 : (double) matches / queryTerms.size();
    }

    private List<Rank> scoreTexts(String query, List<String> candidates, Long modelId, int topN) {
        try {
            ResolvedModel model = modelConfigService.resolveModel(modelId);
            if ("OLLAMA".equalsIgnoreCase(model.vendor())) {
                return ollamaRerank(query, candidates, model, topN);
            }
            ObjectNode body = client.mapper().createObjectNode();
            body.put("model", model.modelId());
            body.put("query", query);
            ArrayNode documents = body.putArray("documents");
            for (String candidate : candidates) {
                documents.add(candidate);
            }
            body.put("top_n", Math.min(topN, candidates.size()));
            JsonNode response = client.postJson(model.baseUrl(), "/rerank", model.apiKey(), body,
                    java.time.Duration.ofSeconds(60));
            JsonNode results = response.path("results");
            if (!results.isArray() || results.isEmpty()) {
                results = response.path("data");
            }
            if (!results.isArray() || results.isEmpty()) {
                return List.of();
            }
            List<Rank> reranked = new ArrayList<>();
            for (JsonNode item : results) {
                int index = item.path("index").asInt(-1);
                if (index < 0 || index >= candidates.size()) {
                    continue;
                }
                double score = item.path("relevance_score").asDouble(item.path("score").asDouble(0));
                reranked.add(new Rank(index, score));
            }
            return reranked.isEmpty() ? List.of() : reranked.subList(0, Math.min(topN, reranked.size()));
        } catch (Exception ex) {
            throw new IllegalStateException("rerank provider error: " + ex.getMessage(), ex);
        }
    }


    private List<Rank> ollamaRerank(String query, List<String> candidates,
                                             ResolvedModel model, int topN) {
        try {
            ObjectNode body = client.mapper().createObjectNode();
            body.put("model", model.modelId());
            body.put("stream", false);
            body.put("format", "json");
            var messages = body.putArray("messages");
            var system = messages.addObject();
            system.put("role", "system");
            system.put("content", templates.text("rerank"));
            var user = messages.addObject();
            user.put("role", "user");
            StringBuilder prompt = new StringBuilder();
            for (int i = 0; i < candidates.size(); i++) {
                prompt.append("[").append(i).append("] ").append(candidates.get(i)).append("\n");
            }
            user.put("content", templates.render("rerankInput", java.util.Map.of("query", query, "documents", prompt.toString())));
            ObjectNode options = body.putObject("options");
            options.put("temperature", 0);
            String base = model.baseUrl().replaceAll("/v1/?$", "").replaceAll("/+$", "");
            JsonNode response = client.postJson(base, "/api/chat", model.apiKey(), body,
                    java.time.Duration.ofSeconds(120));
            String content = response.path("message").path("content").asText("");
            JsonNode scores = client.mapper().readTree(content);
            if (!scores.isArray()) return List.of();
            List<Rank> reranked = new ArrayList<>();
            for (JsonNode item : scores) {
                int index = item.path("index").asInt(-1);
                if (index < 0 || index >= candidates.size()) continue;
                double score = item.path("score").asDouble(0);
                reranked.add(new Rank(index, score));
            }
            reranked.sort(Comparator.comparingDouble(Rank::score).reversed());
            return reranked.isEmpty() ? List.of() : reranked.subList(0, Math.min(topN, reranked.size()));
        } catch (Exception ex) {
            throw new IllegalStateException("ollama rerank error: " + ex.getMessage(), ex);
        }
    }
    private List<RetrievedChunk> lexicalWeighted(String query, List<RetrievedChunk> candidates, int topN) {
        List<String> queryTerms = terms(query);
        List<RetrievedChunk> scored = new ArrayList<>(candidates.size());
        for (RetrievedChunk candidate : candidates) {
            double lexical = lexicalScore(queryTerms, candidate.chunkText());
            double score = candidate.score() * 0.7 + lexical * 0.3;
            scored.add(candidate.ranked(score, candidate.visual()));
        }
        scored.sort(Comparator.comparingDouble(RetrievedChunk::score).reversed());
        return scored.subList(0, Math.min(topN, scored.size()));
    }

    private List<String> terms(String text) {
        List<String> result = new ArrayList<>();
        if (text == null) {
            return result;
        }
        for (String token : text.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+")) {
            if (!token.isBlank()) {
                result.add(token);
            }
        }
        return result;
    }

    private String toVector(float[] vector) {
        StringBuilder builder = new StringBuilder("[");
        for (int i = 0; i < vector.length; i++) {
            if (i > 0) {
                builder.append(',');
            }
            builder.append(vector[i]);
        }
        return builder.append(']').toString();
    }
}
