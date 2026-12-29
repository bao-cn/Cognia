package bao.gabriel.cognia.system.entity;

import bao.gabriel.cognia.common.entity.UpdatedEntity;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.util.List;
import bao.gabriel.cognia.system.dto.tool.AgentSettings;

/**
 * Built-in tool configuration. Credentials for the web search provider live
 * here instead of the retrieval settings: they configure a tool, not a
 * retrieval parameter.
 */
@Data
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
@TableName("sys_tool_setting")
public class ToolSetting extends UpdatedEntity {

    public static final long SINGLETON_ID = 1L;

    @TableId(type = IdType.INPUT)
    private Long id;
    private Boolean webSearchEnabled;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String webSearchEndpoint;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String webSearchApiKey;
    private Boolean webFetchEnabled;
    private Integer maxResults;
    private Long updatedBy;
    private String disabledTools;
    private Integer agentMaxSteps = 0;
    private Integer agentMaxTools = 0;
    private Integer agentMaxPerTool = 0;
    private Integer agentResultChars = 16000;
    private Integer agentTokenBudget = 256000;
    private Integer agentMaxOutputTokens = 4096;
    private Integer agentMaxRetries = 2;
    private Boolean agentShowCounts = true;
    private String agentPermissionCeiling = "full";

    public AgentSettings agentSettings() {
        return new AgentSettings(agentMaxSteps, agentMaxTools, agentMaxPerTool, agentResultChars,
                agentTokenBudget, agentMaxOutputTokens, agentMaxRetries, agentShowCounts, agentPermissionCeiling);
    }

    public void applyAgentSettings(AgentSettings agent) {
        agentMaxSteps = agent.maxSteps();
        agentMaxTools = agent.maxTools();
        agentMaxPerTool = agent.maxPerTool();
        agentResultChars = agent.resultChars();
        agentTokenBudget = agent.tokenBudget();
        agentMaxOutputTokens = agent.maxOutputTokens();
        agentMaxRetries = agent.maxRetries();
        agentShowCounts = agent.showCounts();
        agentPermissionCeiling = agent.permissionCeiling();
    }

    public static final List<String> NATIVE_TOOLS = List.of("read_file", "write_file", "edit_file",
            "list_directory", "list_files", "file_info", "make_directory", "search_text", "run_command", "calculate",
            "office_read", "office_edit", "office_create", "office_convert", "mcp_list", "mcp_call");
    public static final List<String> MEMORY_TOOLS = List.of("memory_search", "memory_append", "memory_edit");

    public List<String> disabledNames() {
        return disabledTools == null || disabledTools.isBlank() ? List.of() : List.of(disabledTools.split(","));
    }

    public List<String> allowedNativeTools() {
        var disabled = disabledNames();
        return NATIVE_TOOLS.stream().filter(name -> !disabled.contains(name)).toList();
    }

    public boolean webSearchEnabled() {
        return Boolean.TRUE.equals(webSearchEnabled);
    }

    public boolean webFetchEnabled() {
        return !Boolean.FALSE.equals(webFetchEnabled);
    }

    /** Search only works with a configured endpoint; no implicit fallback. */
    public boolean webSearchUsable() {
        return webSearchEnabled() && webSearchEndpoint != null && !webSearchEndpoint.isBlank();
    }

    public int maxResultsOr(int fallback) {
        return maxResults == null || maxResults < 1 ? fallback : Math.min(10, maxResults);
    }
}
