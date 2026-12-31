package bao.gabriel.cognia.mcp;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.mcp.McpGrants.Identity;
import bao.gabriel.cognia.system.dto.channel.*;
import bao.gabriel.cognia.system.service.ChannelService;
import bao.gabriel.cognia.system.service.DiscoverService;
import bao.gabriel.cognia.system.service.TeamService;
import jakarta.validation.Validator;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

import java.util.*;
import java.util.function.BiFunction;

import static bao.gabriel.cognia.mcp.McpOAuth.*;

/** Closed registry. Neither Spring AI tools nor arbitrary Cognia endpoints are callable here. */
@Service
class McpTools {
    private final ChannelService channels;
    private final Validator validator;
    private final List<Tool> tools;

    record Field(String name, int max, boolean required) {
        static Field id(String key) { return new Field(key, 19, true); }
        static Field optionalId(String key) { return new Field(key, 19, false); }
    }

    record Tool(String name, String description, String scope, String permission,
                BiFunction<Long, Args, Object> run, Field... fields) {
        boolean allowed(Identity identity) {
            return identity.scopes().contains(scope)
                    && (!READ.equals(scope) || identity.user().hasPermission("channel:read"))
                    && (permission == null || identity.user().hasPermission(permission));
        }

        Map<String, Object> schema() {
            Map<String, Object> properties = new LinkedHashMap<>();
            List<String> required = new ArrayList<>();
            for (var field : fields) {
                properties.put(field.name(), Map.of("type", "string", "maxLength", field.max()));
                if (field.required()) required.add(field.name());
            }
            return Map.of("name", name, "description", description, "inputSchema", Map.of(
                    "type", "object", "properties", properties, "required", required, "additionalProperties", false),
                    "annotations", Map.of("readOnlyHint", READ.equals(scope)));
        }

        Object execute(Identity identity, JsonNode arguments) {
            if (!allowed(identity)) throw BusinessException.forbidden("没有执行该工具的权限");
            if (!arguments.isObject()) throw BusinessException.badRequest("工具参数必须为对象");
            Map<String, String> args = new HashMap<>();
            for (Field field : fields) {
                var value = arguments.get(field.name());
                if (value == null && !field.required()) continue;
                if (value == null || !value.isString() || value.asString().length() > field.max())
                    throw BusinessException.badRequest("参数缺失或不合法：" + field.name());
                args.put(field.name(), value.asString());
            }
            if (args.size() != arguments.size()) throw BusinessException.badRequest("存在未知参数");
            return run.apply(identity.user().getUserId(), new Args(args));
        }
    }

    record Args(Map<String,String> values) {
        String text(String key) { return values.get(key); }
        Long id(String key) {
            String value = text(key);
            if (value == null) return null;
            try {
                if (value.matches("[1-9][0-9]{0,18}")) return Long.valueOf(value);
            } catch (NumberFormatException ignored) { }
            throw BusinessException.badRequest("无效的 ID：" + key);
        }
        Long channel() { return id("channelId"); }
    }

