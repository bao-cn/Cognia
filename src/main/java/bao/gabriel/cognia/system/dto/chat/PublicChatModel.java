package bao.gabriel.cognia.system.dto.chat;

import java.util.List;

public record PublicChatModel(
        Long id,
        String provider,
        String model,
        String name,
        boolean supportsTools,
        boolean thinking,
        boolean supportsVision,
        String reasoningEffort,
        List<String> reasoningLevels
) {
}
