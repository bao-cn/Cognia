package bao.gabriel.cognia.bot.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@NoArgsConstructor
@TableName("sys_bot_channel")
public class BotChannel {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long botId;
    private Long channelId;
    private LocalDateTime createTime;
}
