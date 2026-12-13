package bao.gabriel.cognia.system.entity;

import bao.gabriel.cognia.common.entity.CreatedEntity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
@TableName("chat_message")
public class ChatMessage extends CreatedEntity {

    @TableId(type = IdType.AUTO)
    private Long id;
    private Long conversationId;
    private String role;
    private String content;
    private String reasoning;
    private String citationsJson;
    private String attachmentsJson;
    /** Hidden RAG block injected into this user turn; replayed verbatim for prefix-cache stability. */
    private String contextText;
    private String metricsJson;
}
