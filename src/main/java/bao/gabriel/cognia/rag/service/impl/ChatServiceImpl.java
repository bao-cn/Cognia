package bao.gabriel.cognia.rag.service.impl;

import bao.gabriel.cognia.rag.service.ChatEventFactory;
import bao.gabriel.cognia.common.exception.BusinessException;
import org.springframework.transaction.annotation.Transactional;
import bao.gabriel.cognia.rag.service.ChatTools;
import bao.gabriel.cognia.system.service.SkillService;
import bao.gabriel.cognia.rag.service.ChatToolLoop;
import bao.gabriel.cognia.rag.service.ChatUsage;
import bao.gabriel.cognia.rag.service.ChatMetricsRecorder;

import bao.gabriel.cognia.common.ai.OpenAiCompatibleClient;
import bao.gabriel.cognia.common.ai.StreamingTextSanitizer;
import bao.gabriel.cognia.rag.dto.CitationSource;
import bao.gabriel.cognia.rag.visual.VisualContext;
import bao.gabriel.cognia.rag.visual.VisualSearchService;
import bao.gabriel.cognia.rag.dto.RetrievedChunk;
import bao.gabriel.cognia.rag.dto.RetrievalOutcome;
import bao.gabriel.cognia.rag.service.ChatService;
import bao.gabriel.cognia.rag.service.EmbeddingService;
import bao.gabriel.cognia.common.ai.ChatProtocolClient;
import bao.gabriel.cognia.common.ai.ChatProtocolDispatcher;
import bao.gabriel.cognia.rag.service.ChatTraceService;
import bao.gabriel.cognia.rag.service.DebugSettingService;
import bao.gabriel.cognia.rag.service.RagCacheService;
import bao.gabriel.cognia.rag.service.trace.TraceRecorder;
import bao.gabriel.cognia.rag.service.RetrievalService;
import bao.gabriel.cognia.rag.service.WebToolService;
import bao.gabriel.cognia.system.dto.chat.ChatAttachmentRequest;
import bao.gabriel.cognia.system.dto.chat.ChatMessageRequest;
import bao.gabriel.cognia.system.dto.chat.ConversationMessageResponse;
import bao.gabriel.cognia.system.entity.PromptSetting;
import bao.gabriel.cognia.system.entity.RagSetting;
import bao.gabriel.cognia.system.dto.chat.ChatRequest;
import bao.gabriel.cognia.system.entity.ChatConversation;
import bao.gabriel.cognia.system.service.ChatConversationService;
import bao.gabriel.cognia.system.service.ChannelService;
import bao.gabriel.cognia.system.service.MetricEventService;
import bao.gabriel.cognia.system.service.MinioStorageService;
import bao.gabriel.cognia.system.service.ModelConfigService;
import bao.gabriel.cognia.system.service.PromptSettingService;
import bao.gabriel.cognia.system.service.RagSettingService;
import bao.gabriel.cognia.system.service.ModelConfigService.ResolvedModel;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.locks.ReentrantLock;

@Slf4j
@Service
@RequiredArgsConstructor
public class ChatServiceImpl implements ChatService {

    private static final String HIT_NONE = "NONE";
    private static final String HIT_SEMANTIC = "SEMANTIC";
    private static final String HIT_RETRIEVAL = "RETRIEVAL";

    private final ModelConfigService modelConfigService;
    private final RetrievalService retrievalService;
    private final SkillService skills;
    private final ChatTools chatTools;
    private final VisualSearchService visualSearch;
    private final WebToolService webToolService;
    private final PromptSettingService promptSettingService;
    private final ChatConversationService conversationService;
    private final ChannelService channelService;
    private final MetricEventService metricEventService;
    private final RagSettingService ragSettingService;
    private final ChatTraceService chatTraceService;
    private final DebugSettingService debugSettingService;
    private final ChatProtocolDispatcher chatProtocolDispatcher;
    private final EmbeddingService embeddingService;
    private final RagCacheService ragCacheService;
    private final ContextWindowManager contextWindowManager;
    private final OpenAiCompatibleClient client;
    private final MinioStorageService storageService;
    private final ObjectMapper mapper = new ObjectMapper();
    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();
    private final ChatEventFactory eventFactory;
    private final ChatMetricsRecorder metricsRecorder;
    private final ChatToolLoop chatToolLoop;
    private final bao.gabriel.cognia.rag.service.MemoryService memory;
    /**
     * Per-key locks preventing a cache stampede for identical questions. Keys are
     * cache keys (scope + normalized query).
     */
    private final ConcurrentHashMap<String, ReentrantLock> cacheLocks = new ConcurrentHashMap<>();

    // Desktop planning can take minutes. Commit the actual question before it starts.
    @Override
    @Transactional
    public Submitted submit(ChatRequest request, Long userId) {
        if (Boolean.TRUE.equals(request.temporary()) || request.execution() != null
                || !"user".equals(request.messages().getLast().role())) {
            throw BusinessException.badRequest("请选择要保存的用户提问");
        }
        var model = modelConfigService.resolveChat(request.modelId());
        if (!attachments(request).isEmpty() && !model.supportsVision()) {
            throw BusinessException.badRequest("当前模型不支持文件上传，请选择支持视觉的模型");
        }
        String question = lastUserMessage(request);
        skills.resolveInstructions(userId, request.skillId(), request.skillRefs(), question);
        var conversation = saveQuestion(request, userId, model.id(), question);
        var id = conversation.getPublicId();
        return new Submitted(id, conversationService.latestUserMessageId(id, userId).toString(), memory.definitions(userId, id));
    }

    private ChatConversation saveQuestion(ChatRequest request, Long userId, Long modelId, String question) {
        if (!StringUtils.hasText(question)) throw BusinessException.badRequest("消息不能为空");
        var conversation = conversationService.ensure(request.conversationId(), userId, question,
                modelId, request.channelIds(), request.workspaceId());
        String id = conversation.getPublicId();
        if (request.editMessageIndex() != null) {
            conversationService.truncateFrom(id, userId, request.editMessageIndex());
        } else if (Boolean.TRUE.equals(request.regenerate())) {
            conversationService.removeLastAssistant(id, userId);
            return conversation;
        }
        var files = promoteDraftAttachments(attachments(request), id);
        String metadata = null;
        if (request.skillRefs() != null && !request.skillRefs().isEmpty()) {
            var node = mapper.createObjectNode();
            var refs = node.putArray("skillRefs");
            for (var ref : request.skillRefs()) {
                refs.addObject().put("id", ref.id()).put("name", ref.name()).put("start", ref.start());
            }
            metadata = node.toString();
        }
        conversationService.append(id, userId, "user", question, null, null, attachmentsJson(files), metadata);
        return conversation;
    }

    @Override
    public SseEmitter stream(ChatRequest request, Long userId) {
        SseEmitter emitter = new SseEmitter(0L);
        emitter.onTimeout(emitter::complete);
        emitter.onError(error -> log.debug("Chat SSE failed: {}", error.getMessage()));
        executor.submit(() -> run(request, userId, emitter));
        return emitter;
    }

