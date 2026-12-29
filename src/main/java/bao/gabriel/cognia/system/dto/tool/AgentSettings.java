package bao.gabriel.cognia.system.dto.tool;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/** Per user turn. Zero disables only that counter, never permission checks. */
public record AgentSettings(
        @NotNull @Min(0) @Max(10000) Integer maxSteps,
        @NotNull @Min(0) @Max(10000) Integer maxTools,
        @NotNull @Min(0) @Max(10000) Integer maxPerTool,
        @NotNull @Min(6000) @Max(32000) Integer resultChars,
        @NotNull @Min(0) @Max(10000000) Integer tokenBudget,
        @NotNull @Min(256) @Max(32000) Integer maxOutputTokens,
        @NotNull @Min(0) @Max(5) Integer maxRetries,
        @NotNull Boolean showCounts,
        @NotNull @Pattern(regexp = "ask|auto|full") String permissionCeiling
) {
    @com.fasterxml.jackson.annotation.JsonIgnore
    @jakarta.validation.constraints.AssertTrue(message = "规划预算须为 0 或至少 4096 tokens")
    public boolean isBudgetValid() {
        return tokenBudget == null || tokenBudget == 0 || tokenBudget >= 4096;
    }
}
