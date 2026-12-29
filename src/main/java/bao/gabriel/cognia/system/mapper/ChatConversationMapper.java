package bao.gabriel.cognia.system.mapper;

import bao.gabriel.cognia.system.dto.chat.WorkspaceConversationPreview;
import bao.gabriel.cognia.system.entity.ChatConversation;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface ChatConversationMapper extends BaseMapper<ChatConversation> {
    // Keep the same order and action state in previews and expanded lists.
    @Select("""
            SELECT public_id AS id, workspace_id, title, has_more AS more, pinned,
                   EXISTS (SELECT 1 FROM sys_favorite f WHERE f.user_id = #{userId}
                           AND f.item_type = 'CONVERSATION' AND f.conversation_id = ranked.id) AS favorited
            FROM (
                SELECT id, public_id, workspace_id, title, pinned, row_number() OVER recent AS pos,
                       lead(id, 3) OVER recent IS NOT NULL AS has_more
                FROM chat_conversation
                WHERE user_id = #{userId} AND archived = false
                  AND EXISTS (SELECT 1 FROM chat_message m WHERE m.conversation_id = chat_conversation.id AND m.role = 'user')
                WINDOW recent AS (PARTITION BY workspace_id ORDER BY pinned DESC, pinned_time DESC, update_time DESC, id DESC)
            ) ranked
            WHERE pos <= 3
            ORDER BY workspace_id, pos
            """)
    List<WorkspaceConversationPreview> workspacePreviews(@Param("userId") Long userId);
}
