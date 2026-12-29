package bao.gabriel.cognia.system.entity;

import bao.gabriel.cognia.common.entity.BaseEntity;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
@TableName("chat_conversation")
public class ChatConversation extends BaseEntity {

    @TableId(type = IdType.AUTO)
    private Long id;
    private String publicId;
    // Only explicit moves may change the workspace of an existing conversation.
    @TableField(updateStrategy = FieldStrategy.NEVER)
    private String workspaceId;
    private Long userId;
    private String title;
    private Long modelId;
    @TableField(exist = false)
    private boolean firstWorkspaceMessage;
    private String channelIds;
    private Boolean pinned;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private LocalDateTime pinnedTime;
    private Boolean archived;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private LocalDateTime archivedTime;
}
