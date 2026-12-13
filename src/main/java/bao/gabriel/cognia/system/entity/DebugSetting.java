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
@TableName("sys_debug_setting")
public class DebugSetting extends CreatedEntity {
    public static final long SINGLETON_ID = 1L;

    @TableId(type = IdType.INPUT)
    private Long id;
    private Boolean enabled;
    private String hardcodedUsername;
    private Long updatedBy;
    private LocalDateTime updatedAt;

    public boolean enabled() {
        return Boolean.TRUE.equals(enabled);
    }

    public String username() {
        return hardcodedUsername == null || hardcodedUsername.isBlank() ? "admin" : hardcodedUsername;
    }
}
