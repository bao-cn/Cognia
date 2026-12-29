package bao.gabriel.cognia.system.dto.chat;

import java.util.List;

public record ConversationSummaryResponse(
        String id,
        String workspaceId,
        String title,
        Long modelId,
        List<Long> channelIds,
        String createTime,
        String updateTime,
        boolean pinned,
        boolean favorited,
        boolean archived
) {
}
