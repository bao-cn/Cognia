package bao.gabriel.cognia.system.entity;

import bao.gabriel.cognia.common.entity.SoftDeleteEntity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * A Cognia team. Every knowledge space belongs to a team; there are no
 * personal channels, so even a single-user workspace is a team with one member.
 */
@Data
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
@TableName("sys_team")
public class Team extends SoftDeleteEntity {

    @TableId(type = IdType.ASSIGN_ID)
    private Long id;

    private LocalDateTime deletedAt;

    /**
     * Set by the deleted-owner cleanup task after kb/avatar objects are gone.
     */
    private LocalDateTime filesCleanedAt;

    private String name;

    private String slug;

    private String description;

    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String logoUrl;

    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String readme;

    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String customLinks;

    private Boolean joinRequestsEnabled;

    private String defaultMemberRole;

    private Long ownerId;

}
