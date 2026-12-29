package bao.gabriel.cognia.rag.dto;

import java.time.LocalDateTime;

public record RetrievedChunk(
        Long id,
        Long documentId,
        Long channelId,
        String channelName,
        String channelSlug,
        String ownerType,
        Long ownerId,
        boolean channelPublic,
        String fileName,
        String chunkText,
        Integer chunkIndex,
        Integer pageNumber,
        String title,
        String author,
        String documentType,
        String s3Path,
        String embeddingModel,
        LocalDateTime expirationTime,
        boolean expired,
        double score,
        Visual visual
) {
    public record Visual(long id, int imageIndex) {}

    public RetrievedChunk ranked(double rank, Visual source) {
        return new RetrievedChunk(id, documentId, channelId, channelName, channelSlug, ownerType, ownerId,
                channelPublic, fileName, chunkText, chunkIndex, pageNumber, title, author, documentType, s3Path,
                embeddingModel, expirationTime, expired, rank, source);
    }
}
