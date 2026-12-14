package bao.gabriel.cognia.system.service.impl;

import bao.gabriel.cognia.common.util.IdGenerator;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.common.storage.UploadProgressListener;
import bao.gabriel.cognia.system.dto.storage.StoredObjectResponse;
import bao.gabriel.cognia.system.service.MinioStorageService;
import bao.gabriel.cognia.system.service.ObjectStorageService;
import bao.gabriel.cognia.system.service.SiteSettingService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

/**
 * Upload entry point for application objects. It owns upload policy
 * (directory, extension, size) and delegates the actual S3 work to
 * {@link ObjectStorageService}, which is also the single owner of the
 * connection settings and the cached S3 client.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MinioStorageServiceImpl implements MinioStorageService {

    private final ObjectStorageService objectStorageService;
    private final SiteSettingService siteSettingService;

    @Override
    public StoredObjectResponse upload(MultipartFile file, String directory, UploadProgressListener listener) {
        String extension = validateFile(file);
        String key = objectStorageService.buildObjectKey(directory, extension);
        return objectStorageService.uploadAtKey(file, key, contentType(file), listener);
    }

    @Override
    public StoredObjectResponse uploadTemp(MultipartFile file, UploadProgressListener listener) {
        String extension = validateTempFile(file);
        String key = "tmp/" + IdGenerator.next()
                + (extension.isEmpty() ? "" : "." + extension);
        return objectStorageService.uploadAtKey(file, key, contentType(file), listener);
    }

    @Override
    public StoredObjectResponse uploadAtKey(MultipartFile file, String key, UploadProgressListener listener) {
        validateFile(file);
        validateObjectKey(key);
        return objectStorageService.uploadAtKey(file, key, contentType(file), listener);
    }

    @Override
    public StoredObjectResponse uploadAssetAtKey(MultipartFile file, String key, UploadProgressListener listener) {
        validateTempFile(file);
        validateObjectKey(key);
        return objectStorageService.uploadAtKey(file, key, contentType(file), listener);
    }

    @Override
    public StoredObjectResponse uploadChatImage(MultipartFile file, String key, UploadProgressListener listener) {
        validateTempFile(file);
        validateObjectKey(key);
        return objectStorageService.uploadAtKey(file, key, contentType(file), listener);
    }

    @Override
    public void copyChatImage(String sourceKey, String targetKey) {
        validateObjectKey(sourceKey);
        validateObjectKey(targetKey);
        objectStorageService.copyObject(sourceKey, targetKey);
    }

    @Override
    public StoredObjectResponse uploadBytesAtKey(byte[] bytes, String key, String contentType) {
        validateObjectKey(key);
        return objectStorageService.uploadBytesAtKey(bytes, key, contentType);
    }

    @Override
    public byte[] readObject(String key) {
        validateObjectKey(key);
        return objectStorageService.readObject(key);
    }

    @Override
    public StoredObjectResponse uploadAvatar(String ownerHandle, Long ownerId, MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw BusinessException.badRequest("头像文件不能为空");
        }
        String type = contentType(file);
        if (!"image/webp".equalsIgnoreCase(type)) {
            String name = file.getOriginalFilename();
            if (name != null && name.toLowerCase(Locale.ROOT).endsWith(".webp")) {
                type = "image/webp";
            } else {
                throw BusinessException.badRequest("头像请先转换为 WebP 格式");
            }
        }
        String key = "avatar/" + ownerHandle + "/avatar.webp";
        StoredObjectResponse stored = objectStorageService.uploadAtKey(
                file, key, "image/webp", UploadProgressListener.NOOP);
        // Avatars are rendered by <img> tags without an Authorization header,
        // so persist a stable same-origin URL and let the public avatar
        // endpoint mint a fresh presigned URL on demand.
        return new StoredObjectResponse(stored.key(), "/api/v1/storage/avatar/" + ownerId + "?v=" + System.currentTimeMillis(),
                stored.size(), stored.contentType(), stored.uploadedAt());
    }

    @Override
    public void deleteObject(String key) {
        validateObjectKey(key);
        objectStorageService.deleteObject(key);
    }

    @Override
    public String presignedUrl(String key, int expirySeconds) {
        validateObjectKey(key);
        return objectStorageService.presignedUrl(key, expirySeconds).url();
    }

    private String validateFile(MultipartFile file) {
        ensurePresent(file);
        String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
        String extension = extensionOf(originalName);
        List<String> allowedTypes = siteSettingService.getAllowedUploadTypes();
        if (!allowedTypes.isEmpty()) {
            if (extension.isEmpty()) {
                throw BusinessException.badRequest("无法识别文件扩展名，允许的类型：" + String.join("、", allowedTypes));
            }
            if (!allowedTypes.contains(extension)) {
                throw BusinessException.badRequest("不支持上传 ." + extension + " 文件");
            }
        }
        return extension;
    }

    private String validateTempFile(MultipartFile file) {
        ensurePresent(file);
        String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
        return extensionOf(originalName);
    }

    private void ensurePresent(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw BusinessException.badRequest("上传文件不能为空");
        }
        long maxBytes = (long) objectStorageService.maxFileSizeMb() * 1024L * 1024L;
        if (file.getSize() > maxBytes) {
            throw BusinessException.badRequest("文件大小不能超过 " + objectStorageService.maxFileSizeMb() + " MB");
        }
    }

    private void validateObjectKey(String key) {
        if (key == null || key.isBlank() || key.startsWith("/") || key.contains("..") || key.contains("\\")) {
            throw BusinessException.badRequest("对象 Key 不合法");
        }
    }

    private String extensionOf(String filename) {
        int dot = filename.lastIndexOf('.');
        if (dot < 0 || dot == filename.length() - 1) {
            return "";
        }
        String extension = filename.substring(dot + 1).toLowerCase(Locale.ROOT);
        return extension.matches("[a-z0-9]{1,16}") ? extension : "";
    }

    private String contentType(MultipartFile file) {
        return StringUtils.hasText(file.getContentType())
                ? file.getContentType() : "application/octet-stream";
    }
}
