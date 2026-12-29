package bao.gabriel.cognia.system.dto.chat;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

public record ChatRequest(
        Long modelId,
        @NotEmpty @Size(max = 100) List<ChatMessageRequest> messages,
        List<Long> channelIds,
        String effort,
        Boolean thinking,
        String conversationId,
        @Size(max = 36) String workspaceId,
        Boolean webSearch,
        Boolean temporary,
        @Size(max = 6) List<ChatAttachmentRequest> attachments,
        Boolean regenerate,
        Integer editMessageIndex,
        /** Admin-only dev mode: record the full chain trace for this request. */
        Boolean debug,
        /** Dev shortcut: override top_k for this request. */
        @Min(1) @Max(100) Integer debugTopK,
        /** Dev shortcut: temporarily disable rerank for this request. */
        Boolean debugRerankEnabled,
        /** Dev shortcut: temporarily disable tool calling for this request. */
        Boolean debugToolsEnabled,
        @jakarta.validation.constraints.Positive Long skillId,
        @Size(max = 100) List<@jakarta.validation.constraints.NotNull @jakarta.validation.Valid SkillReference> skillRefs,
        @Size(max = 48000) String supplementalContext,
        @Min(1) @Max(32000) Integer outputLimit,
        Boolean allowContextSummary,
        Boolean jsonOutput,
        @jakarta.validation.Valid PlanningUsage planning,
        @jakarta.validation.Valid TurnHistory execution
) {
    // A response-format preference only. It cannot enable a tool or run an agent.
    public boolean requiresJson() {
        return Boolean.TRUE.equals(jsonOutput) && Boolean.TRUE.equals(temporary)
                && Boolean.FALSE.equals(debugToolsEnabled) && outputLimit != null;
    }

    /** Desktop counters for this message only. Never used for quotas or server analytics. */
    public record PlanningUsage(@Min(0) int promptTokens, @Min(0) int completionTokens,
                                @Min(0) int cacheHitTokens, boolean cacheKnown, boolean estimated,
                                @Min(0) int summaryTokens, @Min(0) int llmRounds, @Min(0) int toolSteps,
                                @Min(0) long modelMs, @Min(0) long toolMs) {}
}
