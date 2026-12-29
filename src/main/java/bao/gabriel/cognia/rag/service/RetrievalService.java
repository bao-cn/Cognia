package bao.gabriel.cognia.rag.service;

import bao.gabriel.cognia.rag.dto.RetrievedChunk;
import bao.gabriel.cognia.rag.dto.RetrievalOutcome;

import java.util.List;

public interface RetrievalService {

    record Rank(int index, double score) {}

    List<Rank> rerankTexts(String query, List<String> documents);

    List<RetrievedChunk> retrieve(String query, Long viewerId, List<Long> channelIds);

    /**
     * Retrieval with a precomputed query embedding. Lets the chat pipeline embed
     * the query once and reuse the vector for the semantic cache and retrieval.
     */
    List<RetrievedChunk> retrieve(String query, float[] queryVector, Long viewerId, List<Long> channelIds);

    /**
     * Retrieval with dev-mode overrides. {@code topKOverride} replaces the
     * configured candidate count and {@code rerankOverride} forces the rerank
     * stage on or off for a single comparison run.
     */
    List<RetrievedChunk> retrieve(String query, float[] queryVector, Long viewerId, List<Long> channelIds,
                                  Integer topKOverride, Boolean rerankOverride);

    /** Same as the six-argument retrieve, but reports whether rerank really ran. */
    RetrievalOutcome retrieveOutcome(String query, float[] queryVector, Long viewerId, List<Long> channelIds,
                                     Integer topKOverride, Boolean rerankOverride);

    RetrievalOutcome retrieveOutcome(String query, float[] queryVector, Long viewerId, List<Long> channelIds,
                                     Integer topKOverride, Boolean rerankOverride, String imageDataUrl);
}
