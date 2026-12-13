package bao.gabriel.cognia.system.entity;

import bao.gabriel.cognia.common.entity.BaseEntity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * Preset scheduled task configuration. Rows are seeded by Flyway baseline; the
 * console may tune parameters but never creates or deletes task types.
 */
@Data
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
@TableName("sys_scheduled_task")
public class ScheduledTask extends BaseEntity {

    @TableId(type = IdType.AUTO)
    private Long id;

    private String code;
    private String name;
    private String description;
    private Boolean enabled;
    private String cronExpression;
    private Integer thresholdMinutes;
    private Integer retentionDays;
    private Integer olderThanHours;
    private Integer batchSize;
    private LocalDateTime lastRunAt;
    private String lastStatus;
    private String lastMessage;
    private Integer lastDurationMs;
    private Long updatedBy;
}
