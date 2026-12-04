package bao.gabriel.cognia.bot.service;

import java.util.List;
import java.util.Set;

/**
 * The immutable channel scope of one bot request. Retrieval always receives
 * {@link #channelIds()} and responses are filtered against {@link #allowed()}.
 */
public record BotScope(Long viewerId, List<Long> channelIds, Set<Long> allowed, String denyReason) {

    public static BotScope of(Long viewerId, List<Long> channelIds) {
        return new BotScope(viewerId, List.copyOf(channelIds), Set.copyOf(channelIds), null);
    }

    public static BotScope denied(String reason) {
        return new BotScope(null, List.of(), Set.of(), reason);
    }

    public boolean empty() {
        return channelIds.isEmpty();
    }

    public boolean allows(Long channelId) {
        return channelId != null && allowed.contains(channelId);
    }
}
