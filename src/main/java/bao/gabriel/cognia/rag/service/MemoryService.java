package bao.gabriel.cognia.rag.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.service.PromptTemplates;
import bao.gabriel.cognia.system.service.ToolSettingService;
import com.alibaba.fastjson2.JSON;
import com.alibaba.fastjson2.JSONObject;
import lombok.RequiredArgsConstructor;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.util.*;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
public class MemoryService {
    private final JdbcTemplate db;
    private final StringRedisTemplate redis;
    private final ToolSettingService tools;
    private final PromptTemplates prompts;
    private static final List<String> TOOLS = bao.gabriel.cognia.system.entity.ToolSetting.MEMORY_TOOLS;
    private static final Pattern SECRET = Pattern.compile(
            "(?i)密码|口令|密钥|验证码|私钥|银行卡|身份证|令牌|password|passphrase|api[ _-]?key|secret|token\\b|bearer\\s|private key|sk-[a-z0-9_-]{12,}|[?&]key=");
    private static final Pattern EXPLICIT = Pattern.compile(
            "(?i)^(?:请|帮我|请帮我|please\\s+)?(?:记住|记一下|我偏好|我习惯|我喜欢|以后请|今后请|remember (?:that )?|i prefer |always )");
    private static final Pattern NO_SAVE = Pattern.compile(
            "(?i)(?:不要|别|不用|无需|禁止)(?:再|把.{0,24})?(?:记住|记忆|保存到记忆|写入记忆)|(?:do not|don't|never) (?:remember|memorize|save to memory)");
    private static final Pattern LOCAL = Pattern.compile("(?i)项目|工作空间|仓库|工程|代码库|本地目录|workspace|project|repository|repo\\b");
    private static final String VISIBLE = "user_id=? AND (scope='preference' OR workspace_id=? OR conversation_id=?)";

    public record Manual(String id, String workspaceId, String content, int version) {}
    public record Settings(boolean enabled, List<Manual> items) {}
    public record Session(long user, long conversation, String workspace, long message, long revision) {}
    public record Note(String id, int version, String scope, boolean manual, String content) {}

    public Settings settings(long user) {
        boolean enabled = Boolean.TRUE.equals(db.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM chat_memory_setting WHERE user_id=? AND enabled)", Boolean.class, user));
        return new Settings(enabled, db.query("""
                SELECT id, workspace_id, content, version FROM chat_memory
                WHERE user_id=? AND manual ORDER BY updated_at DESC, id DESC
                """, (r,i) -> new Manual(r.getString(1), r.getString(2), r.getString(3), r.getInt(4)), user));
    }

    public void toggle(long user, boolean enabled) {
        db.update("""
                INSERT INTO chat_memory_setting(user_id, enabled) VALUES (?,?)
                ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled, revision=chat_memory_setting.revision+1
                WHERE chat_memory_setting.enabled IS DISTINCT FROM excluded.enabled
                """, user, enabled);
    }

    private static String validate(String content) {
        if (content == null || content.isBlank() || content.length() > 600 || content.indexOf(0) >= 0)
            throw BusinessException.badRequest("记忆内容应为 1 至 600 个字符");
        if (SECRET.matcher(content).find()) throw BusinessException.badRequest("请勿将密码、密钥或身份凭据保存到记忆中");
        return content.strip();
    }

    @Transactional
    public void manual(long user, Long id, String workspace, String content, Integer version) {
        if (workspace != null && !workspace.matches("default|legacy|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}"))
            throw BusinessException.badRequest("工作空间标识无效");
        String text = validate(content);
        String scope = workspace == null ? "preference" : "workspace";
        db.queryForObject("SELECT id FROM sys_user WHERE id=? FOR UPDATE", Long.class, user);
        if (id == null) {
            if (db.queryForObject("SELECT count(*) FROM chat_memory WHERE user_id=? AND manual", Integer.class, user) >= 100)
                throw BusinessException.badRequest("最多可保存 100 条手动记忆");
            db.update("INSERT INTO chat_memory(user_id,manual,scope,workspace_id,content) VALUES (?,true,?,?,?)",
                    user, scope, workspace, text);
        } else {
            changed(db.update("""
                    UPDATE chat_memory SET content=?, scope=?, workspace_id=?, updated_at=now(), version=version+1
                    WHERE id=? AND user_id=? AND manual AND version=?
                    """, text, scope, workspace, id, user, version));
        }
    }

    public void remove(long user, long id, int version) {
        changed(db.update("DELETE FROM chat_memory WHERE id=? AND user_id=? AND manual AND version=?", id,user,version));
    }

    private static void changed(int count) {
        if (count != 1) throw BusinessException.conflict("记忆已变更或不可编辑，请刷新后重试");
    }

    public void resetWorkspace(long user, String workspace) {
        db.update("DELETE FROM chat_memory WHERE user_id=? AND workspace_id=?", user, workspace);
    }

