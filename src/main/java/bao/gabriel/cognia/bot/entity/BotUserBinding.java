package bao.gabriel.cognia.bot.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * Maps an external platform identity to a Cognia account. Required only when a
 * bot runs in security mode.
 */
@Data
@NoArgsConstructor
@TableName("sys_bot_user_binding")
public class BotUserBinding {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long botId;
    private String platformUserId;
    private Long userId;
    private LocalDateTime createTime;
}
