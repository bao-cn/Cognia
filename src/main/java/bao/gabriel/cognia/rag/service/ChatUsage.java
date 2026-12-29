package bao.gabriel.cognia.rag.service;

import bao.gabriel.cognia.common.util.TokenEstimator;
import bao.gabriel.cognia.system.dto.chat.ChatRequest.PlanningUsage;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;

/** Mutable counters for one server request, including the model calls after web tools. */
public class ChatUsage {
    private int llmRounds, toolSteps;
    private int promptTokens, completionTokens, promptCacheHitTokens, promptCacheMissTokens;
    private boolean estimated, lastInputEstimated;
    private boolean cacheKnown = true;
    private int lastInput;
    private long modelNs, toolNs, firstModelStart;
    private Long ttftMs;

    public void beginModel(long start) {
        if (llmRounds == 0) firstModelStart = start;
    }

    public void firstToken() {
        if (ttftMs == null) ttftMs = (System.nanoTime() - firstModelStart) / 1_000_000;
    }

    public void addTool(long nanos) {
        toolSteps++;
        toolNs += nanos;
    }

    public void add(ChatToolLoop.StreamOutcome outcome, ArrayNode messages, long nanos) {
        llmRounds++;
        modelNs += nanos;
        Integer input = outcome.promptTokens();
        Integer hit = outcome.promptCacheHitTokens();
        Integer miss = outcome.promptCacheMissTokens();
        if (input == null && hit != null && miss != null) input = hit + miss;
        lastInputEstimated = input == null;
        lastInput = input == null ? TokenEstimator.estimateMessages(messages) : Math.max(0, input);
        promptTokens += lastInput;
        if (hit == null && miss != null && input != null) hit = input - miss;
        if (hit != null && hit >= 0 && hit <= lastInput && !lastInputEstimated) {
            promptCacheHitTokens += hit;
            promptCacheMissTokens += lastInput - hit;
        } else {
            cacheKnown = false;
        }
        estimated |= lastInputEstimated || outcome.completionTokens() == null;
        completionTokens += outcome.completionTokens() != null ? Math.max(0, outcome.completionTokens())
                : TokenEstimator.estimate(outcome.content()) + TokenEstimator.estimate(outcome.reasoning())
                + (outcome.toolCalls().isEmpty() ? 0 : TokenEstimator.estimate(outcome.toolCalls().toString()));
    }

    // This same snapshot is streamed and saved. The desktop contribution stays separate
    // so it cannot be counted again in the server's request metrics.
    public ObjectNode snapshot(PlanningUsage planning, int summaryTokens) {
        ObjectNode node = JsonNodeFactory.instance.objectNode()
                .put("promptTokens", promptTokens).put("completionTokens", completionTokens)
                .put("cacheKnown", cacheKnown && llmRounds > 0).put("cacheHitTokens", promptCacheHitTokens)
                .put("cacheMissTokens", promptCacheMissTokens).put("estimated", estimated)
                .put("summaryTokens", summaryTokens).put("llmRounds", llmRounds).put("toolSteps", toolSteps)
                .put("modelMs", modelNs / 1_000_000).put("toolMs", toolNs / 1_000_000);
        if (ttftMs != null) node.put("ttftMs", ttftMs);
        if (planning != null) node.putPOJO("planning", planning);
        return node;
    }

    public int lastInput() { return lastInput; }
    public boolean lastInputEstimated() { return lastInputEstimated; }
    public int llmRounds() { return llmRounds; }
    public int promptTokens() { return promptTokens; }
    public int completionTokens() { return completionTokens; }
    public int promptCacheHitTokens() { return promptCacheHitTokens; }
    public int promptCacheMissTokens() { return promptCacheMissTokens; }
}
