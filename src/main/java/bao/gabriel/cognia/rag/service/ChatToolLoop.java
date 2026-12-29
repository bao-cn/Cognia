package bao.gabriel.cognia.rag.service;

import bao.gabriel.cognia.system.service.PromptTemplates;
import bao.gabriel.cognia.rag.dto.CitationSource;
import bao.gabriel.cognia.rag.service.trace.TraceRecorder;
import bao.gabriel.cognia.system.service.ModelConfigService.ResolvedModel;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;


/**
 * Runs the bounded tool-calling loop and owns all mutable state required by that loop.
 * The chat service supplies the model round callback and handles persistence/metrics.
 */
@Component
@RequiredArgsConstructor
public class ChatToolLoop {
    @org.springframework.beans.factory.annotation.Autowired
    private PromptTemplates templates = PromptTemplates.defaults();


    private static final int MAX_TOOL_ROUNDS = 1;
    private final ObjectMapper mapper = new ObjectMapper();
    private final WebToolService webToolService;
    private final ChatEventFactory eventFactory;

    @FunctionalInterface
    public interface Completion {
        StreamOutcome stream(ResolvedModel model, ArrayNode messages, String effort, SseEmitter emitter,
                             boolean includeTools, boolean webSearchTool, boolean webFetchTool,
                             TraceRecorder trace) throws Exception;
    }

    public record Context(ResolvedModel model, ArrayNode messages, String effort, SseEmitter emitter,
                          boolean toolsAvailable, boolean webSearchTool, boolean webFetchTool,
                          TraceRecorder trace, List<CitationSource> sources, ChatUsage usage,
                          Completion completion) {}

    public record Result(String answer, String reasoning, List<CitationSource> sources, boolean truncated) {}

    public record StreamOutcome(String content, String reasoning, ArrayNode toolCalls,
                                Integer promptTokens, Integer completionTokens,
                                Integer promptCacheHitTokens, Integer promptCacheMissTokens) {}

    public Result run(Context context) throws Exception {
        StringBuilder answer = new StringBuilder();
        StringBuilder reasoning = new StringBuilder();
        List<CitationSource> sources = context.sources() == null ? new ArrayList<>() : new ArrayList<>(context.sources());
        boolean truncated = false;

        for (int round = 0; round <= MAX_TOOL_ROUNDS; round++) {
            boolean includeTools = context.toolsAvailable() && round < MAX_TOOL_ROUNDS;
            if (round == MAX_TOOL_ROUNDS && context.toolsAvailable()) {
                ObjectNode finalInstruction = context.messages().addObject();
                finalInstruction.put("role", "system");
                finalInstruction.put("content",
                        templates.text("finishTools"));
            }
            long llmStart = System.nanoTime();
            context.usage().beginModel(llmStart);
            StreamOutcome outcome = context.completion().stream(context.model(), context.messages(),
                    context.effort(), context.emitter(), includeTools, context.webSearchTool(),
                    context.webFetchTool(), context.trace());
            context.usage().add(outcome, context.messages(), System.nanoTime() - llmStart);
            if (context.trace() != null) {
                context.trace().stage("llm.round" + round, llmStart, "SUCCESS");
                context.trace().put("llm", "usage", java.util.Map.of(
                        "promptTokens", outcome.promptTokens() == null ? 0 : outcome.promptTokens(),
                        "completionTokens", outcome.completionTokens() == null ? 0 : outcome.completionTokens(),
                        "promptCacheHitTokens", outcome.promptCacheHitTokens() == null ? 0 : outcome.promptCacheHitTokens(),
                        "promptCacheMissTokens", outcome.promptCacheMissTokens() == null ? 0 : outcome.promptCacheMissTokens()));
            }
            reasoning.append(outcome.reasoning());
            if (outcome.toolCalls().isEmpty()) {
                answer.append(outcome.content());
                break;
            }
            if (!includeTools) {
                truncated = true;
                break;
            }
            ObjectNode assistant = context.messages().addObject();
            assistant.put("role", "assistant");
            assistant.put("content", outcome.content());
            // Ordinary chat may use one basic web action, even if the provider emits a batch.
            ArrayNode singleCall = mapper.createArrayNode().add(outcome.toolCalls().get(0));
            assistant.set("tool_calls", singleCall);
            for (JsonNode call : singleCall) {
                String id = call.path("id").asText();
                String name = call.path("function").path("name").asText();
                String arguments = call.path("function").path("arguments").asText("{}");
                if (!(context.webSearchTool() && "web_search".equals(name))
                        && !(context.webFetchTool() && "web_fetch".equals(name))) {
                    truncated = true;
                    break;
                }
                eventFactory.send(context.emitter(), eventFactory.event("tool")
                        .put("id", id).put("name", name).put("status", "running").put("arguments", arguments));
                long toolStart = System.nanoTime();
                String output;
                String toolError = null;
                try {
                    output = webToolService.execute(name, arguments, context.model().apiKey());
                } catch (Exception ex) {
                    toolError = ex.getMessage();
                    output = "工具执行失败：" + ex.getMessage();
                }
                context.usage().addTool(System.nanoTime() - toolStart);
                if (context.trace() != null) {
                    traceTool(context.trace(), round, name, id, arguments, output, toolError, toolStart,
                            (System.nanoTime() - toolStart) / 1_000_000);
                }
                List<CitationSource> webSources = webCitations(name, output, sources.size() + 1);
                if (!webSources.isEmpty()) {
                    sources.addAll(webSources);
                    eventFactory.send(context.emitter(), eventFactory.citationsEvent(sources));
                    output = "Web search results. If you use one, cite it with its bracketed index:\n"
                            + webSourceLabels(webSources) + "\n\n" + output;
                }
                ObjectNode toolMessage = context.messages().addObject();
                toolMessage.put("role", "tool");
                toolMessage.put("tool_call_id", id);
                toolMessage.put("content", truncate(output, 12000));
                eventFactory.send(context.emitter(), eventFactory.event("tool").put("id", id).put("name", name)
                        .put("status", "done").put("output", truncate(output, 6000)));
            }
            if (truncated) break;
        }
        return new Result(answer.toString(), reasoning.toString(), sources, truncated);
    }

