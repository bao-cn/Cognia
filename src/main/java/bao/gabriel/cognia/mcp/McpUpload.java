package bao.gabriel.cognia.mcp;

import bao.gabriel.cognia.common.exception.BusinessException;
import org.springframework.http.MediaType;
import org.springframework.http.MediaTypeFactory;
import org.springframework.web.multipart.MultipartFile;

import java.io.*;
import java.nio.file.Files;
import java.util.Base64;

record McpUpload(String filename, byte[] bytes) implements MultipartFile {
    static final int MAX_BYTES = 5 * 1024 * 1024;
    static final int MAX_BASE64 = ((MAX_BYTES + 2) / 3) * 4;

    static McpUpload decode(String name, String data) {
        String filename = name.trim();
        int dot = filename.lastIndexOf('.');
        String base = dot > 0 ? filename.substring(0, dot).trim() : filename;
        if (filename.isBlank() || filename.length() > 255 || filename.matches("(?s).*[\\p{Cntrl}/\\\\].*")
                || filename.equals(".") || filename.equals("..")
                || base.equalsIgnoreCase("agent") || base.equalsIgnoreCase("readme"))
            throw BusinessException.badRequest("请使用普通文件名，不能包含路径或覆盖频道配置文件");
        if (data.length() > MAX_BASE64) throw BusinessException.badRequest("文件不能超过 5 MiB");
        try {
            byte[] bytes = Base64.getDecoder().decode(data);
            if (bytes.length == 0 || bytes.length > MAX_BYTES)
                throw BusinessException.badRequest("文件不能为空或超过 5 MiB");
            return new McpUpload(filename, bytes);
        } catch (IllegalArgumentException ex) {
            throw BusinessException.badRequest("文件必须使用标准 Base64 编码");
        }
    }

    @Override public String getName() { return "file"; }
    @Override public String getOriginalFilename() { return filename; }
    @Override public String getContentType() {
        return MediaTypeFactory.getMediaType(filename).orElse(MediaType.APPLICATION_OCTET_STREAM).toString();
    }
    @Override public boolean isEmpty() { return bytes.length == 0; }
    @Override public long getSize() { return bytes.length; }
    @Override public byte[] getBytes() { return bytes; }
    @Override public InputStream getInputStream() { return new ByteArrayInputStream(bytes); }
    @Override public void transferTo(File dest) throws IOException { Files.write(dest.toPath(), bytes); }
}
