package bao.gabriel.cognia.system.dto.rag;

public record RagSettingResponse(
        Long chatModelId,
        Long embeddingModelId,
        boolean rerankEnabled,
        Long rerankModelId,
        int chunkSize,
        int chunkOverlap,
        int retrievalTopK,
        int retrievalTopN,
        String updatedAt,
        boolean webSearchEnabled,
        boolean allowUserWebSearch,
        int contextCompressionThreshold,
        boolean semanticCacheEnabled,
        boolean retrievalCacheEnabled,
        double semanticCacheThreshold,
        int semanticCacheTtlMinutes,
        int semanticCacheMaxEntries,
        int retrievalCacheTtlMinutes,
        int retrievalCacheMaxEntries,
        boolean titleGenerationEnabled,
        boolean visualEmbeddingEnabled,
        Long visualEmbeddingModelId,
        boolean visualContextEnabled,
        boolean imageEmbeddingEnabled,
        Long imageCaptionModelId,
        String imageCaptionPrompt
) {
}
