package bao.gabriel.cognia.bot.dto;

import jakarta.validation.constraints.NotBlank;

public record CreateBotBindingRequest(
        @NotBlank String platformUserId,
        @NotBlank String username
) {
}
