package bao.gabriel.cognia.common.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableLogic;
import lombok.Data;
import lombok.EqualsAndHashCode;

/** Audit columns plus the PostgreSQL boolean soft-delete flag. */
@Data
@EqualsAndHashCode(callSuper = true)
public abstract class SoftDeleteEntity extends BaseEntity {

    @TableLogic(value = "false", delval = "true")
    @TableField(select = false)
    private Boolean isDeleted;
}
