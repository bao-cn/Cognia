package bao.gabriel.cognia.bot.service.impl;

import bao.gabriel.cognia.bot.dto.BotChannelOption;
import bao.gabriel.cognia.bot.dto.BotResponse;
import bao.gabriel.cognia.bot.dto.BotUserBindingResponse;
import bao.gabriel.cognia.bot.dto.CreateBotBindingRequest;
import bao.gabriel.cognia.bot.dto.SaveBotRequest;
import bao.gabriel.cognia.bot.entity.Bot;
import bao.gabriel.cognia.bot.entity.BotChannel;
import bao.gabriel.cognia.bot.entity.BotUserBinding;
import bao.gabriel.cognia.bot.mapper.BotChannelMapper;
import bao.gabriel.cognia.bot.mapper.BotMapper;
import bao.gabriel.cognia.bot.mapper.BotUserBindingMapper;
import bao.gabriel.cognia.bot.platform.BotPlatform;
import bao.gabriel.cognia.bot.service.BotAccessException;
import bao.gabriel.cognia.bot.service.BotAccessPolicy;
import bao.gabriel.cognia.bot.service.BotChannelCatalog;
import bao.gabriel.cognia.bot.service.BotCredentialService;
import bao.gabriel.cognia.bot.service.BotScope;
import bao.gabriel.cognia.bot.service.BotService;
import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.entity.User;
import bao.gabriel.cognia.system.mapper.UserMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class BotServiceImpl implements BotService {

    private final BotMapper botMapper;
    private final BotChannelMapper botChannelMapper;
    private final BotUserBindingMapper bindingMapper;
    private final BotChannelCatalog channelCatalog;
    private final BotCredentialService credentialService;
    private final BotAccessPolicy accessPolicy;
    private final UserMapper userMapper;

    @Override
    public List<BotResponse> list(Long ownerId) {
        return botMapper.selectList(new LambdaQueryWrapper<Bot>()
                        .eq(Bot::getOwnerId, ownerId)
                        .orderByDesc(Bot::getCreateTime))
                .stream().map(this::toResponse).toList();
    }

    @Override
    public BotResponse get(Long id, Long ownerId) {
        return toResponse(findOwned(id, ownerId));
    }

    @Override
    @Transactional
    public BotResponse create(Long ownerId, SaveBotRequest request) {
        BotPlatform platform = BotPlatform.from(request.platform());
        if (platform == BotPlatform.DINGTALK) {
            throw BusinessException.badRequest("钉钉机器人正在维护，暂时无法新建");
        }
        List<Long> channelIds = normalizeChannels(request.channelIds());
        channelCatalog.validateSelection(ownerId, channelIds);

        String callbackToken = normalizeCallbackToken(request.callbackToken());
        if (callbackToken == null) {
            callbackToken = generateCallbackToken();
        }
        ensureCallbackTokenUnique(callbackToken);

        Bot bot = new Bot();
        bot.setOwnerId(ownerId);
        bot.setName(request.name().trim());
        bot.setPlatform(platform.name());
        bot.setCallbackToken(callbackToken);
        bot.setCredentials(credentialService.mergeAndEncrypt(platform, request.credentials(), null));
        bot.setSystemPrompt(trimToNull(request.systemPrompt()));
        bot.setSecurityMode(Boolean.TRUE.equals(request.securityMode()));
        bot.setEnabled(request.enabled() == null || request.enabled());
        bot.setCreateTime(LocalDateTime.now());
        bot.setUpdateTime(LocalDateTime.now());
        botMapper.insert(bot);
        replaceChannels(bot.getId(), channelIds);
        return toResponse(bot);
    }

    @Override
    @Transactional
    public BotResponse update(Long id, Long ownerId, SaveBotRequest request) {
        Bot bot = findOwned(id, ownerId);
        BotPlatform platform = BotPlatform.from(request.platform());
        if (!platform.name().equals(bot.getPlatform())) {
            throw BusinessException.badRequest("机器人平台创建后不可修改");
        }
        List<Long> channelIds = normalizeChannels(request.channelIds());
        channelCatalog.validateSelection(ownerId, channelIds);

        bot.setName(request.name().trim());
        if (!StringUtils.hasText(bot.getCallbackToken())) {
            String callbackToken = normalizeCallbackToken(request.callbackToken());
            bot.setCallbackToken(callbackToken == null ? generateCallbackToken() : callbackToken);
        }
        bot.setCredentials(credentialService.mergeAndEncrypt(platform, request.credentials(), bot.getCredentials()));
        bot.setSystemPrompt(trimToNull(request.systemPrompt()));
        if (request.securityMode() != null) {
            bot.setSecurityMode(request.securityMode());
        }
        if (request.enabled() != null) {
            bot.setEnabled(request.enabled());
        }
        bot.setUpdateTime(LocalDateTime.now());
        botMapper.updateById(bot);
        replaceChannels(bot.getId(), channelIds);
        return toResponse(bot);
    }

    @Override
    public BotResponse setEnabled(Long id, Long ownerId, boolean enabled) {
        Bot bot = findOwned(id, ownerId);
        bot.setEnabled(enabled);
        bot.setUpdateTime(LocalDateTime.now());
        botMapper.updateById(bot);
        return toResponse(bot);
    }

    @Override
    @Transactional
    public void delete(Long id, Long ownerId) {
        Bot bot = findOwned(id, ownerId);
        botChannelMapper.delete(new LambdaQueryWrapper<BotChannel>().eq(BotChannel::getBotId, bot.getId()));
        bindingMapper.delete(new LambdaQueryWrapper<BotUserBinding>().eq(BotUserBinding::getBotId, bot.getId()));
        botMapper.deleteById(bot.getId());
    }

    @Override
    public List<BotUserBindingResponse> listBindings(Long id, Long ownerId) {
        findOwned(id, ownerId);
        return bindingMapper.selectList(new LambdaQueryWrapper<BotUserBinding>()
                        .eq(BotUserBinding::getBotId, id)
                        .orderByDesc(BotUserBinding::getCreateTime))
                .stream().map(this::toBindingResponse).toList();
    }

    @Override
    public BotUserBindingResponse addBinding(Long id, Long ownerId, CreateBotBindingRequest request) {
        findOwned(id, ownerId);
        User user = userMapper.selectOne(new LambdaQueryWrapper<User>()
                .eq(User::getUsername, request.username().trim())
                .last("LIMIT 1"));
        if (user == null || !user.isEnabled()) {
            throw BusinessException.badRequest("Cognia 账号不存在或已停用");
        }
        BotUserBinding binding = new BotUserBinding();
        binding.setBotId(id);
        binding.setPlatformUserId(request.platformUserId().trim());
        binding.setUserId(user.getId());
        binding.setCreateTime(LocalDateTime.now());
        try {
            bindingMapper.insert(binding);
        } catch (DuplicateKeyException ex) {
            throw BusinessException.conflict("该群成员已经绑定过系统账号");
        }
        return toBindingResponse(binding);
    }

    @Override
    public void removeBinding(Long id, Long bindingId, Long ownerId) {
        findOwned(id, ownerId);
        BotUserBinding binding = bindingMapper.selectById(bindingId);
        if (binding == null || !binding.getBotId().equals(id)) {
            throw BusinessException.notFound("绑定不存在");
        }
        bindingMapper.deleteById(bindingId);
    }

    @Override
    public Bot findOwned(Long id, Long ownerId) {
        Bot bot = botMapper.selectById(id);
        if (bot == null || !bot.getOwnerId().equals(ownerId)) {
            throw BusinessException.notFound("机器人不存在");
        }
        return bot;
    }

    private boolean channelServiceCanRead(Long channelId, Long userId) {
        return accessPolicy.canRead(channelId, userId);
    }

    private String normalizeCallbackToken(String token) {
        if (!StringUtils.hasText(token)) {
            return null;
        }
        String value = token.trim();
        if (!value.matches("^[A-Za-z0-9_-]{16,64}$")) {
            throw BusinessException.badRequest("回调标识格式不正确");
        }
        return value;
    }

    private String generateCallbackToken() {
        byte[] bytes = new byte[24];
        new SecureRandom().nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private void ensureCallbackTokenUnique(String callbackToken) {
        Long count = botMapper.selectCount(new LambdaQueryWrapper<Bot>()
                .eq(Bot::getCallbackToken, callbackToken));
        if (count != null && count > 0) {
            throw BusinessException.conflict("回调标识已存在，请重试");
        }
    }

    private BotResponse toResponse(Bot bot) {
        List<Long> bound = boundChannelIds(bot.getId());
        Map<Long, BotChannelOption> channelMap = channelCatalog.describe(bound);
        List<BotChannelOption> channels = bound.stream().map(channelMap::get)
                .filter(java.util.Objects::nonNull).toList();
        BotPlatform platform = BotPlatform.from(bot.getPlatform());
        return new BotResponse(
                String.valueOf(bot.getId()), bot.getName(), platform.name(), platform.label(),
                bot.getSystemPrompt(), bot.securityMode(), bot.enabled(),
                StringUtils.hasText(bot.getCredentials()),
                credentialService.callbackUrl(bot), channels,
                bot.getCreateTime(), bot.getUpdateTime());
    }

    private BotUserBindingResponse toBindingResponse(BotUserBinding binding) {
        User user = userMapper.selectById(binding.getUserId());
        return new BotUserBindingResponse(
                binding.getId(), binding.getPlatformUserId(), binding.getUserId(),
                user == null ? null : user.getUsername(),
                user == null ? null : user.getNickname(),
                binding.getCreateTime());
    }

    private List<Long> boundChannelIds(Long botId) {
        return botChannelMapper.selectList(new LambdaQueryWrapper<BotChannel>()
                        .eq(BotChannel::getBotId, botId)
                        .orderByAsc(BotChannel::getId))
                .stream().map(BotChannel::getChannelId).toList();
    }

    private List<Long> normalizeChannels(List<Long> channelIds) {
        if (channelIds == null || channelIds.isEmpty()) {
            throw BusinessException.badRequest("请至少绑定一个频道");
        }
        Set<Long> unique = new LinkedHashSet<>();
        for (Long channelId : channelIds) {
            if (channelId != null) {
                unique.add(channelId);
            }
        }
        if (unique.isEmpty()) {
            throw BusinessException.badRequest("请至少绑定一个频道");
        }
        return new ArrayList<>(unique);
    }

    private String trimToNull(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return value.trim();
    }

    private void replaceChannels(Long botId, List<Long> channelIds) {
        botChannelMapper.delete(new LambdaQueryWrapper<BotChannel>().eq(BotChannel::getBotId, botId));
        for (Long channelId : channelIds) {
            BotChannel link = new BotChannel();
            link.setBotId(botId);
            link.setChannelId(channelId);
            link.setCreateTime(LocalDateTime.now());
            botChannelMapper.insert(link);
        }
    }
}
