package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.storage.UploadProgressListener;
import bao.gabriel.cognia.system.dto.storage.StoredObjectResponse;
import org.springframework.web.multipart.MultipartFile;

/**
 * Upload entry point for application objects. Upload policy (size, extension,
 * object key) lives here; the S3 connection, client cache and presigning live
 * in {@link ObjectStorageService} so both entry points share one client.
 */
public interface MinioStorageService {

    StoredObjectResponse upload(MultipartFile file, String directory, UploadProgressListener listener);

    StoredObjectResponse uploadTemp(MultipartFile file, UploadProgressListener listener);

    StoredObjectResponse uploadAvatar(String ownerHandle, Long ownerId, MultipartFile file);

    StoredObjectResponse uploadAtKey(MultipartFile file, String key, UploadProgressListener listener);

    StoredObjectResponse uploadAssetAtKey(MultipartFile file, String key, UploadProgressListener listener);

    StoredObjectResponse uploadChatImage(MultipartFile file, String key, UploadProgressListener listener);

    void copyChatImage(String sourceKey, String targetKey);

    byte[] readObject(String key);

    void deleteObject(String key);

    StoredObjectResponse uploadBytesAtKey(byte[] bytes, String key, String contentType);

    String presignedUrl(String key, int expirySeconds);
}
