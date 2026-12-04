package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.system.dto.channel.ChannelDetailResponse;
import bao.gabriel.cognia.system.dto.channel.ChannelDocumentResponse;
import bao.gabriel.cognia.system.dto.channel.ChannelSummaryResponse;
import bao.gabriel.cognia.system.dto.channel.CreateChannelRequest;
import bao.gabriel.cognia.system.dto.channel.CreateFolderRequest;
import bao.gabriel.cognia.system.dto.channel.FolderResponse;
import bao.gabriel.cognia.system.dto.channel.UpdateChannelRequest;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

public interface ChannelService {

    record DocumentContent(String fileName, String contentType, byte[] bytes) {
    }

    List<ChannelSummaryResponse> list(String ownerType, Long ownerId, Long viewerId);

    ChannelDetailResponse detail(Long channelId, Long viewerId);

    ChannelSummaryResponse create(Long userId, CreateChannelRequest request);

    ChannelSummaryResponse update(Long userId, Long channelId, UpdateChannelRequest request);

    void delete(Long userId, Long channelId);

    ChannelSummaryResponse setPinned(Long userId, Long channelId, boolean pinned);

    ChannelSummaryResponse setVisibility(Long userId, Long channelId, boolean isPublic, String verificationCode);

    ChannelSummaryResponse setArchived(Long userId, Long channelId, boolean archived, String verificationCode);

    int reembedAll(Long channelId, Long userId);

    int cancelReembed(Long channelId, Long userId);

    java.util.Map<Long, Boolean> embeddingReadiness(java.util.List<Long> channelIds);

    FolderResponse createFolder(Long userId, Long channelId, CreateFolderRequest request);

    void deleteFolder(Long userId, Long channelId, Long folderId);

    ChannelDocumentResponse uploadDocument(Long userId, Long channelId, Long folderId, MultipartFile file,
                                          String title, String documentType, String expirationTime, String uploadBatchId);

    String readMarkdown(Long channelId, Long viewerId, String kind);

    String readDocumentMarkdown(Long channelId, Long documentId, Long viewerId);

    List<ChannelDocumentResponse> documents(Long channelId, Long viewerId, Long folderId);

    void deleteDocument(Long userId, Long channelId, Long documentId);

    ChannelDocumentResponse moveDocument(Long userId, Long channelId, Long documentId, Long folderId);

    int moveDocuments(Long userId, Long channelId, List<Long> documentIds, Long folderId);

    /**
     * Raw document bytes for the in-app citation preview. Access follows the
     * same read rules as the channel itself.
     */
    DocumentContent documentContent(Long documentId, Long viewerId);

    void retryDocument(Long userId, Long channelId, Long documentId);

    /**
     * Whether the channel allows chat requests to use web search tools.
     */
    boolean webSearchEnabled(Long channelId);

    /**
     * AGENT.md knowledge for the given channels, restricted to channels visible
     * to the viewer. Returns an empty string when nothing is available.
     */
    String agentPrompt(List<Long> channelIds, Long viewerId);

    /**
     * Write access mirrors document upload rights: personal owner or team
     * OWNER/MANAGER/EDITOR/MAINTAINER.
     */
    boolean canRead(Long channelId, Long userId);

    boolean hasWriteAccess(Long channelId, Long userId);

    boolean hasNotificationAccess(Long channelId, Long userId);

    ChannelSummaryResponse setWebSearchEnabled(Long userId, Long channelId, boolean enabled);
}
