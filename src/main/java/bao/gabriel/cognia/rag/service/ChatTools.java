package bao.gabriel.cognia.rag.service;

import bao.gabriel.cognia.system.service.PromptTemplates;
import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.entity.RagSetting;
import bao.gabriel.cognia.system.service.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import jakarta.validation.constraints.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

/** Stateless tools. No server-side planner, continuation token or native action endpoint. */
@Service
@RequiredArgsConstructor
public class ChatTools {
    @org.springframework.beans.factory.annotation.Autowired
    private PromptTemplates templates = PromptTemplates.defaults();

    private final RetrievalService retrieval;
    private final ChannelService channels;
    private final ToolSettingService settings;
    private final RagSettingService rag;
    private final WebToolService web;
    private final ModelConfigService models;
    private final ObjectMapper mapper = new ObjectMapper();

    public record Scope(Long modelId, @Size(max = 100) List<@NotNull @Positive Long> channelIds, Boolean webSearch) {}
    public record Arguments(@Size(max = 2000) String query, @Size(max = 4096) String url,
                            @Size(max = 20) List<@NotBlank @Size(max = 2000) String> documents,
                            @Min(1) @Max(10) Integer max_results) {}
    public record WebAccess(boolean search, boolean fetch) {}

    public boolean retrievalDisabled() {
        return settings.disabled("rag_retrieve");
    }

    public WebAccess webAccess(RagSetting setting, List<Long> ids, Boolean enabled) {
        boolean allowed = !(setting.allowUserWebSearch() && Boolean.FALSE.equals(enabled))
                && (ids == null || ids.stream().allMatch(channels::webSearchEnabled));
        return new WebAccess(allowed && setting.webSearchEnabled() && settings.webSearchUsable(),
                allowed && settings.webFetchEnabled());
    }

    public ArrayNode definitions(Scope scope) {
        WebAccess access = webAccess(rag.getSetting(), scope.channelIds(), scope.webSearch());
        var result = web.toolDefinitions(access.search(), access.fetch());
        if (!retrievalDisabled() && scope.channelIds() != null && !scope.channelIds().isEmpty()) {
            add(result, "rag_retrieve", templates.text("rag_retrieve"), false);
        }
        if (!settings.disabled("rerank")) add(result, "rerank", templates.text("rankTool"), true);
        return result;
    }

    private void add(ArrayNode tools, String name, String description, boolean rank) {
        var fn = tools.addObject().put("type", "function").putObject("function");
        fn.put("name", name).put("description", description);
        var params = fn.putObject("parameters").put("type", "object");
        var props = params.putObject("properties");
        props.putObject("query").put("type", "string").put("maxLength", 2000);
        var required = params.putArray("required").add("query");
        if (rank) {
            props.putObject("documents").put("type", "array").put("maxItems", 20)
                    .putObject("items").put("type", "string").put("maxLength", 2000);
            required.add("documents");
        }
    }

    private boolean available(String name, Scope scope) {
        for (var tool : definitions(scope)) {
            if (name.equals(tool.path("function").path("name").asText())) return true;
        }
        return false;
    }

    public String execute(String name, Scope scope, Arguments args, Long viewer) throws Exception {
        if (!available(name, scope)) {
            throw BusinessException.forbidden("当前工具未开放");
        }
        if (!"web_fetch".equals(name) && (args.query() == null || args.query().isBlank())) {
            throw BusinessException.badRequest("缺少查询文本");
        }
        return switch (name) {
            case "web_search" -> web.webSearch(args.query(), args.max_results() == null ? 5 : args.max_results(),
                    models.resolveChat(scope.modelId()).apiKey());
            case "web_fetch" -> web.webFetch(args.url());
            case "rag_retrieve" -> mapper.writeValueAsString(retrieval.retrieve(args.query(), viewer, scope.channelIds())
                    .stream().limit(10).map(c -> Map.of("channel", String.valueOf(c.channelName()),
                            "file", String.valueOf(c.fileName()), "page", String.valueOf(c.pageNumber()),
                            "expired", c.expired(), "text", String.valueOf(c.chunkText()))).toList());
            case "rerank" -> {
                if (args.documents() == null || args.documents().isEmpty()) {
                    throw BusinessException.badRequest("缺少待重排文本");
                }
                yield mapper.writeValueAsString(retrieval.rerankTexts(args.query(), args.documents()));
            }
            default -> throw BusinessException.badRequest("未知工具");
        };
    }
}
