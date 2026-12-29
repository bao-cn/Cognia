package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import jakarta.validation.constraints.*;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import bao.gabriel.cognia.system.dto.chat.SkillReference;

@Service
@RequiredArgsConstructor
public class SkillService {
    private final JdbcTemplate jdbc;

    public record Draft(@Pattern(regexp = "USER|TEAM") @NotNull String ownerType, @NotNull @Positive Long ownerId,
                        @NotBlank @Size(max = 80) String name, @Size(max = 300) String description,
                        @NotBlank @Size(max = 12000) String instructions, @NotNull Boolean isPublic) {}

    public record Skill(String id, String ownerType, String ownerId, String ownerSlug, String name,
                        String description, String instructions, boolean isPublic, boolean member,
                        boolean canEdit, boolean subscribed, boolean enabled, boolean builtin) {
        public boolean usable() {
            return enabled && (member || (isPublic && subscribed));
        }
    }

    // Owner tombstones and current team membership are checked even on chat requests.
    private static final String VISIBLE = """
            SELECT s.*, coalesce(u.username, t.slug) AS slug,
                   (u.id IS NOT NULL AND u.id = ? OR m.user_id IS NOT NULL) AS member,
                   (u.id = ? OR m.role IN ('OWNER','MANAGER','EDITOR','MAINTAINER')) AS can_edit,
                   sub.user_id IS NOT NULL AS subscribed
            FROM kb_skill s
            LEFT JOIN sys_user u ON s.owner_type='USER' AND u.id=s.owner_id AND NOT u.is_deleted
            LEFT JOIN sys_team t ON s.owner_type='TEAM' AND t.id=s.owner_id AND NOT t.is_deleted
            LEFT JOIN sys_team_member m ON m.team_id=t.id AND m.user_id=?
            LEFT JOIN kb_skill_subscription sub ON sub.skill_id=s.id AND sub.user_id=?
            WHERE NOT s.is_deleted AND (u.id IS NOT NULL OR t.id IS NOT NULL)
              AND ((s.is_public AND s.enabled) OR u.id=? OR m.user_id IS NOT NULL)
            """;

    private List<Skill> query(Long viewer, String filter, Object... params) {
        var args = new java.util.ArrayList<Object>(java.util.Collections.nCopies(5, viewer));
        java.util.Collections.addAll(args, params);
        return jdbc.query(VISIBLE + filter, (rs, i) -> new Skill(
                rs.getString("id"), rs.getString("owner_type"), rs.getString("owner_id"),
                rs.getString("slug"), rs.getString("name"), rs.getString("description"),
                rs.getString("instructions"), rs.getBoolean("is_public"), rs.getBoolean("member"),
                rs.getBoolean("can_edit"), rs.getBoolean("subscribed"), rs.getBoolean("enabled"),
                rs.getString("builtin_key") != null), args.toArray());
    }

    public List<Skill> list(Long viewer, String ownerType, Long ownerId, boolean discover) {
        if (!discover && (ownerType == null || ("USER".equals(ownerType) && viewer.equals(ownerId)))) {
            StarterSkills.provision(jdbc, viewer);
        }
        String order = " ORDER BY s.update_time DESC, s.id DESC";
        if (ownerType != null && ownerId != null) {
            return query(viewer, " AND s.owner_type=? AND s.owner_id=?" + order, ownerType, ownerId);
        }
        return discover ? query(viewer, " AND s.is_public AND s.enabled" + order)
                : query(viewer, " AND (u.id=? OR m.user_id IS NOT NULL OR sub.user_id IS NOT NULL)" + order, viewer);
    }

    private Skill get(Long viewer, Long id, boolean lock) {
        return query(viewer, " AND s.id=?" + (lock ? " FOR UPDATE OF s" : ""), id).stream()
                .findFirst().orElseThrow(() -> BusinessException.notFound("技能不存在或无权访问"));
    }

    public String instructions(Long viewer, Long id) {
        Skill skill = get(viewer, id, false);
        if (!skill.enabled()) throw BusinessException.forbidden("该技能已停用");
        if (!skill.usable()) throw BusinessException.forbidden("请先订阅该公开技能");
        return skill.instructions();
    }

