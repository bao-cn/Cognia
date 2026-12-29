package bao.gabriel.cognia.system.dto.chat;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;

/** Display-only desktop history. Never interpreted as tool invocations or model instructions. */
public record TurnHistory(
        @NotNull @Positive Long userMessageId,
        @Positive long started, @Min(0) @Max(31536000000L) long end,
        @Size(max = 300) String notice,
        @NotNull @Size(max = 512) List<@NotNull @Valid Entry> events) {
    public record Entry(
            @NotNull @Pattern(regexp = "context|tool|model|approval") String kind,
            @NotBlank @Size(max = 150) String name,
            @Min(0) int round, @Min(0) long start, @Min(0) long end,
            @NotNull @Pattern(regexp = "done|failed|stopped|denied|skipped") String status,
            @Size(max = 300) String source, @Size(max = 4096) String input,
            @Size(max = 8192) String result, @Size(max = 80) String title) {}

    @com.fasterxml.jackson.annotation.JsonIgnore
    @AssertTrue
    public boolean isBounded() {
        if (events == null) return false;
        int chars = 0;
        for (Entry e : events) {
            if (e == null || e.end < e.start || e.end > end) return false;
            if (e.input != null) chars += e.input.length();
            if (e.result != null) chars += e.result.length();
        }
        return chars <= 131072;
    }

    /** The final model call starts after the desktop has sent its planning history. */
    public TurnHistory withAnswer(long modelMs) {
        var completed = new java.util.ArrayList<>(events);
        int round = completed.isEmpty() ? 1 : completed.getLast().round();
        long finished = end + modelMs;
        completed.add(new Entry("model", "生成回答", round, end, finished, "done", "Agent", null, null, null));
        return new TurnHistory(userMessageId, started, finished, notice, completed);
    }

    public record Interrupted(@NotNull @Valid TurnHistory execution, @Valid ChatRequest.PlanningUsage planning,
                              @NotBlank @Size(max = 128000) String content) {}
}
