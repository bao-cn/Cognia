package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.api.PageResult;
import bao.gabriel.cognia.common.exception.BusinessException;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.ArrayList;

@Service
@RequiredArgsConstructor
public class AdminSkillService {
    private final JdbcTemplate jdbc;

    public record Entry(String id, String ownerType, String ownerSlug, String name,
                        boolean isPublic, boolean enabled, long subscribers, String publicInstructions) {}

    public PageResult<Entry> page(int page, int size, String keyword, Boolean isPublic, Boolean enabled) {
        var args = new ArrayList<Object>();
        String filter = """
                FROM kb_skill s
                LEFT JOIN sys_user u ON s.owner_type='USER' AND u.id=s.owner_id AND NOT u.is_deleted
                LEFT JOIN sys_team t ON s.owner_type='TEAM' AND t.id=s.owner_id AND NOT t.is_deleted
                WHERE NOT s.is_deleted AND (u.id IS NOT NULL OR t.id IS NOT NULL)
                """;
        if (!keyword.isBlank()) {
            filter += " AND strpos(lower(s.name || ' ' || coalesce(u.username,t.slug)), lower(?)) > 0";
            args.add(keyword.strip());
        }
        if (isPublic != null) {
            filter += " AND s.is_public=?";
            args.add(isPublic);
        }
        if (enabled != null) {
            filter += " AND s.enabled=?";
            args.add(enabled);
        }
        long total = jdbc.queryForObject("SELECT count(*) " + filter, Long.class, args.toArray());
        args.add(size);
        args.add((page - 1L) * size);
        // Private instructions never leave their owner space, even for administrators.
        var rows = jdbc.query("""
                SELECT s.id, s.owner_type, coalesce(u.username,t.slug) AS slug, s.name,
                       s.is_public, s.enabled, CASE WHEN s.is_public THEN s.instructions END AS preview,
                       (SELECT count(*) FROM kb_skill_subscription sub WHERE sub.skill_id=s.id) AS subscribers
                """ + filter + " ORDER BY s.update_time DESC, s.id DESC LIMIT ? OFFSET ?",
                (rs, i) -> new Entry(rs.getString("id"), rs.getString("owner_type"), rs.getString("slug"),
                        rs.getString("name"), rs.getBoolean("is_public"), rs.getBoolean("enabled"),
                        rs.getLong("subscribers"), rs.getString("preview")), args.toArray());
        return PageResult.of(rows, total, page, size);
    }

    public void setEnabled(Long id, boolean enabled) {
        if (jdbc.update("UPDATE kb_skill SET enabled=?, update_time=now() WHERE id=? AND NOT is_deleted",
                enabled, id) != 1) throw BusinessException.notFound("技能不存在");
    }
}
