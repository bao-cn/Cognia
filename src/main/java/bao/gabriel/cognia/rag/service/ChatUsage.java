package bao.gabriel.cognia.rag.service;

/** Mutable token/round counters shared by ChatService and ChatToolLoop. */
public class ChatUsage {

    private int llmRounds;
    private int promptTokens;
    private int completionTokens;
    private int promptCacheHitTokens;
    private int promptCacheMissTokens;

    public void add(ChatToolLoop.StreamOutcome outcome) {
        llmRounds++;
        if (outcome.promptTokens() != null) promptTokens += outcome.promptTokens();
        if (outcome.completionTokens() != null) completionTokens += outcome.completionTokens();
        if (outcome.promptCacheHitTokens() != null) promptCacheHitTokens += outcome.promptCacheHitTokens();
        if (outcome.promptCacheMissTokens() != null) promptCacheMissTokens += outcome.promptCacheMissTokens();
    }

    public int llmRounds() { return llmRounds; }
    public int promptTokens() { return promptTokens; }
    public int completionTokens() { return completionTokens; }
    public int promptCacheHitTokens() { return promptCacheHitTokens; }
    public int promptCacheMissTokens() { return promptCacheMissTokens; }
}