    private void traceTool(TraceRecorder trace, int round, String name, String id, String arguments,
                           String output, String error, long toolStart, long durationMs) {
        ObjectNode tools = trace.section("tools");
        ArrayNode calls = tools.get("calls") instanceof ArrayNode array ? array : tools.putArray("calls");
        ObjectNode call = calls.addObject();
        call.put("round", round);
        call.put("id", id);
        call.put("name", name);
        call.put("arguments", truncate(arguments, 2000));
        boolean valid = true;
        try {
            mapper.readTree(arguments == null || arguments.isBlank() ? "{}" : arguments);
        } catch (Exception ex) {
            valid = false;
        }
        call.put("argumentsValid", valid);
        call.put("startMs", trace.relativeMillis(toolStart));
        call.put("durationMs", durationMs);
        call.put("output", truncate(output, 4000));
        call.put("error", error);
        tools.put("count", calls.size());
    }

    private List<CitationSource> webCitations(String tool, String output, int startIndex) {
        List<CitationSource> result = new ArrayList<>();
        if (!StringUtils.hasText(output) || output.startsWith("工具执行失败") || output.startsWith("搜索失败")
                || output.startsWith("抓取失败") || output.startsWith("搜索关键词为空")) {
            return result;
        }
        LinkedHashMap<String, CitationSource> unique = new LinkedHashMap<>();
        int index = startIndex;
        if ("web_fetch".equals(tool)) {
            java.util.regex.Matcher urlMatcher = java.util.regex.Pattern.compile("(?m)^URL:\\s*(https?://\\S+)")
                    .matcher(output);
            if (urlMatcher.find()) {
                String url = urlMatcher.group(1);
                String title = output.lines().filter(line -> line.startsWith("# ")).findFirst()
                        .map(line -> line.substring(2).trim()).orElse(hostOf(url));
                unique.put(url, new CitationSource(index++, null, null, null, null, null, null,
                        hostOf(url), title, "web", null, null, truncate(output, 300), 0.0, url, "WEB"));
            }
        } else {
            try {
                JsonNode root = mapper.readTree(output);
                JsonNode array = root;
                if (root.isObject()) {
                    for (String field : new String[]{"results", "data", "items", "webPages", "organic_results"}) {
                        if (root.path(field).isArray()) {
                            array = root.path(field);
                            break;
                        }
                    }
                }
                if (array.isArray()) {
                    for (JsonNode item : array) {
                        String url = item.path("url").asText(item.path("link").asText(""));
                        if (!StringUtils.hasText(url) || !url.startsWith("http")) continue;
                        String title = item.path("title").asText(item.path("name").asText(hostOf(url)));
                        String snippet = item.path("snippet").asText(item.path("content").asText(
                                item.path("description").asText("")));
                        unique.putIfAbsent(url, new CitationSource(index + unique.size(), null, null, null, null,
                                null, null, hostOf(url), title, "web", null, null, truncate(snippet, 300),
                                0.0, url, "WEB"));
                    }
                }
            } catch (Exception ignored) {
                java.util.regex.Matcher text = java.util.regex.Pattern
                        .compile("(?m)^-\\s+(.+)\\n\\s+(https?://\\S+)\\s*$").matcher(output);
                while (text.find() && unique.size() < 10) {
                    String title = text.group(1).trim();
                    String url = text.group(2).trim();
                    unique.putIfAbsent(url, new CitationSource(index + unique.size(), null, null, null, null,
                            null, null, hostOf(url), title, "web", null, null, "", 0.0, url, "WEB"));
                }
            }
        }
        result.addAll(unique.values());
        return result;
    }

    private String webSourceLabels(List<CitationSource> sources) {
        StringBuilder builder = new StringBuilder();
        for (CitationSource source : sources) {
            builder.append("[").append(source.index()).append("] ").append(source.title())
                    .append(" - ").append(source.url()).append("\n");
        }
        return builder.toString();
    }

    private String hostOf(String url) {
        try {
            return java.net.URI.create(url).getHost();
        } catch (Exception ex) {
            return "web";
        }
    }

    private String truncate(String value, int max) {
        return value != null && value.length() > max ? value.substring(0, max) + "..." : value;
    }
}
