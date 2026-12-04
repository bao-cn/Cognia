package bao.gabriel.cognia.bot.dto;

public record BotChannelOption(
        Long id,
        String name,
        String slug,
        String ownerType,
        Long ownerId,
        String ownerName,
        String ownerSlug,
        boolean isPublic,
        boolean subscribed,
        String url
) {
}
