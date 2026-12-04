package bao.gabriel.cognia.bot.dto;

import jakarta.validation.constraints.NotNull;

public record BotEnabledRequest(@NotNull Boolean enabled) {
}
