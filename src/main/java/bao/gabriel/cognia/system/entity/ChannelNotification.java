package bao.gabriel.cognia.system.entity;

import bao.gabriel.cognia.common.entity.CreatedEntity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.time.LocalDate;
import java.time.LocalDateTime;

@Data
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
@TableName("kb_channel_notification")
public class ChannelNotification extends CreatedEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long channelId;

    private Long senderId;

    private String title;

    private String content;

    private LocalDate notifiedDate;
}
