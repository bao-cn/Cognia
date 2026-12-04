package bao.gabriel.cognia.bot.dto;

import java.time.LocalDateTime;
import java.util.List;

public record BotResponse(
        String id,
        String name,
        String platform,
        String platformLabel,
        boolean securityMode,
        boolean enabled,
        boolean credentialConfigured,
        String callbackUrl,
        List<BotChannelOption> channels,
        LocalDateTime createTime,
        LocalDateTime updateTime
) {
}