    // The persisted conversation is authoritative, including after a move.
    public Session session(long user, String publicId) {
        if (publicId == null || publicId.isBlank()) return null;
        return db.query("""
                SELECT c.id, c.workspace_id, m.id, s.revision FROM chat_conversation c
                JOIN chat_memory_setting s ON s.user_id=c.user_id AND s.enabled
                JOIN LATERAL (SELECT id,role FROM chat_message WHERE conversation_id=c.id ORDER BY id DESC LIMIT 1) m
                  ON m.role='user'
                WHERE c.user_id=? AND c.public_id=? AND NOT c.archived
                """, (r,i) -> new Session(user,r.getLong(1),r.getString(2),r.getLong(3),r.getLong(4)),user,publicId)
                .stream().findFirst().orElse(null);
    }

    public List<Object> definitions(long user, String publicId) {
        if (session(user,publicId) == null) return List.of();
        var disabled = tools.getSetting().disabledNames();
        var result = new ArrayList<Object>();
        for (String name : TOOLS) {
            if (disabled.contains(name)) continue;
            var content = Map.of("type","string","maxLength",600);
            var schema = switch (name) {
                case "memory_search" -> Map.of("query",Map.of("type","string","maxLength",80));
                case "memory_append" -> Map.of("scope",Map.of("type","string","enum",List.of("preference","workspace","task")), "content",content);
                default -> Map.of("id",Map.of("type","string"),"version",Map.of("type","integer"),"content",content);
            };
            result.add(Map.of("type","function","function",Map.of("name",name,"description",prompts.text(name),
                    "parameters",Map.of("type","object","properties",schema, "additionalProperties",false,
                            "required",name.equals("memory_search") ? List.of() : schema.keySet().stream().sorted().toList()))));
        }
        return result;
    }

    private List<Note> notes(Session s, String query, int limit) {
        return db.query("""
                SELECT id,version,scope,manual,content FROM (
                  SELECT *, row_number() OVER (PARTITION BY manual,scope ORDER BY updated_at DESC,id DESC) AS rank
                  FROM chat_memory WHERE %s AND strpos(lower(content),lower(?))>0
                ) n ORDER BY rank,manual DESC,scope DESC LIMIT ?
                """.formatted(VISIBLE), (r,i) -> new Note(r.getString(1),r.getInt(2),r.getString(3),r.getBoolean(4),r.getString(5)),
                s.user(),s.workspace(),s.conversation(),query,limit);
    }

    private static final Pattern KEYWORDS = Pattern.compile("[a-z0-9_]{2,}|(?=([\\p{IsHan}]{2}))");

    // Keyword overlap (Chinese bigrams and Latin words) boosts relevant older notes.
    // Stable sorting preserves recency and scope diversity for tied scores.
    public String context(Session s, String question) {
        if (s == null) return "";
        var keywords = new LinkedHashSet<String>();
        var matcher = KEYWORDS.matcher(clip(question,1024).toLowerCase(Locale.ROOT));
        while (matcher.find() && keywords.size() < 64)
            keywords.add(matcher.group(1) == null ? matcher.group() : matcher.group(1));
        var candidates = notes(s,"",260);
        var scores = new HashMap<String,Integer>();
        for (var note : candidates) {
            String text = note.content().toLowerCase(Locale.ROOT);
            int matches = (int)keywords.stream().filter(text::contains).limit(6).count();
            scores.put(note.id(), matches + (note.manual() ? 2 : 0) + (note.scope().equals("checkpoint") ? 4 : 0));
        }
        candidates.sort(Comparator.comparingInt((Note n) -> scores.get(n.id())).reversed());
        var selected = new ArrayList<Note>();
        int remaining = 3400;
        for (var entry : candidates) {
            int length = JSON.toJSONString(entry).length()+1;
            if (length > remaining) continue;
            remaining -= length;
            selected.add(entry);
        }
        return selected.isEmpty() ? "" : prompts.render("memoryContext", Map.of("notes", JSON.toJSONString(selected)));
    }

    private static String key(long user, UUID ticket) {
        return "chat:memory:" + user + ":" + ticket;
    }

    // The renderer can redeem the exact planned action once, never send replacement arguments.
    public UUID propose(Session s, String question, String output) {
        if (s == null || !output.contains("memory_") || output.length() > 8192) return null;
        String json = output.strip().replaceFirst("^\\x60{3}(?:json)?\\s*", "").replaceFirst("\\x60{3}$", "");
        if (!JSON.isValidObject(json)) return null;
        var action = JSON.parseObject(json);
        String name = action.getString("tool");
        if (name == null || !TOOLS.contains(name) || !(action.get("arguments") instanceof JSONObject args)
                || tools.disabled(name) || SECRET.matcher(args.toJSONString()).find()) return null;
        if (!"memory_search".equals(name) && NO_SAVE.matcher(question).find()) return null;
        var ticket = UUID.randomUUID();
        redis.opsForValue().set(key(s.user(),ticket), JSON.toJSONString(Map.of("session",s,"name",name,"args",args)), Duration.ofMinutes(2));
        return ticket;
    }