    private void run(ChatRequest request, Long userId, SseEmitter emitter) {
        ReentrantLock stampedeLock = null;
        TraceRecorder trace = null;
        long qaStart = System.nanoTime();
        long metricChannelId = request.channelIds() == null || request.channelIds().isEmpty()
                ? 0L : request.channelIds().get(0);
        Long metricConversationId = null;
        ResolvedModel metricModel = null;
        boolean metricRetrievalUsed = false;
        boolean metricRetrievalHit = false;
        boolean metricRerankUsed = false;
        long metricRerankMs = 0L;
        String metricRerankError = null;
        long metricRetrievalMs = 0L;
        ChatUsage usage = new ChatUsage();
        int metricInputTokens = 0;
        int metricOutputTokens = 0;
        boolean metricRefused = false;
        String metricStatus = "SUCCESS";
        String metricErrorType = null;
        String metricErrorCode = null;
        int metricCitations = 0;
        try {
            if (request.channelIds() != null && !request.channelIds().isEmpty() && chatTools.retrievalDisabled()) {
                throw bao.gabriel.cognia.common.exception.BusinessException.forbidden("管理员已停用知识库检索，请取消选择频道");
            }
            String lastUser = lastUserMessage(request);
            String skill = skills.resolveInstructions(userId, request.skillId(), request.skillRefs(), lastUser);
            boolean temporary = Boolean.TRUE.equals(request.temporary());
            boolean customContext = temporary || request.requiresJson() || request.execution() != null || skill != null || StringUtils.hasText(request.supplementalContext());
            ResolvedModel model = modelConfigService.resolveChat(request.modelId()).limitOutput(request.outputLimit());
            metricModel = model;
            RagSetting setting = ragSettingService.getSetting();
            List<ChatAttachmentRequest> attachments = attachments(request);
            boolean hasImageAttachment = attachments.stream()
                    .anyMatch(item -> "IMAGE".equalsIgnoreCase(item.type()));
            if (!attachments.isEmpty() && !model.supportsVision()) {
                throw bao.gabriel.cognia.common.exception.BusinessException.badRequest("当前模型不支持文件上传，请选择支持视觉的模型");
            }
            metricInputTokens = estimateTokens(lastUser);
            boolean traceEnabled = userId != null && !customContext;
            if (traceEnabled) trace = chatTraceService.start(userId, request.conversationId(), model, lastUser, true);
            if (trace != null) {
                trace.put("meta", "effort", request.effort());
                trace.put("meta", "thinking", model.thinkingEnabled());
                trace.put("meta", "stream", true);
                trace.put("meta", "rag", request.channelIds() != null && !request.channelIds().isEmpty());
                trace.put("meta", "channels", request.channelIds());
                trace.put("meta", "contextWindow", model.contextWindowOrDefault());
                trace.put("meta", "maxOutputTokens", model.maxOutputTokensOrDefault());
                trace.put("meta", "ragEngineVersion", "context-window+cache-v3");
                trace.put("meta", "promptVersion", "prompt-setting-v2");
                trace.put("meta", "vectorVersion", setting.visualEmbeddingEnabled() ? "pgvector-text-visual" : "pgvector-text");
                trace.put("input", "rawQuery", lastUser);
                trace.put("input", "finalQuery", lastUser);
                trace.put("input", "rewrite", java.util.Map.of("enabled", false, "strategy", "none"));
                trace.put("input", "validation", java.util.Map.of(
                        "attachments", attachments.size(),
                        "length", lastUser == null ? 0 : lastUser.length()));
            }
            // A non-persisting planner call may reference an already submitted, still-open turn.
            // Actual temporary conversations never receive a submitted conversation ID.
            boolean planning = request.requiresJson() && request.workspaceId() == null && StringUtils.hasText(request.conversationId());
            boolean newConversation = !temporary && !StringUtils.hasText(request.conversationId());
            boolean editing = request.editMessageIndex() != null;
            ChatConversation conversation = null;
            String conversationPublicId = "";
            if (!temporary) {
                if (request.execution() == null) {
                    conversation = saveQuestion(request, userId, model.id(), lastUser);
                } else {
                    if (!request.execution().userMessageId().equals(
                            conversationService.latestUserMessageId(request.conversationId(), userId))) {
                        throw BusinessException.conflict("提问已变更，请重新打开对话");
                    }
                    conversation = conversationService.ensure(request.conversationId(), userId,
                            lastUser, model.id(), request.channelIds(), request.workspaceId());
                    newConversation = request.messages().size() == 1;
                }
                newConversation |= conversation.isFirstWorkspaceMessage();
                conversationPublicId = conversation.getPublicId();
                metricConversationId = conversation.getId();
            }
            eventFactory.send(emitter, eventFactory.event("start").put("model", model.modelId())
                    .put("provider", model.providerName()).put("supportsTools", model.supportsTools())
                    .put("supportsVision", model.supportsVision())
                    .put("conversationId", conversationPublicId));
            if (trace != null) {
                eventFactory.send(emitter, eventFactory.event("trace").put("traceId", trace.traceId()));
            }

            var recall = temporary && !planning ? null :
                    memory.session(userId, planning ? request.conversationId() : conversationPublicId);
            String memoryBlock = recall == null ? "" : memory.context(recall, lastUser);
            ragCacheService.recordRequest();
            boolean hasChannels = request.channelIds() != null && !request.channelIds().isEmpty();
            boolean visual = hasChannels && setting.visualEmbeddingEnabled();
            // Never reuse a text-only cache entry for a different image, model or visual ACL.
            boolean semanticEnabled = recall == null && !customContext && setting.semanticCacheEnabled() && !hasImageAttachment && !visual
                    && !Boolean.TRUE.equals(request.regenerate()) && !editing;
            boolean retrievalEnabled = !temporary && hasChannels && setting.retrievalCacheEnabled() && !hasImageAttachment && !visual;
            String scopeHash = ragCacheService.scopeHash(userId, request.channelIds());
            String cacheKey = StringUtils.hasText(lastUser)
                    ? ragCacheService.cacheKey(scopeHash, lastUser) : scopeHash;

            float[] queryVector = semanticEnabled && StringUtils.hasText(lastUser)
                    ? embedOrNull(lastUser) : null;
            CacheLookup lookup = lookupCache(lastUser, semanticEnabled, retrievalEnabled, scopeHash, queryVector, setting);
            List<RetrievedChunk> chunks = lookup.chunks();
            String hitType = lookup.hitType();
            double similarity = lookup.similarity();
            String cachedAnswer = lookup.answer();
            String cachedContextJson = lookup.contextJson();

            // Stampede protection: on a miss, serialize identical questions and
            // re-check once the lock is held (another request may have filled it).
            boolean cacheActive = semanticEnabled || retrievalEnabled;
            if (HIT_NONE.equals(hitType) && cacheActive && StringUtils.hasText(lastUser)) {
                stampedeLock = cacheLocks.computeIfAbsent(cacheKey, key -> new ReentrantLock());
                stampedeLock.lock();
                lookup = lookupCache(lastUser, semanticEnabled, retrievalEnabled, scopeHash, queryVector, setting);
                chunks = lookup.chunks();
                hitType = lookup.hitType();
                similarity = lookup.similarity();
                cachedAnswer = lookup.answer();
                cachedContextJson = lookup.contextJson();
            }

            if (trace != null) {
                trace.put("cache", "semanticEnabled", semanticEnabled);
                trace.put("cache", "retrievalEnabled", retrievalEnabled);
                trace.put("cache", "hitType", hitType);
                trace.put("cache", "similarity", similarity);
                trace.put("cache", "cacheKey", cacheKey);
                trace.put("cache", "channels", request.channelIds());
            }
            if (HIT_SEMANTIC.equals(hitType) && cachedAnswer != null) {
                ragCacheService.recordHit(HIT_SEMANTIC);
                if (trace != null) {
                    trace.put("output", "answer", cachedAnswer);
                    trace.put("output", "source", "SEMANTIC_CACHE");
                    trace.stage("done", System.nanoTime(), "SUCCESS");
                    chatTraceService.finish(trace, "SUCCESS", cachedAnswer);
                }
                ObjectNode cache = cacheEvent(hitType, similarity, cacheKey);
                eventFactory.send(emitter, cache);
                List<CitationSource> cachedCitations = usedCitations(
                        citationsFromJson(cachedContextJson), cachedAnswer);
                metricCitations = cachedCitations.size();
                eventFactory.send(emitter, citationsEvent(cachedCitations));
                // Cached answers do not build a prompt, but the client still
                // expects a context event for its usage ring.
                ObjectNode context = contextEvent(emptyContext(model, setting)).put("estimated", false);
                ObjectNode counters = usage.snapshot(null, 0);
                eventFactory.send(emitter, context);
                eventFactory.send(emitter, counters.deepCopy().put("type", "usage"));
                Long cachedMessageId = null;
                if (conversation != null) {
                    cachedMessageId = conversationService.append(conversationPublicId, userId, "assistant",
                            cachedAnswer, "", citationsJson(cachedCitations), null,
                            snapshot(cache, context, counters).toString());
                    if (newConversation) {
                        conversationService.generateTitleAsync(conversationPublicId, model.id(), lastUser, cachedAnswer);
                    }
                }
                metricOutputTokens = estimateTokens(cachedAnswer);
                metricRefused = isRefusal(cachedAnswer);
                streamCachedAnswer(emitter, cachedAnswer);
                eventFactory.send(emitter, eventFactory.doneEvent(hitType, similarity, cacheKey, cachedMessageId));
                emitter.complete();
                return;
            }

            if (HIT_NONE.equals(hitType)) {
                ragCacheService.recordMiss();
            } else {
                ragCacheService.recordHit(hitType);
            }
            ObjectNode cache = cacheEvent(hitType, similarity, cacheKey);
            eventFactory.send(emitter, cache);

            // Resolve retrieval chunks once: cached chunks skip the embedding and
            // vector search entirely, a miss is written back asynchronously.
            long retrievalStart = System.nanoTime();
            boolean embeddingMeasured = queryVector == null && hasChannels && StringUtils.hasText(lastUser);
            if (chunks == null) {
                if (hasChannels && StringUtils.hasText(lastUser)) {
                    metricRetrievalUsed = true;
                    String imageQuery = visual ? attachments.stream()
                            .filter(item -> "IMAGE".equalsIgnoreCase(item.type()) && StringUtils.hasText(item.dataUrl()))
                            .map(ChatAttachmentRequest::dataUrl).findFirst().orElse(null) : null;
                    if (queryVector == null && !(imageQuery != null && "[图片消息]".equals(lastUser))) {
                        queryVector = visual ? embedOrNull(lastUser) : embeddingService.embed(lastUser).vector();
                    }
                    RetrievalOutcome outcome = retrievalService.retrieveOutcome(lastUser, queryVector, userId,
                            request.channelIds(), request.debugTopK(), request.debugRerankEnabled(), imageQuery);
                    chunks = outcome.chunks();
                    metricRerankUsed = outcome.rerankUsed();
                    metricRerankMs = outcome.rerankDurationMs();
                    metricRerankError = outcome.rerankError();
                    metricRetrievalHit = chunks != null && !chunks.isEmpty();
                    metricRetrievalMs = (System.nanoTime() - retrievalStart) / 1_000_000;
                    metricInputTokens = estimateTokens(lastUser);
                    if (chunks != null) {
                        for (RetrievedChunk chunk : chunks) {
                            metricInputTokens += estimateTokens(chunk.chunkText());
                        }
                    }
                    if (retrievalEnabled) {
                        ragCacheService.storeRetrievalAsync(scopeHash, lastUser, chunks, setting);
                    }
                } else {
                    chunks = List.of();
                }
            }
            if (trace != null) {
                trace.stage("retrieval", retrievalStart, "SUCCESS");
                traceRetrieval(trace, setting, chunks, hitType, queryVector, request.channelIds(), metricRerankUsed, metricRerankMs, metricRerankError);
            }

            List<CitationSource> sources = citations(chunks);
            List<CitationSource> allSources = new ArrayList<>(sources);
            eventFactory.send(emitter, citationsEvent(allSources));
            long promptStart = System.nanoTime();
            String knowledge = knowledgeBlock(chunks);
            ArrayNode messages = buildMessages(request, userId, knowledge, conversationPublicId, skill, memoryBlock);
            if (visual && model.supportsVision() && setting.visualContextEnabled()) {
                var originals = visualSearch.originals(setting, chunks, userId);
                for (int i = messages.size() - 1; i >= 0; i--) {
                    if ("user".equals(messages.get(i).path("role").asText())) {
                        VisualContext.append((ObjectNode) messages.get(i), originals);
                        break;
                    }
                }
                if (trace != null) trace.put("retrieval", "imagesAttached", originals.size());
            }
            if (conversation != null && StringUtils.hasText(knowledge)) {
                conversationService.updateLatestUserContext(conversationPublicId, userId, knowledge);
            }
            bao.gabriel.cognia.system.entity.PromptSetting promptSetting = promptSettingService.getSetting();
            ContextWindowManager.Prepared prepared = contextWindowManager.prepare(messages, model,
                    setting.contextCompressionThreshold(), promptSetting.getCompressionPrompt(),
                    temporary && (!request.requiresJson() || request.workspaceId() != null) ? null : userId, !Boolean.FALSE.equals(request.allowContextSummary()));
            eventFactory.send(emitter, contextEvent(prepared));
            if (trace != null) {
                trace.stage("prompt", promptStart, "SUCCESS");
                if (recall == null) tracePrompt(trace, messages, prepared, promptSetting, model);
                else trace.put("prompt", "personalized", true);
            }

            String effort = model.thinkingEnabled() ? request.effort() : null;
            var allowed = chatTools.webAccess(setting, request.channelIds(), request.webSearch());
            boolean webSearchTool = allowed.search();
            boolean webFetchTool = allowed.fetch();
            boolean toolsAvailable = model.supportsTools() && !Boolean.FALSE.equals(request.debugToolsEnabled())
                    && (webSearchTool || webFetchTool);
            ChatToolLoop.Result loopResult = chatToolLoop.run(new ChatToolLoop.Context(
                    model, messages, effort, emitter, toolsAvailable, webSearchTool, webFetchTool,
                    trace, allSources, usage, (m, msgs, e, out, tools, search, fetch, recorder) ->
                    streamCompletion(m, msgs, e, out, tools, search, fetch, recorder, usage, request.requiresJson())));
            StringBuilder answer = new StringBuilder(loopResult.answer());
            StringBuilder reasoning = new StringBuilder(loopResult.reasoning());
            allSources = loopResult.sources();
            boolean truncated = loopResult.truncated();
            if (truncated) {
                metricStatus = "TRUNCATED";
                if (trace != null) {
                    trace.put("output", "answer", answer.toString());
                    trace.stage("done", System.nanoTime(), "TRUNCATED");
                    chatTraceService.finish(trace, "TRUNCATED", answer.toString());
                }
                eventFactory.send(emitter, eventFactory.event("truncated").put("message", "生成已停止，请重新尝试")
                        .put("reason", "模型连续重复工具调用或超过最大工具轮次"));
                emitter.complete();
                return;
            }
            allSources = usedCitations(allSources, answer.toString());
            metricCitations = allSources.size();
            eventFactory.send(emitter, citationsEvent(allSources));
            // Context is the last model input, not the sum of every round.
            ObjectNode context = contextEvent(prepared)
                    .put("estimated", usage.lastInputEstimated())
                    .put("usedTokens", usage.lastInput())
                    .put("percent", prepared.maxTokens() > 0
                            ? Math.round(usage.lastInput() * 100.0 / prepared.maxTokens()) : 0);
            ObjectNode counters = usage.snapshot(request.planning(), prepared.summaryTokens());
            eventFactory.send(emitter, context);
            Long assistantMessageId = null;
            if (conversation != null) {
                if (request.execution() != null) {
                    if (answer.toString().isBlank()) throw BusinessException.badRequest("模型未返回最终回答");
                    var metrics = snapshot(cache, context, counters);
                    metrics.putPOJO("execution", request.execution().withAnswer(counters.path("modelMs").asLong()));
                    assistantMessageId = conversationService.finishTurn(conversationPublicId, userId,
                            request.execution().userMessageId(), lastUser, answer.toString(),
                            reasoning.toString(), citationsJson(allSources), metrics.toString());
                } else {
                    assistantMessageId = conversationService.append(conversationPublicId, userId, "assistant",
                            answer.toString(), reasoning.toString(), citationsJson(allSources), null,
                            snapshot(cache, context, counters).toString());
                }
                if (newConversation || (editing && request.editMessageIndex() != null
                        && request.editMessageIndex() == 0)) {
                    conversationService.generateTitleAsync(conversation.getPublicId(), model.id(),
                            lastUser, answer.toString());
                }
            }
            // Best-effort write; never blocks or fails the streamed response.
            if (semanticEnabled && queryVector != null && !answer.isEmpty()
                    && StringUtils.hasText(lastUser)) {
                try {
                    ragCacheService.storeSemanticAsync(scopeHash, lastUser, answer.toString(),
                            citationsContextJson(allSources), queryVector, setting);
                } catch (Exception ex) {
                    log.warn("Semantic cache write skipped: {}", ex.getMessage());
                }
            }
            if (trace != null) {
                trace.put("meta", "messageId", assistantMessageId);
                trace.put("output", "answer", answer.toString());
                trace.put("output", "citations", allSources.size());
                trace.put("output", "citationCheck", citationCheck(allSources, answer.toString()));
                trace.put("output", "source", "LLM");
                trace.put("llm", "cacheHitTokens", usage.promptCacheHitTokens());
                trace.put("llm", "cacheMissTokens", usage.promptCacheMissTokens());
                trace.stage("postprocess", System.nanoTime(), "SUCCESS");
                chatTraceService.finish(trace, "SUCCESS", answer.toString());
            }
            metricInputTokens = usage.promptTokens();
            metricOutputTokens = usage.completionTokens();
            metricRefused = isRefusal(answer.toString());
            eventFactory.send(emitter, counters.deepCopy().put("type", "usage"));
            var done = eventFactory.doneEvent(hitType, similarity, cacheKey, assistantMessageId);
            if (recall != null) {
                try {
                    if (planning) {
                        var ticket = memory.propose(recall, lastUser, answer.toString());
                        if (ticket != null) done.put("memoryTicket", ticket.toString());
                    } else if (assistantMessageId != null && !metricRefused) {
                        memory.remember(recall, assistantMessageId, lastUser, answer.toString(), request.execution() != null);
                    }
                } catch (RuntimeException ex) {
                    log.warn("Memory update skipped ({})", ex.getClass().getSimpleName());
                }
            }
            eventFactory.send(emitter, done);
            emitter.complete();
        } catch (Exception ex) {
            metricStatus = "FAILED";
            metricErrorType = classifyError(ex);
            metricErrorCode = diagnosticCode(ex);
            log.warn("Chat request failed", ex);
            if (trace != null) {
                trace.error("chat", safeMessage(ex));
                chatTraceService.finish(trace, "FAILED", null);
            }
            try {
                eventFactory.send(emitter, eventFactory.event("error").put("message", safeMessage(ex)));
                // Preserve the error event instead of initiating a second HTTP error response.
                emitter.complete();
            } catch (Exception ignored) {
                emitter.completeWithError(ex);
            }
        } finally {
            metricsRecorder.record(userId, metricChannelId, metricConversationId, metricModel,
                    metricStatus, metricErrorType, metricErrorCode, trace == null ? null : trace.traceId(),
                    (System.nanoTime() - qaStart) / 1_000_000,
                    metricRetrievalUsed, metricRetrievalHit, metricRerankUsed,
                    metricCitations, usage.llmRounds(), metricRefused,
                    metricInputTokens, metricOutputTokens,
                    metricRetrievalUsed ? estimateTokens(lastUserMessage(request)) : 0,
                    (int) Math.min(metricRetrievalMs, Integer.MAX_VALUE), (int) Math.min(metricRerankMs, Integer.MAX_VALUE),
                    usage.promptCacheHitTokens(), usage.promptCacheMissTokens());
            if (stampedeLock != null && stampedeLock.isHeldByCurrentThread()) {
                stampedeLock.unlock();
            }
        }
    }

