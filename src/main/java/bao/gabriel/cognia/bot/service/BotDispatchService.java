package bao.gabriel.cognia.bot.service;

import bao.gabriel.cognia.bot.dto.BotAnswer;
import bao.gabriel.cognia.bot.entity.Bot;
import bao.gabriel.cognia.bot.platform.BotAdapterRegistry;
import bao.gabriel.cognia.bot.platform.BotInboundMessage;
import bao.gabriel.cognia.bot.platform.BotPlatformAdapter;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * A bot message is acknowledged before the (slow) RAG call. Each answer is
 * bounded by an explicit timeout and every failure path is converted into a
 * short group reply instead of a stack trace or silence.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class BotDispatchService {

    private static final long ANSWER_TIMEOUT_SECONDS = 25;

    private final BotAccessPolicy accessPolicy;
    private final BotAnswerService answerService;
    private final BotRateLimiter rateLimiter;
    private final BotAdapterRegistry adapterRegistry;
    private final BotCredentialService credentialService;

    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();

    public void dispatch(Bot bot, BotInboundMessage message) {
        executor.submit(() -> handle(bot, message));
    }

    private void handle(Bot bot, BotInboundMessage message) {
        BotPlatformAdapter adapter = adapterRegistry.get(bot.getPlatform());
        JsonNode credentials = null;
        try {
            credentials = credentialService.decrypt(bot);
            if (!rateLimiter.allow(bot.getId(), message.userId())) {
                adapter.reply(bot, credentials, message, "提问太频繁了，请稍后再试。");
                return;
            }

            String question = cleanQuestion(message.text());
            if (!StringUtils.hasText(question)) {
                adapter.reply(bot, credentials, message, "请在 @ 我之后输入要检索的问题。");
                return;
            }

            BotScope scope;
            try {
                scope = accessPolicy.authorize(bot, message.userId());
            } catch (BotAccessException ex) {
                adapter.reply(bot, credentials, message, ex.getMessage());
                return;
            }

            BotAnswer answer = runWithTimeout(bot, question, scope);
            adapter.reply(bot, credentials, message, answer.text());
        } catch (TimeoutException ex) {
            log.warn("Bot {} answer timed out", bot.getId());
            safeReply(bot, adapter, credentials, message, "这次检索超时了，请稍后再试。");
        } catch (Exception ex) {
            log.error("Bot {} failed to handle message: {}", bot.getId(), ex.getMessage(), ex);
        }
    }

    private BotAnswer runWithTimeout(Bot bot, String question, BotScope scope) throws Exception {
        Future<BotAnswer> future = executor.submit(() -> answerService.answer(bot, question, scope));
        try {
            return future.get(ANSWER_TIMEOUT_SECONDS, TimeUnit.SECONDS);
        } catch (TimeoutException ex) {
            future.cancel(true);
            throw ex;
        }
    }

    private void safeReply(Bot bot, BotPlatformAdapter adapter, JsonNode credentials, BotInboundMessage message, String text) {
        try {
            adapter.reply(bot, credentials, message, text);
        } catch (Exception ex) {
            log.warn("Bot {} reply failed: {}", bot.getId(), ex.getMessage());
        }
    }

    private String cleanQuestion(String text) {
        if (text == null) {
            return "";
        }
        return text.replaceAll("@_user_\\d+", " ")
                .replaceAll("<@[^>]+>", " ")
                .replaceAll("^\\s*@\\S+", " ")
                .replaceAll("\\s+", " ")
                .trim();
    }

    @PreDestroy
    void shutdown() {
        executor.shutdownNow();
    }
}
