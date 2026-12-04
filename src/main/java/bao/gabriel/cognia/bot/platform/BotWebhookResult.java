package bao.gabriel.cognia.bot.platform;

/**
 * A webhook may either be a challenge/ack that needs a synchronous response or
 * a message that is dispatched asynchronously.
 */
public record BotWebhookResult(Object responseBody, BotInboundMessage message) {

    public static BotWebhookResult ack(Object body) {
        return new BotWebhookResult(body, null);
    }

    public static BotWebhookResult message(BotInboundMessage message) {
        return new BotWebhookResult(null, message);
    }
}
