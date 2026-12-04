package bao.gabriel.cognia.bot.platform;

import bao.gabriel.cognia.common.exception.BusinessException;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

@Component
public class BotAdapterRegistry {

    private final Map<String, BotPlatformAdapter> adapters;

    public BotAdapterRegistry(List<BotPlatformAdapter> adapters) {
        this.adapters = adapters.stream()
                .collect(Collectors.toUnmodifiableMap(a -> a.platform().toUpperCase(Locale.ROOT), Function.identity()));
    }

    public BotPlatformAdapter get(String platform) {
        BotPlatformAdapter adapter = adapters.get(platform == null ? "" : platform.toUpperCase(Locale.ROOT));
        if (adapter == null) {
            throw BusinessException.badRequest("不支持的机器人平台：" + platform);
        }
        return adapter;
    }
}
