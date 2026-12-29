package bao.gabriel.cognia.system.dto.prompt;

public record PromptSettingResponse(
        String systemPrompt,
        String ragPrompt,
        String expiredPrompt,
        String toolPrompt,
        String agentPlanPrompt,
        String agentAnswerPrompt,
        String botSystemPrompt,
        String compressionPrompt,
        String imageCaptionPrompt,
        java.util.Map<String, String> templates,
        String updatedAt
) {
}