    @Transactional
    public String execute(long user, String publicId, long message, String name, UUID ticket) {
        String payload = redis.opsForValue().getAndDelete(key(user,ticket));
        if (payload == null) throw BusinessException.forbidden("记忆操作已失效");
        var proposal = JSON.parseObject(payload);
        var s = proposal.getObject("session",Session.class);
        if (!name.equals(proposal.getString("name")) || !TOOLS.contains(name) || tools.disabled(name)
                || user != s.user() || message != s.message() || !lock(s) || !s.equals(session(user,publicId)))
            throw BusinessException.forbidden("记忆已关闭、工具已停用或对话已变更");
        var args = proposal.getJSONObject("args");
        if (name.equals("memory_search")) {
            String q = args.getString("query");
            if (q != null && q.length()>80) throw BusinessException.badRequest("搜索内容过长");
            return JSON.toJSONString(notes(s,q == null ? "" : q.strip(),24));
        }
        String text = validate(args.getString("content"));
        if (name.equals("memory_append")) {
            String scope = args.getString("scope");
            if (scope == null || !Set.of("preference","workspace","task").contains(scope))
                throw BusinessException.badRequest("无效的记忆范围");
            append(s,scope,text);
        } else {
            changed(db.update("""
                    UPDATE chat_memory SET content=?, updated_at=now(), version=version+1
                    WHERE id=? AND version=? AND NOT manual AND scope<>'checkpoint' AND
                    """ + VISIBLE, text,args.getLong("id"),args.getInteger("version"),user,s.workspace(),s.conversation()));
        }
        return "记忆已保存";
    }

    private boolean lock(Session s) {
        return !db.queryForList("""
                SELECT s.user_id FROM chat_memory_setting s JOIN chat_conversation c ON c.user_id=s.user_id
                WHERE s.user_id=? AND s.enabled AND s.revision=? AND c.id=? AND c.workspace_id=? AND NOT c.archived
                FOR UPDATE OF s,c
                """, Long.class,s.user(),s.revision(),s.conversation(),s.workspace()).isEmpty();
    }

    private void append(Session s, String scope, String text) {
        String workspace = scope.equals("workspace") ? s.workspace() : null;
        Long conversation = scope.equals("task") ? s.conversation() : null;
        int inserted = db.update("""
                INSERT INTO chat_memory(user_id,manual,scope,workspace_id,conversation_id,content)
                SELECT ?,false,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM chat_memory WHERE scope=? AND content=? AND
                """ + VISIBLE + ")",s.user(),scope,workspace,conversation,text,scope,text,s.user(),s.workspace(),s.conversation());
        if (inserted > 0) db.update("""
                DELETE FROM chat_memory WHERE id IN (SELECT id FROM chat_memory WHERE user_id=? AND NOT manual
                AND scope=? AND workspace_id IS NOT DISTINCT FROM ? AND conversation_id IS NOT DISTINCT FROM ?
                ORDER BY updated_at DESC,id DESC OFFSET 50)
                """,s.user(),scope,workspace,conversation);
    }

    @Transactional
    public void remember(Session s, long assistantId, String question, String answer, boolean agent) {
        if (s == null || question == null || answer.isBlank() || SECRET.matcher(question).find()
                || NO_SAVE.matcher(question).find() || !lock(s)) return;
        // Ordinary chat learns explicit, short preferences without another model request.
        if (!agent && question.length() <= 300 && EXPLICIT.matcher(question.strip()).find()
                && !question.contains("\n") && !question.contains("\u0060")) {
            String scope = LOCAL.matcher(question).find() ? "workspace" : "preference";
            append(s,scope,question.strip());
        }
        if (SECRET.matcher(answer).find() || question.length()+answer.length()<120 && !agent) return;
        String content = clip(question,180) + "\n" + progressSummary(answer);
        db.update("""
                INSERT INTO chat_memory(user_id,manual,scope,conversation_id,message_id,content)
                VALUES (?,false,'checkpoint',?,?,?)
                ON CONFLICT(conversation_id) WHERE scope='checkpoint' DO UPDATE SET
                  message_id=excluded.message_id,content=excluded.content,updated_at=now(),version=chat_memory.version+1
                  WHERE chat_memory.message_id < excluded.message_id
                """,s.user(),s.conversation(),assistantId,content);
    }

    private static String progressSummary(String answer) {
        // Keep the outcome and the next step, excluding fenced code and inline data.
        String clean = answer.replaceAll("(?s)\\x60{3}.*?\\x60{3}", "…")
                .replaceAll("data:[^\\s]+", "…").strip();
        if (clean.length() <= 410) return clean;
        int start = clean.length() - 155;
        if (Character.isLowSurrogate(clean.charAt(start))) start++;
        return clip(clean,250) + "\n" + clean.substring(start);
    }

    private static String clip(String text,int length) {
        if (text.length()<=length) return text;
        int end = Character.isHighSurrogate(text.charAt(length-1)) ? length-1 : length;
        return text.substring(0,end) + "…";
    }
}