    McpTools(ChannelService channels, DiscoverService discover, TeamService teams, Validator validator) {
        this.channels = channels;
        this.validator = validator;
        var channelId = Field.id("channelId");
        var teamId = Field.optionalId("teamId");
        var folderId = Field.optionalId("folderId");
        var name = new Field("name", 64, true);
        var description = new Field("description", 512, false);
        tools = List.of(
            new Tool("list_subscriptions", "列出我订阅的可见频道", READ, null,
                (user, a) -> discover.subscriptions(user).stream()
                        .filter(c -> c.isPublic() || channels.canRead(Long.valueOf(c.id()), user))
                        .map(c -> new Summary(c.id(), c.ownerType(), c.ownerId(), c.ownerName(), c.name(),
                                c.slug(), c.description(), c.isPublic(), c.documentCount())).toList()),
            new Tool("list_teams", "列出我加入的团队及所属角色", READ, null,
                (user, a) -> teams.myTeams(user).stream()
                        .map(t -> Map.of("id", t.id(), "name", t.name(), "role", t.role())).toList()),
            new Tool("list_channels", "列出个人频道，指定 teamId 时列出团队可见频道", READ, null,
                (user, a) -> {
                    Long team = a.id("teamId");
                    return channels.list(team == null ? "USER" : "TEAM", team == null ? user : team, user)
                            .stream().map(McpTools::summary).toList();
                }, teamId),
            new Tool("get_channel", "查看频道、文件夹和文档目录", READ, "document:read",
                (user, a) -> {
                    var d = channels.detail(a.channel(), user);
                    return Map.of("channel", summary(d.channel()), "folders", d.folders(),
                            "documents", d.documents().stream().map(McpTools::document).toList(),
                            "canWrite", d.canWrite(), "canManage", d.canManage());
                }, channelId),
            new Tool("list_documents", "列出频道文档，可按文件夹过滤", READ, "document:read",
                (user, a) -> channels.documents(a.channel(), user, a.id("folderId")).stream()
                        .map(McpTools::document).toList(), channelId, folderId),
            new Tool("read_document", "读取不超过 1 MiB 的 Markdown 或纯文本文档", READ, "document:read",
                this::read, channelId, Field.id("documentId")),
            new Tool("subscribe_channel", "订阅公开频道", SUBSCRIBE, null,
                (user, a) -> { discover.subscribe(a.channel(), user); return Map.of("subscribed", true); }, channelId),
            new Tool("unsubscribe_channel", "取消订阅频道", SUBSCRIBE, null,
                (user, a) -> { discover.unsubscribe(a.channel(), user); return Map.of("subscribed", false); }, channelId),
            new Tool("create_channel", "创建私密频道，默认归个人，团队频道需填写 teamId", MANAGE, "channel:create",
                (user, a) -> summary(channels.create(user, valid(new CreateChannelRequest(
                        a.id("teamId") == null ? "USER" : "TEAM", a.id("teamId"), a.text("name"),
                        a.text("slug"), a.text("description"), false)))),
                    name, new Field("slug", 63, true), description, teamId),
            new Tool("update_channel", "替换频道名称与简介，传空字符串清空简介", MANAGE, null,
                (user, a) -> summary(channels.update(user, a.channel(), valid(new UpdateChannelRequest(
                        a.text("name"), a.text("description"), null, null, null)))),
                    channelId, name, new Field("description", 512, true)),
            new Tool("create_folder", "创建频道文件夹，可指定父目录", UPLOAD, "document:upload",
                (user, a) -> channels.createFolder(user, a.channel(), valid(new CreateFolderRequest(
                        a.id("parentId"), folderName(a.text("name"))))), channelId,
                    new Field("name", 128, true), Field.optionalId("parentId")),
            new Tool("upload_file", "上传普通文件，最大 5 MiB。contentBase64 为标准 Base64，不含 data URL 前缀",
                UPLOAD, "document:upload",
                (user, a) -> document(channels.uploadDocument(user, a.channel(), a.id("folderId"),
                        McpUpload.decode(a.text("filename"), a.text("contentBase64")), a.text("title"), null, null, null)),
                    channelId, folderId, new Field("filename", 255, true), new Field("contentBase64", McpUpload.MAX_BASE64, true),
                    new Field("title", 255, false))
        );
    }

    List<Map<String, Object>> list(Identity identity) {
        return tools.stream().filter(tool -> tool.allowed(identity)).map(Tool::schema).toList();
    }

    Tool find(String name) {
        return tools.stream().filter(tool -> tool.name().equals(name)).findFirst().orElse(null);
    }

    private <T> T valid(T request) {
        var errors = validator.validate(request);
        if (!errors.isEmpty()) throw BusinessException.badRequest(errors.iterator().next().getMessage());
        return request;
    }

    private static String folderName(String name) {
        if (name.trim().equals(".") || name.contains("..") || name.matches("(?s).*[\\p{Cntrl}/\\\\].*"))
            throw BusinessException.badRequest("文件夹名称不合法");
        return name;
    }

    private Object read(Long user, Args args) {
        long id = args.id("documentId");
        var doc = channels.documents(args.channel(), user, null).stream()
                .filter(d -> String.valueOf(id).equals(d.id())).findFirst()
                .orElseThrow(() -> BusinessException.notFound("文档不存在"));
        if (doc.size() > 1024 * 1024 || !doc.name().matches("(?i).+\\.(md|markdown|txt)"))
            throw BusinessException.badRequest("仅支持 1 MiB 以内的 Markdown 或纯文本");
        return channels.readDocumentMarkdown(args.channel(), id, user);
    }

    // Project fields explicitly: no storage keys, agent configuration, or ingestion diagnostics.
    record Summary(String id, String ownerType, String ownerId, String ownerName, String name, String slug,
                   String description, boolean isPublic, long documentCount) {}
    private static Summary summary(ChannelSummaryResponse c) {
        return new Summary(c.id(), c.ownerType(), c.ownerId(), c.ownerName(), c.name(), c.slug(),
                c.description(), c.isPublic(), c.documentCount());
    }
    record Document(String id, String name, String folderId, long size, String contentType, String status, String title) {}
    private static Document document(ChannelDocumentResponse d) {
        return new Document(d.id(), d.name(), d.folderId(), d.size(), d.contentType(), d.status(), d.title());
    }
}
