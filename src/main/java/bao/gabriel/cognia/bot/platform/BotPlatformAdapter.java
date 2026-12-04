package bao.gabriel.cognia.bot.platform;

import bao.gabriel.cognia.bot.entity.Bot;
import com.fasterxml.jackson.databind.JsonNode;

import java.util.Map;

/**
 * Platform boundary: verification/parsing on the way in and message delivery on
 * the way out. Nothing in this interface knows about RAG or channel policy.
 */
public interface BotPlatformAdapter {

    String platform();

    BotWebhookResult receive(Bot bot, JsonNode credentials, String rawBody, Map<String, String> headers);

    void reply(Bot bot, JsonNode credentials, BotInboundMessage message, String text);
}
