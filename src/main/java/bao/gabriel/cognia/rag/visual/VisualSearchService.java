package bao.gabriel.cognia.rag.visual;

import bao.gabriel.cognia.rag.dto.RetrievedChunk;
import bao.gabriel.cognia.system.entity.RagSetting;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.*;

@Service
@Slf4j
@RequiredArgsConstructor
public class VisualSearchService {
    public static final String CHANNEL_ACCESS = """
            AND (c.is_public = TRUE
                 OR (c.owner_type = 'USER' AND c.owner_id = :viewerId)
                 OR (c.owner_type = 'TEAM' AND EXISTS (
                    SELECT 1 FROM sys_team_member tm WHERE tm.team_id = c.owner_id AND tm.user_id = :viewerId)))
            """;
    private static final String VISIBLE = """
            FROM document_visual v
            JOIN kb_document d ON d.id = v.document_id AND d.status = 'READY' AND d.version = v.version
            JOIN kb_channel c ON c.id = d.channel_id
            WHERE v.model_id = :model
            """ + CHANNEL_ACCESS;
    private final VisualEmbeddingService encoder;
    private final NamedParameterJdbcTemplate db;
    private final VisualIndexService index;

    public List<RetrievedChunk> search(RagSetting setting, String query, String imageUrl, Long viewerId,
                                       List<Long> channels, int limit) {
        if (!setting.visualEmbeddingEnabled()) return List.of();
        try {
            var model = encoder.resolve(setting.getVisualEmbeddingModelId());
            int dim = model.dimension();
            var params = new MapSqlParameterSource().addValue("model", model.id())
                    .addValue("viewerId", viewerId == null ? -1L : viewerId).addValue("limit", limit);
            // Integer dimension validated by the encoder. Use a literal to match the partial index predicate.
            String scope = VISIBLE + " AND v.dimension = " + dim;
            if (channels != null && !channels.isEmpty()) {
                scope += " AND d.channel_id IN (:channels)";
                params.addValue("channels", channels);
            }
            if (!Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 " + scope + ")", params, Boolean.class))) {
                return List.of();
            }
            params.addValue("query", encoder.query(model, query, imageUrl));
            String order = " ORDER BY v.embedding::vector(" + dim + ") <=> CAST(:query AS vector) LIMIT :limit";
            String sql = """
                    SELECT v.id, v.page_number, v.image_index, d.id AS document_id, d.name, d.title,
                           d.author, d.document_type, d.object_key, d.expiration_time, d.channel_id,
                           c.name AS channel_name, c.slug, c.owner_type, c.owner_id, c.is_public,
                           (SELECT left(dc.chunk_text, 800) FROM document_chunk dc
                             WHERE dc.document_id = d.id AND dc.version = d.version
                               AND dc.page_number = v.page_number AND dc.embedding_status = 'READY'
                             ORDER BY dc.chunk_index LIMIT 1) AS page_text
                    """ + scope + order;
            return db.query(sql, params, (rs, row) -> {
                var expiry = rs.getObject("expiration_time", LocalDateTime.class);
                int ordinal = rs.getInt("image_index");
                String text = "图片 " + ordinal + " · " + rs.getString("name");
                if (rs.getString("page_text") != null) text += "\n同页文字：" + rs.getString("page_text");
                return new RetrievedChunk(-rs.getLong("id"), rs.getLong("document_id"), rs.getLong("channel_id"),
                        rs.getString("channel_name"), rs.getString("slug"), rs.getString("owner_type"),
                        rs.getLong("owner_id"), rs.getBoolean("is_public"), rs.getString("name"), text,
                        null, rs.getInt("page_number"), rs.getString("title"), rs.getString("author"),
                        rs.getString("document_type"), rs.getString("object_key"), model.modelId(), expiry,
                        expiry != null && expiry.isBefore(LocalDateTime.now()), 0,
                        new RetrievedChunk.Visual(rs.getLong("id"), ordinal));
            });
        } catch (RuntimeException ex) {
            log.warn("Visual retrieval unavailable ({}), keeping text results", ex.getClass().getSimpleName());
            return List.of();
        }
    }

    /** Reauthorize each selected source before reading the original. Keys never come from the chat request. */
    public Map<Integer, String> originals(RagSetting setting, List<RetrievedChunk> chunks, Long viewerId) {
        Map<Integer, String> images = new LinkedHashMap<>();
        if (!setting.visualContextEnabled()) return images;
        int budget = 12 * 1024 * 1024;
        int attempts = 0;
        for (int i = 0; i < chunks.size() && attempts < 3; i++) {
            RetrievedChunk hit = chunks.get(i);
            if (hit.visual() == null) continue;
            attempts++;
            try {
                var params = new MapSqlParameterSource().addValue("viewerId", viewerId == null ? -1L : viewerId)
                        .addValue("model", setting.getVisualEmbeddingModelId()).addValue("id", hit.visual().id())
                        .addValue("channel", hit.channelId()).addValue("document", hit.documentId());
                var rows = db.queryForList("""
                        SELECT d.name, d.object_key, v.page_number, v.image_index, v.image_hash
                        """ + VISIBLE + " AND v.id = :id AND d.channel_id = :channel AND d.id = :document", params);
                if (rows.isEmpty()) continue;
                var row = rows.getFirst();
                String url = index.original((String) row.get("name"), (String) row.get("object_key"),
                        (Integer) row.get("page_number"), (Integer) row.get("image_index"), (String) row.get("image_hash"));
                if (url != null && url.length() <= budget) {
                    images.put(i + 1, url);
                    budget -= url.length();
                }
            } catch (RuntimeException ex) {
                log.warn("Skipping unavailable visual source {} ({})", hit.visual().id(), ex.getClass().getSimpleName());
            }
        }
        return images;
    }

    private record Page(long document, int page) {}

    /** Reciprocal rank fusion. Preserve separate text chunks and distinct images on the same page.
     * At most one pair per page receives the cross-modal boost. */
    public static List<RetrievedChunk> fuse(List<RetrievedChunk> text, List<RetrievedChunk> images,
                                            int limit, boolean imageQuery) {
        if (images.isEmpty()) return text.stream().limit(limit).toList();
        Map<Page, Integer> first = new HashMap<>();
        List<RetrievedChunk> merged = new ArrayList<>();
        for (int i = 0; i < text.size(); i++) {
            var item = text.get(i);
            first.putIfAbsent(new Page(item.documentId(), item.pageNumber()), i);
            merged.add(item.ranked(1.0 / (61 + i), null));
        }
        for (int i = 0; i < images.size(); i++) {
            var image = images.get(i);
            Integer match = first.remove(new Page(image.documentId(), image.pageNumber()));
            double score = 1.0 / (61 + i);
            if (match == null) {
                merged.add(image.ranked(score, image.visual()));
            } else {
                var item = merged.get(match);
                merged.set(match, item.ranked(item.score() + score, image.visual()));
            }
        }
        merged.sort(Comparator.comparingDouble(RetrievedChunk::score).reversed()
                .thenComparingInt(item -> imageQuery && item.visual() != null ? 0 : 1));
        return merged.stream().limit(limit).toList();
    }
}
