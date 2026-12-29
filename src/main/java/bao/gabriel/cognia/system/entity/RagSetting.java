package bao.gabriel.cognia.system.entity;

import bao.gabriel.cognia.common.entity.UpdatedEntity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;

@Data
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
@TableName("sys_rag_setting")
public class RagSetting extends UpdatedEntity {

    public static final long SINGLETON_ID = 1L;

    @TableId(type = IdType.INPUT)
    private Long id;
    private Long chatModelId;
    private Long embeddingModelId;
    private Boolean rerankEnabled;
    private Long rerankModelId;
    private Integer chunkSize;
    private Integer chunkOverlap;
    private Integer retrievalTopK;
    private Integer retrievalTopN;
    private String webSearchEndpoint;
    private String webSearchApiKey;
    private Boolean webSearchEnabled;
    private Boolean allowUserWebSearch;
    private Integer contextCompressionThreshold;
    private String compressionPrompt;
    private Boolean semanticCacheEnabled;
    private Boolean retrievalCacheEnabled;
    private Double semanticCacheThreshold;
    private Integer semanticCacheTtlMinutes;
    private Integer semanticCacheMaxEntries;
    private Integer retrievalCacheTtlMinutes;
    private Integer retrievalCacheMaxEntries;
    private Boolean titleGenerationEnabled;
    private Boolean visualEmbeddingEnabled;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long visualEmbeddingModelId;
    private Boolean visualContextEnabled;
    private Boolean imageEmbeddingEnabled;
    private Long imageCaptionModelId;
    private String imageCaptionPrompt;
    private Long updatedBy;

    public int chunkSize() {
        return chunkSize == null ? 1200 : chunkSize;
    }

    public int chunkOverlap() {
        return chunkOverlap == null ? 120 : chunkOverlap;
    }

    public int retrievalTopK() {
        return retrievalTopK == null ? 20 : retrievalTopK;
    }

    public int retrievalTopN() {
        return retrievalTopN == null ? 5 : retrievalTopN;
    }

    public boolean rerankEnabled() {
        return Boolean.TRUE.equals(rerankEnabled);
    }

    public boolean webSearchEnabled() {
        return !Boolean.FALSE.equals(webSearchEnabled);
    }

    public boolean allowUserWebSearch() {
        return !Boolean.FALSE.equals(allowUserWebSearch);
    }

    public int contextCompressionThreshold() {
        return contextCompressionThreshold == null ? 80 : contextCompressionThreshold;
    }

    public String compressionPrompt() {
        return StringUtils.hasText(compressionPrompt) ? compressionPrompt : DEFAULT_COMPRESSION_PROMPT;
    }

    public boolean semanticCacheEnabled() {
        return !Boolean.FALSE.equals(semanticCacheEnabled);
    }

    public boolean retrievalCacheEnabled() {
        return !Boolean.FALSE.equals(retrievalCacheEnabled);
    }

    public double semanticCacheThreshold() {
        return semanticCacheThreshold == null ? 0.92 : semanticCacheThreshold;
    }

    public int semanticCacheTtlMinutes() {
        return semanticCacheTtlMinutes == null ? 60 : semanticCacheTtlMinutes;
    }

    public int semanticCacheMaxEntries() {
        return semanticCacheMaxEntries == null ? 500 : semanticCacheMaxEntries;
    }

    public int retrievalCacheTtlMinutes() {
        return retrievalCacheTtlMinutes == null ? 1440 : retrievalCacheTtlMinutes;
    }

    public int retrievalCacheMaxEntries() {
        return retrievalCacheMaxEntries == null ? 1000 : retrievalCacheMaxEntries;
    }

    public boolean titleGenerationEnabled() {
        return !Boolean.FALSE.equals(titleGenerationEnabled);
    }

    public boolean visualEmbeddingEnabled() {
        return Boolean.TRUE.equals(visualEmbeddingEnabled) && visualEmbeddingModelId != null;
    }

    public boolean visualContextEnabled() {
        return visualEmbeddingEnabled() && Boolean.TRUE.equals(visualContextEnabled);
    }

    public boolean imageEmbeddingEnabled() {
        return Boolean.TRUE.equals(imageEmbeddingEnabled) && imageCaptionModelId != null;
    }

    public String imageCaptionPrompt() {
        return StringUtils.hasText(imageCaptionPrompt) ? imageCaptionPrompt : DEFAULT_IMAGE_CAPTION_PROMPT;
    }

    public static final String DEFAULT_IMAGE_CAPTION_PROMPT = PromptSetting.DEFAULT_IMAGE_CAPTION_PROMPT;
    public static final String DEFAULT_COMPRESSION_PROMPT = PromptSetting.DEFAULT_COMPRESSION_PROMPT;
}
