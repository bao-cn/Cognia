package bao.gabriel.cognia.system.dto.model;

import java.util.List;

public record PublicModelResponse(
        Long id,
        Long providerId,
        String providerName,
        String modelId,
        String displayName,
        String modelType,
        boolean supportsTools,
        boolean thinkingEnabled,
        boolean supportsVision,
        String reasoningEffort,
        List<String> reasoningLevels
) {
}
