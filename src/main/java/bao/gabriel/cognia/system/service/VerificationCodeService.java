package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.api.ResultCode;
import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.config.properties.AppMailProperties;
import bao.gabriel.cognia.config.properties.VerificationCodeProperties;
import bao.gabriel.cognia.security.TurnstileService;
import bao.gabriel.cognia.system.dto.auth.SendCodeResponse;
import bao.gabriel.cognia.system.entity.User;
import bao.gabriel.cognia.system.mapper.UserMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.LocalDate;
import java.util.Locale;

/**
 * Email verification codes backed by Redis:
 *
 * <ul>
 *   <li>{@code auth:verify:register:code:{email}} - current code (TTL)</li>
 *   <li>{@code auth:verify:register:rate:{email}} - resend cooldown</li>
 *   <li>{@code auth:verify:register:attempt:{email}} - wrong attempts</li>
 *   <li>{@code auth:verify:register:daily:{email}:{date}} - daily quota</li>
 *   <li>{@code auth:verify:ip:{ip}} - per-IP hourly quota</li>
 * </ul>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class VerificationCodeService {

    private static final String CODE_KEY = "auth:verify:register:code:";
    private static final String RATE_KEY = "auth:verify:register:rate:";
    private static final String ATTEMPT_KEY = "auth:verify:register:attempt:";
    private static final String DAILY_KEY = "auth:verify:register:daily:";
    private static final String IP_KEY = "auth:verify:ip:";
    private static final String LOGIN_CODE_KEY = "auth:verify:login:code:";
    private static final String LOGIN_RATE_KEY = "auth:verify:login:rate:";
    private static final String LOGIN_ATTEMPT_KEY = "auth:verify:login:attempt:";
    private static final String LOGIN_DAILY_KEY = "auth:verify:login:daily:";
    private static final String LOGIN_IP_KEY = "auth:verify:login:ip:";
    private static final String EMAIL_CHANGE_CODE_KEY = "auth:verify:email-change:code:";
    private static final String EMAIL_CHANGE_RATE_KEY = "auth:verify:email-change:rate:";
    private static final String EMAIL_CHANGE_ATTEMPT_KEY = "auth:verify:email-change:attempt:";
    private static final String PASSWORD_RESET_CODE_KEY = "auth:verify:password-reset:code:";
    private static final String PASSWORD_RESET_RATE_KEY = "auth:verify:password-reset:rate:";
    private static final String PASSWORD_RESET_ATTEMPT_KEY = "auth:verify:password-reset:attempt:";
    private static final String PASSWORD_RESET_DAILY_KEY = "auth:verify:password-reset:daily:";
    private static final String PASSWORD_RESET_IP_KEY = "auth:verify:password-reset:ip:";
    private static final int IP_HOURLY_LIMIT = 30;

    private static final SecureRandom RANDOM = new SecureRandom();

    private final StringRedisTemplate redis;
    private final VerificationCodeProperties properties;
    private final AppMailProperties mailProperties;
    private final EmailService emailService;
    private final SiteSettingService settingService;
    private final TurnstileService turnstileService;
    private final UserMapper userMapper;

    public SendCodeResponse sendRegisterCode(String rawEmail, String clientIp, String turnstileToken) {
        if (!settingService.isRegistrationEnabled()) {
            throw new BusinessException(ResultCode.FORBIDDEN, "注册功能已关闭");
        }
        if (!settingService.isEmailVerificationRequired()) {
            throw BusinessException.badRequest("注册邮箱验证已关闭");
        }
        String email = normalize(rawEmail);
        if (!settingService.isRegistrationEmailAllowed(email)) {
            throw BusinessException.badRequest("该邮箱不在允许注册的范围内");
        }

        // Server-side human verification happens before any email work.
        turnstileService.verify(turnstileToken, clientIp, settingService.isRegisterEmailCaptchaEnabled());

        Long existing = userMapper.selectCount(new LambdaQueryWrapper<User>().eq(User::getEmail, email));
        if (existing != null && existing > 0) {
            throw BusinessException.conflict("该邮箱已被注册，请直接登录");
        }

        // Per-IP hourly quota (best effort, avoids email bombing).
        if (clientIp != null && !clientIp.isBlank()) {
            String ipKey = IP_KEY + clientIp;
            Long ipCount = redis.opsForValue().increment(ipKey);
            if (ipCount != null && ipCount == 1) {
                redis.expire(ipKey, Duration.ofHours(1));
            }
            if (ipCount != null && ipCount > IP_HOURLY_LIMIT) {
                throw new BusinessException(ResultCode.TOO_MANY_REQUESTS, "请求过于频繁，请稍后重试");
            }
        }

        // Resend cooldown, atomic through SET NX.
        Boolean acquired = redis.opsForValue().setIfAbsent(RATE_KEY + email, "1", properties.getResendInterval());
        if (!Boolean.TRUE.equals(acquired)) {
            Long ttl = redis.getExpire(RATE_KEY + email);
            long wait = ttl == null || ttl < 0 ? properties.getResendInterval().toSeconds() : ttl;
            throw new BusinessException(ResultCode.TOO_MANY_REQUESTS,
                    "验证码发送过于频繁，请 " + wait + " 秒后再试");
        }

        // Daily quota per email.
        String dailyKey = DAILY_KEY + email + ":" + LocalDate.now();
        Long dailyCount = redis.opsForValue().increment(dailyKey);
        if (dailyCount != null && dailyCount == 1) {
            redis.expire(dailyKey, Duration.ofDays(1));
        }
        if (dailyCount != null && dailyCount > properties.getDailyLimit()) {
            throw new BusinessException(ResultCode.TOO_MANY_REQUESTS, "今日验证码发送次数已达上限");
        }

        String code = generateCode(properties.getLength());
        redis.opsForValue().set(CODE_KEY + email, code, properties.getTtl());
        redis.delete(ATTEMPT_KEY + email);

        try {
            emailService.sendRegisterCode(email, code, properties.getTtl().toMinutes());
        } catch (RuntimeException ex) {
            // Do not keep a code the user never received.
            redis.delete(CODE_KEY + email);
            throw ex;
        }

        String devCode = mailProperties.isExposeCode() ? code : null;
        return new SendCodeResponse("验证码已发送，请注意查收", properties.getTtl().toSeconds(),
                properties.getResendInterval().toSeconds(), devCode);
    }

    public SendCodeResponse sendLoginCode(String rawAccount, String clientIp, String turnstileToken) {
        if (!settingService.isEmailCodeLoginEnabled()) {
            throw new BusinessException(ResultCode.FORBIDDEN, "邮箱验证码登录未启用");
        }
        User user = findLoginUser(rawAccount);
        if (user == null || user.getEmail() == null || user.getEmail().isBlank() || !user.isEnabled()) {
            throw BusinessException.badRequest("该账户暂不支持邮箱验证码登录");
        }
        turnstileService.verify(turnstileToken, clientIp, settingService.isLoginCaptchaEnabled());
        String email = normalize(user.getEmail());

        if (clientIp != null && !clientIp.isBlank()) {
            String ipKey = LOGIN_IP_KEY + clientIp;
            Long ipCount = redis.opsForValue().increment(ipKey);
            if (ipCount != null && ipCount == 1) {
                redis.expire(ipKey, Duration.ofHours(1));
            }
            if (ipCount != null && ipCount > IP_HOURLY_LIMIT) {
                throw new BusinessException(ResultCode.TOO_MANY_REQUESTS, "请求过于频繁，请稍后重试");
            }
        }

        Boolean acquired = redis.opsForValue().setIfAbsent(LOGIN_RATE_KEY + email, "1", properties.getResendInterval());
        if (!Boolean.TRUE.equals(acquired)) {
            Long ttl = redis.getExpire(LOGIN_RATE_KEY + email);
            long wait = ttl == null || ttl < 0 ? properties.getResendInterval().toSeconds() : ttl;
            throw new BusinessException(ResultCode.TOO_MANY_REQUESTS,
                    "验证码发送过于频繁，请 " + wait + " 秒后再试");
        }

        String dailyKey = LOGIN_DAILY_KEY + email + ":" + LocalDate.now();
        Long dailyCount = redis.opsForValue().increment(dailyKey);
        if (dailyCount != null && dailyCount == 1) {
            redis.expire(dailyKey, Duration.ofDays(1));
        }
        if (dailyCount != null && dailyCount > properties.getDailyLimit()) {
            throw new BusinessException(ResultCode.TOO_MANY_REQUESTS, "今日验证码发送次数已达上限");
        }

        String code = generateCode(properties.getLength());
        redis.opsForValue().set(LOGIN_CODE_KEY + email, code, properties.getTtl());
        redis.delete(LOGIN_ATTEMPT_KEY + email);
        try {
            emailService.sendLoginCode(email, code, properties.getTtl().toMinutes());
        } catch (RuntimeException ex) {
            redis.delete(LOGIN_CODE_KEY + email);
            throw ex;
        }

        String devCode = mailProperties.isExposeCode() ? code : null;
        return new SendCodeResponse("验证码已发送，请注意查收", properties.getTtl().toSeconds(),
                properties.getResendInterval().toSeconds(), devCode);
    }

    public User verifyLoginCode(String rawAccount, String code) {
        if (!settingService.isEmailCodeLoginEnabled()) {
            throw new BusinessException(ResultCode.FORBIDDEN, "邮箱验证码登录未启用");
        }
        User user = findLoginUser(rawAccount);
        if (user == null || user.getEmail() == null || user.getEmail().isBlank() || !user.isEnabled()) {
            throw BusinessException.badRequest("该账户暂不支持邮箱验证码登录");
        }
        String email = normalize(user.getEmail());
        String codeKey = LOGIN_CODE_KEY + email;
        String stored = redis.opsForValue().get(codeKey);
        if (stored == null) {
            throw BusinessException.badRequest("验证码已过期，请重新获取");
        }
        String attemptKey = LOGIN_ATTEMPT_KEY + email;
        Long attempts = redis.opsForValue().increment(attemptKey);
        if (attempts != null && attempts == 1) {
            redis.expire(attemptKey, properties.getTtl());
        }
        if (attempts != null && attempts > properties.getMaxAttempts()) {
            redis.delete(codeKey);
            redis.delete(attemptKey);
            throw new BusinessException(ResultCode.TOO_MANY_REQUESTS, "验证码错误次数过多，请重新获取");
        }
        boolean matches = MessageDigest.isEqual(stored.getBytes(StandardCharsets.UTF_8), code.getBytes(StandardCharsets.UTF_8));
        if (!matches) {
            long remaining = Math.max(0, properties.getMaxAttempts() - (attempts == null ? 0 : attempts));
            throw BusinessException.badRequest("验证码不正确，还可尝试 " + remaining + " 次");
        }
        redis.delete(codeKey);
        redis.delete(attemptKey);
        return user;
    }

    /**
     * Sends a password-reset code without disclosing whether the account exists.
     * Codes are keyed by the normalized account string, so a user can use either
     * their username or email consistently for send and reset.
     */
    public SendCodeResponse sendPasswordResetCode(String rawAccount, String clientIp, String turnstileToken) {
        if (!settingService.isPasswordResetEnabled()) {
            throw new BusinessException(ResultCode.FORBIDDEN, "忘记密码功能已关闭");
        }
        turnstileService.verify(turnstileToken, clientIp, settingService.isLoginCaptchaEnabled());
        String account = rawAccount == null ? "" : rawAccount.trim();
        if (account.isEmpty()) {
            throw BusinessException.badRequest("请输入用户名或邮箱");
        }
        String rateKey = PASSWORD_RESET_RATE_KEY + accountKey(account);

        if (clientIp != null && !clientIp.isBlank()) {
            String ipKey = PASSWORD_RESET_IP_KEY + clientIp;
            Long ipCount = redis.opsForValue().increment(ipKey);
            if (ipCount != null && ipCount == 1) {
                redis.expire(ipKey, Duration.ofHours(1));
            }
            if (ipCount != null && ipCount > IP_HOURLY_LIMIT) {
                throw new BusinessException(ResultCode.TOO_MANY_REQUESTS, "请求过于频繁，请稍后重试");
            }
        }

        Boolean acquired = redis.opsForValue().setIfAbsent(rateKey, "1", properties.getResendInterval());
        if (!Boolean.TRUE.equals(acquired)) {
            Long ttl = redis.getExpire(rateKey);
            long wait = ttl == null || ttl < 0 ? properties.getResendInterval().toSeconds() : ttl;
            throw new BusinessException(ResultCode.TOO_MANY_REQUESTS,
                    "验证码发送过于频繁，请 " + wait + " 秒后再试");
        }

        String dailyKey = PASSWORD_RESET_DAILY_KEY + accountKey(account) + ":" + LocalDate.now();
        Long dailyCount = redis.opsForValue().increment(dailyKey);
        if (dailyCount != null && dailyCount == 1) {
            redis.expire(dailyKey, Duration.ofDays(1));
        }
        if (dailyCount != null && dailyCount > properties.getDailyLimit()) {
            throw new BusinessException(ResultCode.TOO_MANY_REQUESTS, "今日验证码发送次数已达上限");
        }

        User user = findLoginUser(account);
        boolean deliverable = user != null && user.isEnabled()
                && user.getEmail() != null && !user.getEmail().isBlank();
        String devCode = null;
        if (deliverable) {
            String code = generateCode(properties.getLength());
            redis.opsForValue().set(PASSWORD_RESET_CODE_KEY + accountKey(account), code, properties.getTtl());
            redis.delete(PASSWORD_RESET_ATTEMPT_KEY + accountKey(account));
            try {
                emailService.sendPasswordResetCode(user.getEmail(), code, properties.getTtl().toMinutes());
            } catch (RuntimeException ex) {
                redis.delete(PASSWORD_RESET_CODE_KEY + accountKey(account));
                throw ex;
            }
            devCode = mailProperties.isExposeCode() ? code : null;
        }
        return new SendCodeResponse("如果该账户存在且已绑定邮箱，验证码将发送到该邮箱",
                properties.getTtl().toSeconds(), properties.getResendInterval().toSeconds(), devCode);
    }

    public User verifyPasswordResetCode(String rawAccount, String code) {
        if (!settingService.isPasswordResetEnabled()) {
            throw new BusinessException(ResultCode.FORBIDDEN, "忘记密码功能已关闭");
        }
        String account = rawAccount == null ? "" : rawAccount.trim();
        User user = findLoginUser(account);
        if (user == null || !user.isEnabled() || user.getEmail() == null || user.getEmail().isBlank()) {
            throw BusinessException.badRequest("验证码无效或已过期，请重新获取");
        }
        String key = PASSWORD_RESET_CODE_KEY + accountKey(account);
        String stored = redis.opsForValue().get(key);
        if (stored == null) {
            throw BusinessException.badRequest("验证码已过期，请重新获取");
        }
        String attemptKey = PASSWORD_RESET_ATTEMPT_KEY + accountKey(account);
        Long attempts = redis.opsForValue().increment(attemptKey);
        if (attempts != null && attempts == 1) {
            redis.expire(attemptKey, properties.getTtl());
        }
        if (attempts != null && attempts > properties.getMaxAttempts()) {
            redis.delete(key);
            redis.delete(attemptKey);
            throw new BusinessException(ResultCode.TOO_MANY_REQUESTS, "验证码错误次数过多，请重新获取");
        }
        boolean matches = MessageDigest.isEqual(stored.getBytes(StandardCharsets.UTF_8),
                code.getBytes(StandardCharsets.UTF_8));
        if (!matches) {
            long remaining = Math.max(0, properties.getMaxAttempts() - (attempts == null ? 0 : attempts));
            throw BusinessException.badRequest("验证码不正确，还可尝试 " + remaining + " 次");
        }
        redis.delete(key);
        redis.delete(attemptKey);
        return user;
    }

    private User findLoginUser(String rawAccount) {
        String account = rawAccount == null ? "" : rawAccount.trim();
        if (account.isEmpty()) {
            return null;
        }
        return userMapper.selectOne(new LambdaQueryWrapper<User>()
                .and(w -> w.eq(User::getUsername, account).or().eq(User::getEmail, account.toLowerCase(Locale.ROOT)))
                .last("LIMIT 1"));
    }

    private String accountKey(String account) {
        return account.trim().toLowerCase(Locale.ROOT);
    }

    public SendCodeResponse sendEmailChangeCode(Long userId, String rawEmail) {
        String email = normalize(rawEmail);
        Long existing = userMapper.selectCount(new LambdaQueryWrapper<User>()
                .eq(User::getEmail, email).ne(User::getId, userId));
        if (existing != null && existing > 0) {
            throw BusinessException.conflict("该邮箱已被其他账户使用");
        }
        Boolean acquired = redis.opsForValue().setIfAbsent(EMAIL_CHANGE_RATE_KEY + email, "1", properties.getResendInterval());
        if (!Boolean.TRUE.equals(acquired)) {
            Long ttl = redis.getExpire(EMAIL_CHANGE_RATE_KEY + email);
            long wait = ttl == null || ttl < 0 ? properties.getResendInterval().toSeconds() : ttl;
            throw new BusinessException(ResultCode.TOO_MANY_REQUESTS, "验证码发送过于频繁，请 " + wait + " 秒后再试");
        }
        String code = generateCode(properties.getLength());
        redis.opsForValue().set(EMAIL_CHANGE_CODE_KEY + email, code, properties.getTtl());
        redis.delete(EMAIL_CHANGE_ATTEMPT_KEY + email);
        try {
            emailService.sendEmailChangeCode(email, code, properties.getTtl().toMinutes());
        } catch (RuntimeException ex) {
            redis.delete(EMAIL_CHANGE_CODE_KEY + email);
            throw ex;
        }
        String devCode = mailProperties.isExposeCode() ? code : null;
        return new SendCodeResponse("验证码已发送，请注意查收", properties.getTtl().toSeconds(),
                properties.getResendInterval().toSeconds(), devCode);
    }

    public void verifyEmailChangeCode(String rawEmail, String code) {
        String email = normalize(rawEmail);
        String key = EMAIL_CHANGE_CODE_KEY + email;
        String stored = redis.opsForValue().get(key);
        if (stored == null) {
            throw BusinessException.badRequest("验证码已过期，请重新获取");
        }
        String attemptKey = EMAIL_CHANGE_ATTEMPT_KEY + email;
        Long attempts = redis.opsForValue().increment(attemptKey);
        if (attempts != null && attempts == 1) {
            redis.expire(attemptKey, properties.getTtl());
        }
        if (attempts != null && attempts > properties.getMaxAttempts()) {
            redis.delete(key);
            redis.delete(attemptKey);
            throw new BusinessException(ResultCode.TOO_MANY_REQUESTS, "验证码错误次数过多，请重新获取");
        }
        boolean matches = MessageDigest.isEqual(stored.getBytes(StandardCharsets.UTF_8), code.getBytes(StandardCharsets.UTF_8));
        if (!matches) {
            long remaining = Math.max(0, properties.getMaxAttempts() - (attempts == null ? 0 : attempts));
            throw BusinessException.badRequest("验证码不正确，还可尝试 " + remaining + " 次");
        }
        redis.delete(key);
        redis.delete(attemptKey);
    }

    /**
     * Verifies and consumes the registration code.
     */
    public void checkRegisterCode(String rawEmail, String code) {
        verifyRegisterCode(rawEmail, code, false);
    }

    public void verifyRegisterCode(String rawEmail, String code) {
        verifyRegisterCode(rawEmail, code, true);
    }

    private void verifyRegisterCode(String rawEmail, String code, boolean consume) {
        String email = normalize(rawEmail);
        String codeKey = CODE_KEY + email;
        String stored = redis.opsForValue().get(codeKey);
        if (stored == null) {
            throw BusinessException.badRequest("验证码已过期，请重新获取");
        }

        String attemptKey = ATTEMPT_KEY + email;
        Long attempts = redis.opsForValue().increment(attemptKey);
        if (attempts != null && attempts == 1) {
            redis.expire(attemptKey, properties.getTtl());
        }
        if (attempts != null && attempts > properties.getMaxAttempts()) {
            redis.delete(codeKey);
            redis.delete(attemptKey);
            throw new BusinessException(ResultCode.TOO_MANY_REQUESTS, "验证码错误次数过多，请重新获取");
        }

        boolean matches = MessageDigest.isEqual(stored.getBytes(StandardCharsets.UTF_8),
                code.getBytes(StandardCharsets.UTF_8));
        if (!matches) {
            long remaining = Math.max(0, properties.getMaxAttempts() - (attempts == null ? 0 : attempts));
            throw BusinessException.badRequest("验证码不正确，还可尝试 " + remaining + " 次");
        }

        if (consume) {
            redis.delete(codeKey);
            redis.delete(attemptKey);
        }
    }

    private String generateCode(int length) {
        StringBuilder builder = new StringBuilder(length);
        for (int i = 0; i < length; i++) {
            builder.append(RANDOM.nextInt(10));
        }
        return builder.toString();
    }

    private String normalize(String email) {
        if (email == null) {
            throw BusinessException.badRequest("邮箱不能为空");
        }
        return email.trim().toLowerCase(Locale.ROOT);
    }
}
