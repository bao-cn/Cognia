package bao.gabriel.cognia.bot.platform;

/**
 * Platform-neutral inbound group message. Reply routing is kept in the same
 * object because each platform exposes a different reply handle.
 */
public record BotInboundMessage(
        String platform,
        String messageId,
        String userId,
        String userName,
        String text,
        String chatId,
        String sessionWebhook,
        String groupOpenId,
        boolean mentioned
) {
}
