package bao.gabriel.cognia.system.entity;

import bao.gabriel.cognia.common.entity.CreatedEntity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.UUID;

@Data
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
@TableName("document_chunk")
public class DocumentChunk extends CreatedEntity {

    @TableId(type = IdType.AUTO)
    private Long id;
    private Long documentId;
    private UUID chunkId;
    private Integer chunkIndex;
    private String chunkText;
    private String chunkTextHash;
    private String embeddingModel;
    private String embeddingStatus;
    private String embedding;
    private Integer pageNumber;
    private String title;
    private String author;
    private String documentType;
    private String s3Path;
    private LocalDateTime expirationTime;
    private Integer version;
    private String metadata;
}
