package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import lombok.RequiredArgsConstructor;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.Objects;

/** A shared web callback returns to a listener on the same computer. The URL
 * never supplies the target host or port. No authorization codes go into Redis. */
@Service
@RequiredArgsConstructor
public class PluginCallbackService {
    private final StringRedisTemplate redis;

    private String key(String state) {
        if (state == null || !state.matches("mcp-[0-9a-f-]{36}")) throw invalid();
        return "oauth:plugin:" + state;
    }

    private BusinessException invalid() {
        return BusinessException.badRequest("插件授权已失效，请返回客户端重新连接");
    }

    public void register(String state, int port, String provider, Long user) {
        if (port < 1024 || port > 65535 || !Boolean.TRUE.equals(redis.opsForValue().setIfAbsent(
                key(state), port + ":" + provider + ":" + user, Duration.ofMinutes(3)))) throw invalid();
    }

    public int port(String state) {
        var entry = redis.opsForValue().get(key(state));
        if (entry == null) throw invalid();
        return Integer.parseInt(entry.split(":")[0]);
    }

    public void consume(String state, int port, String provider, Long user) {
        if (!Objects.equals(port + ":" + provider + ":" + user, redis.opsForValue().getAndDelete(key(state)))) throw invalid();
    }
}
