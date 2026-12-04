package bao.gabriel.cognia.bot.dto;

import java.time.LocalDateTime;

public record BotUserBindingResponse(
        Long id,
        String platformUserId,
        Long userId,
        String username,
        String nickname,
        LocalDateTime createTime
) {
}
