package bao.gabriel.cognia.bot.service;

import bao.gabriel.cognia.bot.dto.BotAnswer;
import bao.gabriel.cognia.common.ai.ChatProtocolClient;
import bao.gabriel.cognia.common.ai.ChatProtocolDispatcher;
import bao.gabriel.cognia.rag.dto.RetrievedChunk;
import bao.gabriel.cognia.rag.service.EmbeddingService;
import bao.gabriel.cognia.rag.service.RetrievalService;
import bao.gabriel.cognia.bot.entity.Bot;
import bao.gabriel.cognia.system.entity.PromptSetting;
import bao.gabriel.cognia.system.service.ModelConfigService;
import bao.gabriel.cognia.system.service.PromptSettingService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.List;

/**
 * Non-streaming RAG answer path for chat bots. It reuses the same embedding,
 * retrieval and chat-protocol stack as the web app, but never exposes tools and
 * receives an already-authorized, immutable channel scope.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class BotAnswerService {

    private static final int MAX_CONTEXT_CHARS = 12000;
    private static final int MAX_CHUNKS = 8;
    private static final int MAX_ANSWER_CHARS = 4000;

    private final EmbeddingService embeddingService;
    private final RetrievalService retrievalService;
    private final ModelConfigService modelConfigService;
    private final PromptSettingService promptSettingService;
    private final ChatProtocolDispatcher dispatcher;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public BotAnswer answer(Bot bot, String question, BotScope scope) {
        if (scope == null || scope.empty()) {
            return new BotAnswer("机器人没有可用的检索频道。", List.of());
        }
        if (!StringUtils.hasText(question)) {
            return new BotAnswer("请 @ 我并输入问题。", List.of());
        }

        EmbeddingService.EmbeddedText embedded = embeddingService.embed(question.trim());
        List<RetrievedChunk> chunks = retrievalService.retrieve(
                question.trim(), embedded.vector(), scope.viewerId(), scope.channelIds());
        List<RetrievedChunk> scoped = chunks.stream()
                .filter(chunk -> scope.allows(chunk.channelId()))
                .limit(MAX_CHUNKS)
                .toList();
        if (scoped.isEmpty()) {
            return new BotAnswer("根据当前绑定频道中的资料，没有找到相关内容。", List.of());
        }

        StringBuilder context = new StringBuilder();
        List<String> sources = new ArrayList<>();
        int index = 0;
        for (RetrievedChunk chunk : scoped) {
            if (context.length() >= MAX_CONTEXT_CHARS) {
                break;
            }
            index++;
            String source = sourceLabel(chunk);
            sources.add(source);
            String text = chunk.chunkText() == null ? "" : chunk.chunkText();
            int remaining = MAX_CONTEXT_CHARS - context.length();
            if (text.length() > remaining) {
                text = text.substring(0, Math.max(0, remaining));
            }
            context.append("[").append(index).append("] ")
                    .append(source).append("\n")
                    .append(text).append("\n\n");
        }

        ModelConfigService.ResolvedModel model = modelConfigService.resolveChat(null);
        ArrayNode messages = objectMapper.createArrayNode();
        ObjectNode system = messages.addObject();
        system.put("role", "system");
        system.put("content", resolveSystemPrompt(bot));
        ObjectNode user = messages.addObject();
        user.put("role", "user");
        user.put("content", "检索资料：\n" + context + "\n问题：" + question.trim());

        try {
            ChatProtocolClient.Result result = dispatcher.stream(model, messages, null, false, null,
                    new ChatProtocolClient.Listener() {
                        @Override
                        public void onReasoning(String delta) {
                            // Reasoning is intentionally hidden in group replies.
                        }

                        @Override
                        public void onText(String delta) {
                            // Collected in the Result; the dispatcher also returns it.
                        }

                        @Override
                        public void onRawChunk(String json) {
                            // No trace storage for bot replies.
                        }
                    });
            String answer = result == null ? null : result.content();
            if (!StringUtils.hasText(answer)) {
                return new BotAnswer("模型没有返回内容，请稍后再试。", sources);
            }
            answer = plainText(answer);
            if (answer.length() > MAX_ANSWER_CHARS) {
                answer = answer.substring(0, MAX_ANSWER_CHARS) + "…";
            }
            return new BotAnswer(withSources(answer, sources), sources);
        } catch (Exception ex) {
            log.warn("Bot RAG answer failed for channels {}: {}", scope.channelIds(), ex.getMessage());
            return new BotAnswer("知识库暂时无法回答这个问题，请稍后再试。", sources);
        }
    }

    private String resolveSystemPrompt(Bot bot) {
        if (bot != null && StringUtils.hasText(bot.getSystemPrompt())) {
            return bot.getSystemPrompt().trim();
        }
        PromptSetting setting = promptSettingService.getSetting();
        String fallback = setting == null ? null : setting.botSystemPrompt();
        return StringUtils.hasText(fallback) ? fallback : PromptSetting.DEFAULT_BOT_SYSTEM_PROMPT;
    }

    private String plainText(String value) {
        return value
                .replaceAll("(?m)^#{1,6}\\s*", "")
                .replace("**", "")
                .replace("__", "")
                .replace("`", "")
                .replaceAll("(?m)^\\s*[-*]\\s+", "· ")
                .trim();
    }

    private String withSources(String answer, List<String> sources) {
        if (sources.isEmpty() || answer.contains("参考来源") || answer.contains("来源：")) {
            return answer;
        }
        StringBuilder text = new StringBuilder(answer).append("\n\n参考来源：");
        int limit = Math.min(sources.size(), 3);
        for (int i = 0; i < limit; i++) {
            text.append("\n").append(i + 1).append(". ").append(sources.get(i));
        }
        return text.toString();
    }

    private String sourceLabel(RetrievedChunk chunk) {
        String channel = StringUtils.hasText(chunk.channelName()) ? chunk.channelName() : "未知频道";
        String file = StringUtils.hasText(chunk.fileName()) ? chunk.fileName() : "文档";
        return channel + " / " + file;
    }
}
