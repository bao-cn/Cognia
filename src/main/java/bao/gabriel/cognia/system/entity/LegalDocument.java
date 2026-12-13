package bao.gabriel.cognia.system.entity;

import bao.gabriel.cognia.common.entity.BaseEntity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * Published privacy policy / terms of service. Rows are immutable once
 * published; administrators publish a new semantic version instead of editing
 * an existing one.
 */
@Data
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
@TableName("sys_legal_document")
public class LegalDocument extends BaseEntity {

    public static final String TYPE_PRIVACY = "PRIVACY";
    public static final String TYPE_TERMS = "TERMS";
    public static final String TYPE_OPEN_SOURCE = "OPEN_SOURCE";

    @TableId(type = IdType.ASSIGN_ID)
    private Long id;

    private String docType;

    private String title;

    private String content;

    private String version;

    private LocalDateTime publishedAt;

    private Long updatedBy;

}