    private CacheLookup lookupCache(String query, boolean semanticEnabled, boolean retrievalEnabled,
                                   String scopeHash, float[] queryVector, RagSetting setting) {
        if (!StringUtils.hasText(query)) {
            return CacheLookup.miss();
        }
        if (semanticEnabled && queryVector != null) {
            RagCacheService.SemanticHit hit = ragCacheService.findSemantic(scopeHash, query, queryVector, setting);
            if (hit != null) {
                return new CacheLookup(HIT_SEMANTIC, hit.similarity(), hit.answer(), hit.contextJson(), null);
            }
        }
        if (retrievalEnabled) {
            RagCacheService.RetrievalHit hit = ragCacheService.findRetrieval(scopeHash, query, setting);
            if (hit != null) {
                return new CacheLookup(HIT_RETRIEVAL, 0, null, "[]", hit.chunks());
            }
        }
        return CacheLookup.miss();
    }

    private record CacheLookup(String hitType, double similarity, String answer, String contextJson,
                               List<RetrievedChunk> chunks) {
        static CacheLookup miss() {
            return new CacheLookup(HIT_NONE, 0, null, "[]", null);
        }
    }

    private static int estimateTokens(String text) {
        return bao.gabriel.cognia.common.util.TokenEstimator.estimate(text);
    }

