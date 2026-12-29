package bao.gabriel.cognia.rag.service;

import bao.gabriel.cognia.system.service.ModelConfigService.ResolvedModel;
import bao.gabriel.cognia.system.service.MetricEventService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** Writes the per-request QA metric without coupling ChatService to MetricEventService. */
@Component
@RequiredArgsConstructor
public class ChatMetricsRecorder {

    private final MetricEventService metricEventService;

    public void record(Long userId, long channelId, Long conversationId, ResolvedModel model,
                       String status, String errorType, String errorCode, String traceId, long durationMs,
                       boolean retrievalUsed, boolean retrievalHit, boolean rerankUsed,
                       int citationCount, int llmRounds, boolean refused,
                       int inputTokens, int outputTokens, int retrievalTokens,
                       int retrievalMs, int rerankTotalMs,
                       int cacheHitTokens, int cacheMissTokens) {
        metricEventService.recordQa(userId, channelId, conversationId,
                model == null ? null : model.id(),
                model == null ? null : model.modelId(),
                status, errorType, errorCode, traceId, durationMs,
                retrievalUsed, retrievalHit, rerankUsed, citationCount, llmRounds, refused,
                inputTokens, outputTokens, retrievalTokens, retrievalMs, rerankTotalMs,
                cacheHitTokens, cacheMissTokens);
    }
}
