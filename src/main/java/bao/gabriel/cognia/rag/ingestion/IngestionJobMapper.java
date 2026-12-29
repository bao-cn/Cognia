package bao.gabriel.cognia.rag.ingestion;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface IngestionJobMapper extends BaseMapper<IngestionJob> {
    @Select("""
            SELECT * FROM (
                SELECT DISTINCT ON (document_id) * FROM sys_ingestion_job
                WHERE channel_id = #{channelId} ORDER BY document_id, id DESC
            ) latest ORDER BY id DESC
            """)
    List<IngestionJob> latestByDocument(Long channelId);
}
