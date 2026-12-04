package bao.gabriel.cognia.bot.service;

import bao.gabriel.cognia.bot.dto.BotChannelOption;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Read-only catalogue of channels a user may bind to a bot: owned personal
 * channels, team channels the user belongs to, and subscribed public channels.
 * Archived or deleted channels are never returned.
 */
@Service
@RequiredArgsConstructor
public class BotChannelCatalog {

    private static final String SQL = """
            SELECT c.id, c.name, c.slug, c.owner_type, c.owner_id, c.is_public,
                   CASE WHEN c.owner_type = 'USER' THEN COALESCE(u.nickname, u.username)
                        ELSE t.name END AS owner_name,
                   CASE WHEN c.owner_type = 'USER' THEN u.username ELSE t.slug END AS owner_slug,
                   CASE WHEN s.id IS NULL THEN FALSE ELSE TRUE END AS subscribed
            FROM kb_channel c
            LEFT JOIN sys_user u ON c.owner_type = 'USER' AND u.id = c.owner_id
            LEFT JOIN sys_team t ON c.owner_type = 'TEAM' AND t.id = c.owner_id AND t.is_deleted = FALSE
            LEFT JOIN kb_channel_subscription s ON s.channel_id = c.id AND s.user_id = ?
            WHERE c.archived = FALSE AND (
                (c.owner_type = 'USER' AND c.owner_id = ?)
                OR (c.owner_type = 'TEAM' AND EXISTS (
                    SELECT 1 FROM sys_team_member tm
                    WHERE tm.team_id = c.owner_id AND tm.user_id = ?))
                OR (c.is_public = TRUE AND s.id IS NOT NULL)
            )
            ORDER BY subscribed DESC, c.update_time DESC, c.id DESC
            """;

    private final JdbcTemplate jdbcTemplate;

    public List<BotChannelOption> eligible(Long userId) {
        if (userId == null) {
            return List.of();
        }
        return jdbcTemplate.query(SQL, (rs, rowNum) -> {
            String ownerType = rs.getString("owner_type");
            String ownerSlug = rs.getString("owner_slug");
            String slug = rs.getString("slug");
            String url = ownerSlug == null ? null : "/" + ownerSlug + "/" + slug;
            return new BotChannelOption(
                    rs.getLong("id"), rs.getString("name"), slug, ownerType, rs.getLong("owner_id"),
                    rs.getString("owner_name"), ownerSlug, rs.getBoolean("is_public"),
                    rs.getBoolean("subscribed"), url);
        }, userId, userId, userId);
    }


    /** Describe channels by id regardless of current eligibility, for bot detail display. */
    public Map<Long, BotChannelOption> describe(java.util.Collection<Long> channelIds) {
        if (channelIds == null || channelIds.isEmpty()) {
            return Map.of();
        }
        String placeholders = channelIds.stream().map(id -> "?").collect(Collectors.joining(","));
        String sql = """
                SELECT c.id, c.name, c.slug, c.owner_type, c.owner_id, c.is_public,
                       CASE WHEN c.owner_type = 'USER' THEN COALESCE(u.nickname, u.username)
                            ELSE t.name END AS owner_name,
                       CASE WHEN c.owner_type = 'USER' THEN u.username ELSE t.slug END AS owner_slug,
                       FALSE AS subscribed
                FROM kb_channel c
                LEFT JOIN sys_user u ON c.owner_type = 'USER' AND u.id = c.owner_id
                LEFT JOIN sys_team t ON c.owner_type = 'TEAM' AND t.id = c.owner_id AND t.is_deleted = FALSE
                WHERE c.id IN (%s)
                """.formatted(placeholders);
        Map<Long, BotChannelOption> map = new LinkedHashMap<>();
        jdbcTemplate.query(sql, rs -> {
            String ownerSlug = rs.getString("owner_slug");
            String slug = rs.getString("slug");
            BotChannelOption option = new BotChannelOption(
                    rs.getLong("id"), rs.getString("name"), slug, rs.getString("owner_type"),
                    rs.getLong("owner_id"), rs.getString("owner_name"), ownerSlug,
                    rs.getBoolean("is_public"), rs.getBoolean("subscribed"),
                    ownerSlug == null ? null : "/" + ownerSlug + "/" + slug);
            map.put(option.id(), option);
        }, channelIds.toArray());
        return map;
    }

    public Set<Long> eligibleIds(Long userId) {
        return eligible(userId).stream().map(BotChannelOption::id).collect(Collectors.toSet());
    }

    public Map<Long, BotChannelOption> eligibleById(Long userId) {
        Map<Long, BotChannelOption> map = new LinkedHashMap<>();
        for (BotChannelOption option : eligible(userId)) {
            map.put(option.id(), option);
        }
        return map;
    }

    public void validateSelection(Long userId, List<Long> channelIds) {
        if (channelIds == null || channelIds.isEmpty()) {
            return;
        }
        Set<Long> eligible = eligibleIds(userId);
        List<Long> invalid = channelIds.stream().filter(id -> id == null || !eligible.contains(id)).toList();
        if (!invalid.isEmpty()) {
            throw bao.gabriel.cognia.common.exception.BusinessException.badRequest(
                    "只能绑定自己的频道或已订阅的公开频道");
        }
    }
}