    private static boolean isRefusal(String text) {
        if (text == null || text.isBlank()) return false;
        return text.contains("无法回答") || text.contains("抱歉") || text.contains("没有找到相关")
                || text.contains("无法确定") || text.contains("我不知道");
    }

    // Persist a bounded code only. Provider messages can contain user text or credentials.
    private static final java.util.regex.Pattern PROVIDER_HTTP =
            java.util.regex.Pattern.compile("模型服务错误（HTTP ([45][0-9]{2})）");

    static String diagnosticCode(Exception ex) {
        var match = PROVIDER_HTTP.matcher(String.valueOf(ex.getMessage()));
        if (match.find()) return "HTTP_" + match.group(1);
        if (ex instanceof bao.gabriel.cognia.common.exception.BusinessException business) {
            return "APP_" + business.getResultCode().getCode();
        }
        return null;
    }

    private static String classifyError(Exception ex) {
        String message = ex.getMessage() == null ? "" : ex.getMessage().toLowerCase(Locale.ROOT);
        if (message.contains("timeout") || message.contains("timed out")) return "TIMEOUT";
        if (message.contains("429") || message.contains("rate limit")) return "RATE_LIMIT";
        if (message.contains("401") || message.contains("403") || message.contains("unauthorized")
                || message.contains("forbidden")) return "AUTH";
        return "ERROR";
    }

