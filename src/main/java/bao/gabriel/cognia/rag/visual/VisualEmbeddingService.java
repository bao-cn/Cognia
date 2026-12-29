package bao.gabriel.cognia.rag.visual;

import bao.gabriel.cognia.common.ai.OpenAiCompatibleClient;
import bao.gabriel.cognia.system.entity.ModelConfig;
import bao.gabriel.cognia.system.service.ModelConfigService;
import bao.gabriel.cognia.system.service.ModelConfigService.ResolvedModel;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.Base64;

/** Jina-compatible multimodal /embeddings. The same model encodes text and image queries. */
@Service
@RequiredArgsConstructor
public class VisualEmbeddingService {
    public static final int MAX_IMAGE_BYTES = 8 * 1024 * 1024;
    private final ModelConfigService models;
    private final OpenAiCompatibleClient client;

    public ResolvedModel resolve(Long id) {
        var model = models.resolveModel(id);
        if (!ModelConfig.TYPE_VISUAL.equals(model.modelType()) || model.dimension() == null
                || model.dimension() < 1 || model.dimension() > 16000) {
            throw new IllegalStateException("视觉向量模型类型或维度不正确");
        }
        return model;
    }

    public String image(ResolvedModel model, byte[] bytes) {
        if (bytes.length == 0 || bytes.length > MAX_IMAGE_BYTES) {
            throw new IllegalStateException("视觉向量图片为空或超过 8 MiB");
        }
        return encode(model, "image", Base64.getEncoder().encodeToString(bytes));
    }

    public String query(ResolvedModel model, String query, String imageDataUrl) {
        if (imageDataUrl == null) return encode(model, "text", query);
        int comma = imageDataUrl.indexOf(',');
        if (comma < 0 || comma > 64 || imageDataUrl.length() > MAX_IMAGE_BYTES * 4 / 3 + 70
                || !imageDataUrl.substring(0, comma).matches("(?i)data:image/(png|jpe?g|gif|webp);base64")) {
            throw new IllegalArgumentException("图片查询仅接受本地图片数据");
        }
        return image(model, Base64.getDecoder().decode(imageDataUrl.substring(comma + 1)));
    }

    private String encode(ResolvedModel model, String kind, String input) {
        var body = client.mapper().createObjectNode();
        body.put("model", model.modelId());
        body.put("dimensions", model.dimension());
        body.putArray("input").addObject().put(kind, input);
        var results = client.postJson(model.baseUrl(), "/embeddings", model.apiKey(), body,
                Duration.ofSeconds(20)).path("data");
        var vector = results.path(0).path("embedding");
        if (!results.isArray() || results.size() != 1 || !vector.isArray() || vector.size() != model.dimension()) {
            throw new IllegalStateException("视觉向量返回数量或维度不匹配");
        }
        boolean nonzero = false;
        for (var value : vector) {
            float coordinate = value.floatValue();
            if (!value.isNumber() || !Float.isFinite(coordinate)) {
                throw new IllegalStateException("视觉向量包含无效值");
            }
            nonzero |= coordinate != 0;
        }
        if (!nonzero) throw new IllegalStateException("视觉向量不能全为零");
        return vector.toString();
    }
}