    public String resolveInstructions(Long viewer, Long legacyId, List<SkillReference> refs, String question) {
        if (refs == null || refs.isEmpty()) return legacyId == null ? null : instructions(viewer, legacyId);
        var seen = new java.util.HashSet<String>();
        var result = new StringBuilder();
        int end = 0;
        for (var ref : refs) {
            String label = "/" + ref.name();
            if (ref.start() < end || !question.startsWith(label, ref.start())) {
                throw BusinessException.badRequest("技能引用位置无效，请重新插入技能");
            }
            end = ref.start() + label.length();
            if (!seen.add(ref.id())) continue;
            String body;
            if (ref.id().startsWith("local-")) {
                body = ref.localInstructions();
                if (body == null || body.isBlank()) throw BusinessException.badRequest("本机技能不可用，请重新选择");
            } else {
                // Never accept client instructions on behalf of a team or subscribed skill.
                try {
                    body = instructions(viewer, Long.parseLong(ref.id()));
                } catch (NumberFormatException ex) {
                    throw BusinessException.badRequest("技能标识无效");
                }
            }
            if (!result.isEmpty()) result.append("\n\n");
            result.append(label).append("\n").append(body);
            if (result.length() > 48000) throw BusinessException.badRequest("所选技能指令过长，请减少技能数量");
        }
        return result.toString();
    }

    private void requireWriter(Long viewer, String type, Long owner) {
        boolean allowed = "USER".equals(type) ? viewer.equals(owner) : Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM sys_team_member m JOIN sys_team t ON m.team_id=t.id
                WHERE NOT t.is_deleted AND m.team_id=? AND m.user_id=?
                AND m.role IN ('OWNER','MANAGER','EDITOR','MAINTAINER'))
                """, Boolean.class, owner, viewer));
        if (!allowed) throw BusinessException.forbidden("没有此空间的技能编辑权限");
    }

    @Transactional
    public Skill save(Long viewer, Long id, Draft draft) {
        String description = draft.description() == null ? "" : draft.description().strip();
        try {
            if (id == null) {
                requireWriter(viewer, draft.ownerType(), draft.ownerId());
                id = jdbc.queryForObject("""
                        INSERT INTO kb_skill(owner_type, owner_id, name, description, instructions, is_public)
                        VALUES (?,?,?,?,?,?) RETURNING id
                        """, Long.class, draft.ownerType(), draft.ownerId(), draft.name().strip(),
                        description, draft.instructions().strip(), draft.isPublic());
            } else {
                Skill current = get(viewer, id, true);
                if (!current.canEdit() || !current.ownerType().equals(draft.ownerType())
                        || !current.ownerId().equals(draft.ownerId().toString())) {
                    throw BusinessException.forbidden("无权编辑或更换技能所属空间");
                }
                jdbc.update("""
                        UPDATE kb_skill SET name=?, description=?, instructions=?, is_public=?, update_time=now()
                        WHERE id=?
                        """, draft.name().strip(), description, draft.instructions().strip(), draft.isPublic(), id);
                if (!draft.isPublic()) clearSubscriptions(id);
            }
        } catch (DuplicateKeyException ex) {
            throw BusinessException.conflict("该空间已有同名技能");
        }
        return get(viewer, id, false);
    }

    @Transactional
    public void delete(Long viewer, Long id) {
        if (!get(viewer, id, true).canEdit()) throw BusinessException.forbidden("没有删除权限");
        jdbc.update("UPDATE kb_skill SET is_deleted=true, update_time=now() WHERE id=?", id);
        clearSubscriptions(id);
    }

    private void clearSubscriptions(Long id) {
        jdbc.update("DELETE FROM kb_skill_subscription WHERE skill_id=?", id);
    }

    @Transactional
    public void subscribe(Long viewer, Long id, boolean enabled) {
        if (enabled) {
            Skill current = get(viewer, id, true);
            if (!current.enabled() || !current.isPublic() || current.member()) throw BusinessException.badRequest("仅可订阅其他空间的公开技能");
            jdbc.update("INSERT INTO kb_skill_subscription(skill_id,user_id) VALUES (?,?) ON CONFLICT DO NOTHING",
                    id, viewer);
        } else {
            jdbc.update("DELETE FROM kb_skill_subscription WHERE skill_id=? AND user_id=?", id, viewer);
        }
    }
}