    private float[] embedOrNull(String query) {
        try {
            EmbeddingService.EmbeddedText embedded = embeddingService.embed(query);
            return embedded == null ? null : embedded.vector();
        } catch (Exception ex) {
            log.warn("Query embedding failed, semantic cache skipped: {}", ex.getMessage());
            return null;
        }
    }



    /**
     * Semantic-cache hits still need to look like a live answer on the wire.
     * Emit the cached text as small SSE deltas instead of one large chunk so
     * the browser can render markdown incrementally and keep its stream
     * affordances.
     */
    private void streamCachedAnswer(SseEmitter emitter, String answer) throws Exception {
        if (!StringUtils.hasText(answer)) {
            return;
        }
        int length = answer.codePointCount(0, answer.length());
        int chunkSize = 12;
        for (int start = 0; start < length; start += chunkSize) {
            int end = Math.min(length, start + chunkSize);
            int from = answer.offsetByCodePoints(0, start);
            int to = answer.offsetByCodePoints(0, end);
            eventFactory.send(emitter, eventFactory.event("text").put("delta", answer.substring(from, to)));
            try {
                Thread.sleep(12);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    private ObjectNode snapshot(ObjectNode cache, ObjectNode context, ObjectNode counters) {
        ObjectNode root = mapper.createObjectNode();
        root.set("cache", cache.deepCopy().without("type"));
        root.set("context", context.deepCopy().without("type"));
        root.set("usage", counters);
        return root;
    }

    private ObjectNode cacheEvent(String hitType, double similarity, String cacheKey) {
        RagCacheService.Stats stats = ragCacheService.stats();
        return eventFactory.event("cache")
                .put("hitType", hitType)
                .put("similarity", round(similarity))
                .put("cacheKey", cacheKey)
                .put("hits", stats.hits())
                .put("requests", stats.requests())
                .put("hitRate", stats.hitRate());
    }

    private ContextWindowManager.Prepared emptyContext(ResolvedModel model, RagSetting setting) {
        int maxTokens = model.contextWindowOrDefault();
        double threshold = Math.min(100, Math.max(1, setting.contextCompressionThreshold())) / 100.0;
        return new ContextWindowManager.Prepared(mapper.createArrayNode(), 0, maxTokens, threshold, false, 0, 0);
    }

    private ObjectNode contextEvent(ContextWindowManager.Prepared prepared) {
        int percent = prepared.maxTokens() <= 0 ? 0
                : (int) Math.round(prepared.usedTokens() * 100.0 / prepared.maxTokens());
        int thresholdPercent = (int) Math.round(prepared.compressionThreshold() * 100);
        return eventFactory.event("context").put("estimated", true)
                .put("usedTokens", prepared.usedTokens())
                .put("maxTokens", prepared.maxTokens())
                .put("percent", percent)
                .put("compressionThreshold", thresholdPercent)
                .put("compressed", prepared.compressed())
                .put("summaryTokens", prepared.summaryTokens())
                .put("droppedMessages", prepared.droppedMessages());
    }

    private ObjectNode citationsEvent(List<CitationSource> sources) {
        return eventFactory.citationsEvent(sources);
    }

    private List<CitationSource> citations(List<RetrievedChunk> chunks) {
        List<CitationSource> sources = new ArrayList<>();
        int index = 1;
        for (RetrievedChunk chunk : chunks) {
            sources.add(new CitationSource(index++, chunk.documentId(), chunk.channelId(),
                    chunk.channelName(), chunk.channelSlug(), chunk.ownerType(), chunk.ownerId(),
                    chunk.fileName(), chunk.title(), chunk.documentType(), chunk.pageNumber(),
                    chunk.chunkIndex(), truncate(chunk.chunkText(), 1600), chunk.score()));
        }
        return sources;
    }

    private List<CitationSource> citationsFromJson(String contextJson) {
        List<CitationSource> sources = new ArrayList<>();
        if (!StringUtils.hasText(contextJson)) {
            return sources;
        }
        try {
            JsonNode array = mapper.readTree(contextJson);
            if (!array.isArray()) {
                return sources;
            }
            int index = 1;
            for (JsonNode node : array) {
                sources.add(new CitationSource(index++,
                        node.path("documentId").isNumber() ? node.path("documentId").asLong() : null,
                        node.path("channelId").isNumber() ? node.path("channelId").asLong() : null,
                        textOrNull(node, "channelName"), textOrNull(node, "channelSlug"),
                        textOrNull(node, "ownerType"),
                        node.path("ownerId").isNumber() ? node.path("ownerId").asLong() : null,
                        textOrNull(node, "fileName"), textOrNull(node, "title"),
                        textOrNull(node, "documentType"),
                        node.path("pageNumber").isNumber() ? node.path("pageNumber").asInt() : null,
                        node.path("chunkIndex").isNumber() ? node.path("chunkIndex").asInt() : null,
                        textOrNull(node, "snippet") != null ? textOrNull(node, "snippet") : textOrNull(node, "text"),
                        0.0, textOrNull(node, "url"),
                        textOrNull(node, "kind") != null ? textOrNull(node, "kind") : "DOCUMENT"));
            }
        } catch (Exception ex) {
            log.debug("Unable to parse citation context: {}", ex.getMessage());
        }
        return sources;
    }

    private static final Pattern CITATION_MARKER = Pattern.compile("\\[(\\d{1,3})\\]");

    private List<CitationSource> usedCitations(List<CitationSource> sources, String text) {
        if (sources == null || sources.isEmpty() || !StringUtils.hasText(text)) {
            return List.of();
        }
        Set<Integer> used = new HashSet<>();
        Matcher matcher = CITATION_MARKER.matcher(text);
        while (matcher.find()) {
            used.add(Integer.parseInt(matcher.group(1)));
        }
        if (used.isEmpty()) {
            return List.of();
        }
        return sources.stream().filter(source -> used.contains(source.index())).toList();
    }

    private String attachmentsJson(java.util.List<bao.gabriel.cognia.system.dto.chat.ChatAttachmentRequest> attachments) {
        if (attachments == null || attachments.isEmpty()) {
            return null;
        }
        com.fasterxml.jackson.databind.node.ArrayNode array = mapper.createArrayNode();
        for (var attachment : attachments) {
            com.fasterxml.jackson.databind.node.ObjectNode node = array.addObject();
            node.put("type", attachment.type());
            node.put("name", attachment.name());
            node.put("mimeType", attachment.mimeType());
            node.put("text", attachment.text());
            node.put("key", attachment.key());
        }
        return array.toString();
    }

    private String citationsJson(List<CitationSource> sources) {
        try {
            return mapper.writeValueAsString(sources);
        } catch (Exception ex) {
            return "[]";
        }
    }

    private String textOrNull(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value == null || value.isNull() ? null : value.asText();
    }


    private double round(double value) {
        return Math.round(value * 10000.0) / 10000.0;
    }

    private String citationsContextJson(List<CitationSource> sources) {
        ArrayNode context = mapper.createArrayNode();
        for (CitationSource source : sources) {
            ObjectNode node = context.addObject();
            node.put("index", source.index());
            node.put("documentId", source.documentId());
            node.put("channelId", source.channelId());
            node.put("channelName", source.channelName());
            node.put("channelSlug", source.channelSlug());
            node.put("ownerType", source.ownerType());
            node.put("ownerId", source.ownerId());
            node.put("fileName", source.fileName());
            node.put("title", source.title());
            node.put("documentType", source.documentType());
            node.put("pageNumber", source.pageNumber());
            node.put("chunkIndex", source.chunkIndex());
            node.put("snippet", source.snippet());
            node.put("score", source.score());
            node.put("url", source.url());
            node.put("kind", source.kind());
        }
        return context.toString();
    }

    private String contextJson(List<RetrievedChunk> chunks) {
        ArrayNode context = mapper.createArrayNode();
        for (RetrievedChunk chunk : chunks) {
            ObjectNode node = context.addObject();
            node.put("documentId", chunk.documentId());
            node.put("channelId", chunk.channelId());
            node.put("channelName", chunk.channelName());
            node.put("channelSlug", chunk.channelSlug());
            node.put("ownerType", chunk.ownerType());
            node.put("ownerId", chunk.ownerId());
            node.put("fileName", chunk.fileName());
            node.put("title", chunk.title());
            node.put("documentType", chunk.documentType());
            node.put("chunkIndex", chunk.chunkIndex());
            node.put("pageNumber", chunk.pageNumber());
            node.put("score", chunk.score());
            node.put("text", truncate(chunk.chunkText(), 500));
        }
        return context.toString();
    }

    private String lastUserMessage(ChatRequest request) {
        String content = request.messages().stream()
                .filter(message -> "user".equals(message.role()))
                .map(message -> message.content() == null ? "" : message.content())
                .reduce((first, second) -> second).orElse("");
        String extra = textAttachments(attachments(request));
        String combined = StringUtils.hasText(extra) ? content + "\n\n" + extra : content;
        if (!StringUtils.hasText(combined) && attachments(request).stream()
                .anyMatch(item -> "IMAGE".equalsIgnoreCase(item.type()))) {
            return "[图片消息]";
        }
        return combined;
    }

    private List<ChatAttachmentRequest> attachments(ChatRequest request) {
        return request.attachments() == null ? List.of() : request.attachments();
    }

    private List<ChatAttachmentRequest> promoteDraftAttachments(List<ChatAttachmentRequest> attachments, String conversationId) {
        if (attachments == null || attachments.isEmpty() || !StringUtils.hasText(conversationId)) {
            return attachments;
        }
        List<ChatAttachmentRequest> promoted = new ArrayList<>(attachments.size());
        for (ChatAttachmentRequest item : attachments) {
            String key = item.key();
            if (key == null || !key.startsWith("conv/") || !key.contains("/draft/")) {
                promoted.add(item);
                continue;
            }
            String target = key.replaceFirst("/draft/", "/" + conversationId + "/");
            try {
                storageService.copyChatImage(key, target);
                promoted.add(new ChatAttachmentRequest(item.type(), item.name(), item.mimeType(),
                        item.dataUrl(), item.text(), item.url(), target));
            } catch (RuntimeException ex) {
                log.warn("Failed to promote draft attachment {}: {}", key, ex.getMessage());
                promoted.add(item);
            }
        }
        return promoted;
    }

    private String textAttachments(List<ChatAttachmentRequest> attachments) {
        StringBuilder text = new StringBuilder();
        for (ChatAttachmentRequest attachment : attachments) {
            if (!"TEXT".equalsIgnoreCase(attachment.type()) || !StringUtils.hasText(attachment.text())) {
                continue;
            }
            if (!text.isEmpty()) {
                text.append("\n\n");
            }
            text.append("[Attachment: ").append(attachment.name() == null ? "document" : attachment.name())
                    .append("]\n").append(attachment.text());
        }
        return text.toString();
    }

    private ArrayNode buildMessages(ChatRequest request, Long userId, String knowledge,
                                    String conversationPublicId, String skill, String memoryBlock) {
        ArrayNode messages = mapper.createArrayNode();
        PromptSetting prompt = promptSettingService.getSetting();
        List<Long> channelIds = request.channelIds() == null ? List.of()
                : request.channelIds().stream().filter(id -> id != null).distinct().sorted().toList();
        StringBuilder system = new StringBuilder();
        // Keep the channel AGENT block at the very top of the system prefix. It is
        // stable for a fixed channel selection and must precede all request-specific
        // context so providers can reuse the longest possible cached prefix.
        if (!channelIds.isEmpty()) {
            String agentPrompt = channelService.agentPrompt(channelIds, userId);
            if (StringUtils.hasText(agentPrompt)) {
                system.append(prompt.render("channel", java.util.Map.of("instructions", agentPrompt))).append("\n\n");
            }
        }
        appendPrompt(system, prompt.getSystemPrompt());
        appendPrompt(system, prompt.text("language"));
        appendPrompt(system, prompt.getRagPrompt());
        appendPrompt(system, prompt.getExpiredPrompt());
        appendPrompt(system, prompt.getToolPrompt());
        // Keep the system prompt byte-stable for the whole conversation: retrieved
        // chunks change on nearly every turn and must live at the tail, otherwise
        // the provider's prefix cache is invalidated before the first user turn.
        appendPrompt(system, prompt.text("citations"));
        if (request.requiresJson()) {
            appendPrompt(system, prompt.text("json"));
        }
        ObjectNode systemMessage = messages.addObject();
        systemMessage.put("role", "system");
        systemMessage.put("content", system.toString());
        List<ChatAttachmentRequest> attachments = attachments(request);
        List<String> imageUrls = new ArrayList<>();
        for (ChatAttachmentRequest attachment : attachments) {
            if ("IMAGE".equalsIgnoreCase(attachment.type()) && StringUtils.hasText(attachment.dataUrl())) {
                imageUrls.add(attachment.dataUrl());
            }
        }
        String extraText = textAttachments(attachments);
        List<ChatMessageRequest> source = request.messages();
        List<ConversationMessageResponse> persisted = List.of();
        if (StringUtils.hasText(conversationPublicId)) {
            try {
                persisted = conversationService.detail(conversationPublicId, userId).messages();
            } catch (Exception ex) {
                log.debug("Failed to load persisted messages for image context: {}", ex.getMessage());
            }
        }
        int lastUserIndex = -1;
        for (int i = 0; i < source.size(); i++) {
            if ("user".equalsIgnoreCase(source.get(i).role())) {
                lastUserIndex = i;
            }
        }
        for (int i = 0; i < source.size(); i++) {
            ChatMessageRequest message = source.get(i);
            String content = message.content() == null ? "" : message.content();
            if (i == lastUserIndex && !memoryBlock.isBlank()) {
                content = memoryBlock + "\n\n" + content;
            }
            if (i == lastUserIndex && skill != null) {
                content = prompt.render("skills", java.util.Map.of("skill", skill, "request", content));
            }
            if (i == lastUserIndex && StringUtils.hasText(extraText)) {
                content = content + (StringUtils.hasText(content) ? "\n\n" : "") + extraText;
            }
            if (i == lastUserIndex && StringUtils.hasText(knowledge)) {
                content = content + (StringUtils.hasText(content) ? "\n\n" : "") + knowledge;
            } else if (i < lastUserIndex && "user".equalsIgnoreCase(message.role()) && i < persisted.size()
                    && StringUtils.hasText(persisted.get(i).contextText())) {
                // Replay the exact hidden RAG block from that turn so the model sees
                // the same token prefix it saw originally.
                content = content + (StringUtils.hasText(content) ? "\n\n" : "")
                        + persisted.get(i).contextText();
            }
            if (i == lastUserIndex && StringUtils.hasText(request.supplementalContext())) {
                content += "\n\n" + request.supplementalContext();
            }
            boolean lastUser = i == lastUserIndex;
            String role = normalizeRole(message.role());
            List<String> messageImages = new ArrayList<>();
            if (lastUser) {
                messageImages.addAll(imageUrls);
            } else if ("user".equals(role) && i < persisted.size()) {
                ConversationMessageResponse stored = persisted.get(i);
                if (stored.attachments() != null) {
                    for (ChatAttachmentRequest attachment : stored.attachments()) {
                        if ("IMAGE".equalsIgnoreCase(attachment.type())) {
                            String inline = inlineImage(attachment);
                            if (StringUtils.hasText(inline)) {
                                messageImages.add(inline);
                            }
                        }
                    }
                }
            }
            if (content.isBlank() && messageImages.isEmpty()) {
                continue;
            }
            ObjectNode node = messages.addObject();
            node.put("role", role);
            if ("user".equals(role) && !messageImages.isEmpty()) {
                ArrayNode parts = node.putArray("content");
                parts.addObject().put("type", "text").put("text", content.isBlank() ? "Image attachment" : content);
                for (String url : messageImages) {
                    ObjectNode part = parts.addObject();
                    part.put("type", "image_url");
                    part.putObject("image_url").put("url", url);
                }
            } else {
                node.put("content", content);
            }
        }
        return messages;
    }

    private String knowledgeBlock(List<RetrievedChunk> chunks) {
        if (chunks == null || chunks.isEmpty()) {
            return "";
        }
        StringBuilder knowledge = new StringBuilder();
        int index = 1;
        for (RetrievedChunk chunk : chunks) {
            knowledge.append("[").append(index++).append("] file=").append(chunk.fileName())
                    .append("; channel=").append(chunk.channelName())
                    .append("; page=").append(chunk.pageNumber());
            if (chunk.chunkIndex() != null) knowledge.append("; chunk=").append(chunk.chunkIndex());
            if (chunk.visual() != null) knowledge.append("; image=").append(chunk.visual().imageIndex());
            if (chunk.expired()) {
                knowledge.append("; status=expired; expiration_time=").append(formatTime(chunk.expirationTime()));
            }
            knowledge.append("\n").append(chunk.chunkText()).append("\n\n");
        }
        return promptSettingService.getSetting().render("retrieved", java.util.Map.of("passages", knowledge.toString()));
    }

    private String inlineImage(ChatAttachmentRequest attachment) {
        if (StringUtils.hasText(attachment.key())) {
            try {
                byte[] bytes = storageService.readObject(attachment.key());
                if (bytes != null && bytes.length > 0) {
                    String mime = StringUtils.hasText(attachment.mimeType()) ? attachment.mimeType() : "image/png";
                    return "data:" + mime + ";base64," + Base64.getEncoder().encodeToString(bytes);
                }
            } catch (Exception ex) {
                log.debug("Failed to inline historical image {}: {}", attachment.key(), ex.getMessage());
            }
        }
        return attachment.url();
    }

    private void appendPrompt(StringBuilder target, String prompt) {
        if (!StringUtils.hasText(prompt)) {
            return;
        }
        if (!target.isEmpty()) {
            target.append('\n');
        }
        target.append(prompt.trim());
    }

    /**
     * Streams one model round through the protocol dispatcher and applies the
     * DSML sanitizer to both reasoning and visible text. Any provider protocol
     * (Chat Completions, Responses, Anthropic Messages) is handled by its own
     * client; this method only owns sanitising, SSE forwarding and tracing.
     */
    private ChatToolLoop.StreamOutcome streamCompletion(ResolvedModel model, ArrayNode messages, String effort,
                                           SseEmitter emitter, boolean includeTools,
                                           boolean webSearchTool, boolean webFetchTool,
                                           TraceRecorder trace, ChatUsage usage, boolean jsonOutput) throws Exception {
        ArrayNode tools = mapper.createArrayNode();
        if (includeTools) {
            tools = webToolService.toolDefinitions(webSearchTool, webFetchTool);
            includeTools = tools.size() > 0;
        }
        StringBuilder fullText = new StringBuilder();
        StringBuilder fullReasoning = new StringBuilder();
        StreamingTextSanitizer textSanitizer = new StreamingTextSanitizer();
        StreamingTextSanitizer reasoningSanitizer = new StreamingTextSanitizer();
        if (trace != null) {
            trace.put("llm", "protocol", model.protocol());
            trace.put("llm", "endpoint", model.baseUrl());
            trace.put("llm", "skipReasoning", false);
        }
        final boolean withTools = includeTools;
        ChatProtocolClient.Result result = chatProtocolDispatcher.stream(model, messages, effort, withTools, tools, jsonOutput,
                new ChatProtocolClient.Listener() {
                    @Override
                    public void onReasoning(String delta) throws Exception {
                        if (!delta.isEmpty()) usage.firstToken();
                        String safe = reasoningSanitizer.accept(delta);
                        if (!safe.isEmpty()) {
                            fullReasoning.append(safe);
                            if (trace != null) {
                                trace.firstToken();
                                trace.rawChunk("reasoning", safe);
                            }
                            eventFactory.send(emitter, eventFactory.event("reasoning").put("delta", safe));
                        }
                    }

                    @Override
                    public void onText(String delta) throws Exception {
                        if (!delta.isEmpty()) usage.firstToken();
                        String safe = textSanitizer.accept(delta);
                        if (!safe.isEmpty()) {
                            fullText.append(safe);
                            if (trace != null) {
                                trace.firstToken();
                                trace.rawChunk("text", safe);
                            }
                            eventFactory.send(emitter, eventFactory.event("text").put("delta", safe));
                        }
                    }

                    @Override
                    public void onRawChunk(String json) throws Exception {
                        if (trace != null) {
                            trace.rawPayload(json);
                        }
                    }

                    @Override
                    public void onRequest(ObjectNode body) throws Exception {
                        if (trace != null) {
                            trace.set("llm", "request", VisualContext.forTrace(body));
                        }
                    }
                });
        String textTail = textSanitizer.flush();
        if (!textTail.isEmpty()) {
            fullText.append(textTail);
            eventFactory.send(emitter, eventFactory.event("text").put("delta", textTail));
        }
        String reasoningTail = reasoningSanitizer.flush();
        if (!reasoningTail.isEmpty()) {
            fullReasoning.append(reasoningTail);
            eventFactory.send(emitter, eventFactory.event("reasoning").put("delta", reasoningTail));
        }
        ArrayNode calls = result == null || result.toolCalls() == null ? mapper.createArrayNode() : result.toolCalls();
        log.debug("Chat stream completed with {} chars, {} tool calls", fullText.length(), calls.size());
        return new ChatToolLoop.StreamOutcome(fullText.toString(), fullReasoning.toString(), calls,
                result == null ? null : result.promptTokens(),
                result == null ? null : result.completionTokens(),
                result == null ? null : result.promptCacheHitTokens(),
                result == null ? null : result.promptCacheMissTokens());
    }

    /** Records retrieval parameters, candidates and the assembled context. */
    private void traceRetrieval(TraceRecorder trace, RagSetting setting, List<RetrievedChunk> chunks,
                                String hitType, float[] queryVector, List<Long> channelIds,
                                boolean rerankUsed, long rerankMs, String rerankError) {
        trace.put("retrieval", "strategy", chunks.stream().anyMatch(c -> c.visual() != null)
                ? "TEXT_VISUAL_RRF" : "HYBRID_VECTOR");
        trace.put("retrieval", "hitType", hitType);
        trace.put("retrieval", "topK", setting.retrievalTopK());
        trace.put("retrieval", "topN", setting.retrievalTopN());
        trace.put("retrieval", "rerankEnabled", setting.rerankEnabled());
        trace.put("retrieval", "rerankUsed", rerankUsed);
        trace.put("retrieval", "rerankDurationMs", rerankMs);
        if (rerankError != null) trace.put("retrieval", "rerankError", rerankError);
        trace.put("retrieval", "channels", channelIds);
        trace.put("retrieval", "vectorDimension", queryVector == null ? null : queryVector.length);
        ArrayNode candidates = mapper.createArrayNode();
        for (RetrievedChunk chunk : chunks) {
            ObjectNode item = candidates.addObject();
            if (chunk.visual() != null) {
                item.put("visualId", chunk.visual().id());
                item.put("imageIndex", chunk.visual().imageIndex());
            }
            if (chunk.id() > 0) item.put("chunkId", chunk.id());
            item.put("documentId", chunk.documentId());
            item.put("channelId", chunk.channelId());
            item.put("channelName", chunk.channelName());
            item.put("fileName", chunk.fileName());
            item.put("title", chunk.title());
            item.put("chunkIndex", chunk.chunkIndex());
            item.put("pageNumber", chunk.pageNumber());
            item.put("score", round(chunk.score()));
            item.put("expired", chunk.expired());
            item.put("embeddingModel", chunk.embeddingModel());
            item.put("text", truncate(chunk.chunkText(), 1200));
        }
        trace.set("retrieval", "candidates", candidates);
        trace.put("retrieval", "resultCount", chunks.size());
    }

    /** Records the prompt template, the final messages and token accounting. */
    private void tracePrompt(TraceRecorder trace, ArrayNode messages, ContextWindowManager.Prepared prepared,
                             bao.gabriel.cognia.system.entity.PromptSetting promptSetting, ResolvedModel model) {
        trace.put("prompt", "systemPrompt", promptSetting.getSystemPrompt());
        trace.put("prompt", "compressionPrompt", promptSetting.getCompressionPrompt());
        trace.set("prompt", "messages", VisualContext.forTrace(messages));
        int systemTokens = 0;
        int historyTokens = 0;
        int userTokens = 0;
        for (JsonNode message : messages) {
            int tokens = bao.gabriel.cognia.common.util.TokenEstimator.estimateMessage(message);
            String role = message.path("role").asText("");
            if ("system".equals(role)) {
                systemTokens += tokens;
            } else if ("user".equals(role)) {
                userTokens += tokens;
            } else {
                historyTokens += tokens;
            }
        }
        ObjectNode stats = trace.section("prompt").putObject("tokenStats");
        stats.put("system", systemTokens);
        stats.put("history", historyTokens);
        stats.put("user", userTokens);
        stats.put("reservedOutput", model.maxOutputTokensOrDefault());
        stats.put("used", prepared.usedTokens());
        stats.put("max", prepared.maxTokens());
        ObjectNode window = trace.section("prompt").putObject("window");
        window.put("compressed", prepared.compressed());
        window.put("droppedMessages", prepared.droppedMessages());
        window.put("threshold", Math.round(prepared.compressionThreshold() * 100));
    }

    /** Checks that every citation marker in the answer exists in the sources. */
    private ObjectNode citationCheck(List<CitationSource> sources, String answer) {
        ObjectNode check = mapper.createObjectNode();
        java.util.Set<Integer> available = new java.util.HashSet<>();
        for (CitationSource source : sources) {
            available.add(source.index());
        }
        java.util.Set<Integer> used = new java.util.TreeSet<>();
        java.util.Set<Integer> unknown = new java.util.TreeSet<>();
        java.util.regex.Matcher matcher = java.util.regex.Pattern.compile("\\[(\\d{1,3})]").matcher(answer);
        while (matcher.find()) {
            int index = Integer.parseInt(matcher.group(1));
            if (available.contains(index)) {
                used.add(index);
            } else {
                unknown.add(index);
            }
        }
        check.put("available", available.size());
        check.set("used", mapper.valueToTree(used));
        check.set("unknown", mapper.valueToTree(unknown));
        check.put("valid", unknown.isEmpty());
        return check;
    }

    private String normalizeRole(String role) {
        String value = role == null ? "user" : role.toLowerCase(Locale.ROOT);
        return switch (value) {
            case "assistant", "system", "user" -> value;
            default -> "user";
        };
    }

    private String formatTime(LocalDateTime time) {
        return time == null ? "" : time.toString();
    }

    private String truncate(String value, int max) {
        if (value == null) {
            return "";
        }
        return value.length() <= max ? value : value.substring(0, max) + "\n...[truncated]";
    }

    private String safeMessage(Exception ex) {
        String message = ex.getMessage();
        if (message == null || message.isBlank()) {
            message = ex.getClass().getSimpleName();
        }
        return message.length() > 500 ? message.substring(0, 500) : message;
    }

    @PreDestroy
    void shutdown() {
        executor.shutdownNow();
    }
}
