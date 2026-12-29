package bao.gabriel.cognia.system.dto.prompt;

import jakarta.validation.constraints.Size;

public record UpdatePromptSettingRequest(
        @Size(max = 8000) String systemPrompt,
        @Size(max = 8000) String ragPrompt,
        @Size(max = 8000) String expiredPrompt,
        @Size(max = 8000) String toolPrompt,
        @Size(max = 3000) String agentPlanPrompt,
        @Size(max = 3000) String agentAnswerPrompt,
        @Size(max = 8000) String botSystemPrompt,
        @Size(max = 8000) String compressionPrompt,
        @Size(max = 8000) String imageCaptionPrompt,
        @Size(max = 100) java.util.Map<String, @Size(max = 8000) String> templates
) {
}
