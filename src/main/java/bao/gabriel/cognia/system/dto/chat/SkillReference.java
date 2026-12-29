package bao.gabriel.cognia.system.dto.chat;

import jakarta.validation.constraints.*;

/** Offsets refer to the visible /name in the user message, in UTF-16 units. */
public record SkillReference(
        @NotNull @Pattern(regexp = "[1-9][0-9]{0,18}|local-[a-f0-9]{64}") String id,
        @NotBlank @Size(max = 80) String name,
        @Min(0) int start,
        @Size(max = 12000) String localInstructions
) {}
