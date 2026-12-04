package bao.gabriel.cognia.bot.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;

/**
 * Per-bot, per-user sliding window guard for group questions. Redis keeps the
 * counter across instances; if Redis is unavailable the request is allowed so a
 * cache outage cannot take the bot offline.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class BotRateLimiter {

    private static final int MAX_PER_MINUTE = 10;

    private final StringRedisTemplate redisTemplate;

    public boolean allow(Long botId, String userId) {
        String key = "bot:rate:" + botId + ":" + (userId == null ? "anonymous" : userId);
        try {
            Long count = redisTemplate.opsForValue().increment(key);
            if (count != null && count == 1L) {
                redisTemplate.expire(key, Duration.ofMinutes(1));
            }
            return count == null || count <= MAX_PER_MINUTE;
        } catch (RuntimeException ex) {
            log.warn("Bot rate limiter unavailable: {}", ex.getMessage());
            return true;
        }
    }
}
