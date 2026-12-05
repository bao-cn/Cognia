package bao.gabriel.cognia.bot.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * A user-owned chat-bot instance connected to an external group platform.
 * Credentials are stored as an AES-GCM encrypted JSON object.
 */
@Data
@NoArgsConstructor
@TableName("sys_bot")
public class Bot {

    @TableId(type = IdType.ASSIGN_ID)
    private Long id;

    private Long ownerId;
    private String name;
    private String platform;
    private String callbackToken;
    private String credentials;
    private String systemPrompt;
    private Boolean securityMode;
    private Boolean enabled;
    private LocalDateTime createTime;
    private LocalDateTime updateTime;

    public boolean enabled() {
        return Boolean.TRUE.equals(enabled);
    }

    public boolean securityMode() {
        return Boolean.TRUE.equals(securityMode);
    }
}
