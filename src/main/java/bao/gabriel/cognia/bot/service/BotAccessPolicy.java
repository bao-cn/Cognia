package bao.gabriel.cognia.bot.service;

import bao.gabriel.cognia.bot.entity.Bot;
import bao.gabriel.cognia.bot.entity.BotChannel;
import bao.gabriel.cognia.bot.entity.BotUserBinding;
import bao.gabriel.cognia.bot.mapper.BotChannelMapper;
import bao.gabriel.cognia.bot.mapper.BotUserBindingMapper;
import bao.gabriel.cognia.system.entity.User;
import bao.gabriel.cognia.system.mapper.UserMapper;
import bao.gabriel.cognia.system.service.ChannelService;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.Comparator;
import java.util.List;

/**
 * Authorization strategy for bot requests. It always starts from the bot's
 * persisted channel bindings and only ever narrows that list; it never falls
 * back to "all channels".
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class BotAccessPolicy {

    private final BotChannelMapper botChannelMapper;
    private final BotUserBindingMapper bindingMapper;
    private final UserMapper userMapper;
    private final ChannelService channelService;

    /** Public capability check used by owner-facing validation and tests. */
    public boolean canRead(Long channelId, Long userId) {
        return channelService.canRead(channelId, userId);
    }

    public BotScope authorize(Bot bot, String platformUserId) {
        List<Long> bound = botChannelMapper.selectList(new LambdaQueryWrapper<BotChannel>()
                        .eq(BotChannel::getBotId, bot.getId()))
                .stream().map(BotChannel::getChannelId).distinct().toList();
        if (bound.isEmpty()) {
            throw new BotAccessException("机器人还没有绑定频道，请联系管理员配置");
        }

        Long viewerId = bot.getOwnerId();
        if (bot.securityMode()) {
            if (!StringUtils.hasText(platformUserId)) {
                throw new BotAccessException("安全模式需要识别群成员身份");
            }
            BotUserBinding binding = bindingMapper.selectOne(new LambdaQueryWrapper<BotUserBinding>()
                    .eq(BotUserBinding::getBotId, bot.getId())
                    .eq(BotUserBinding::getPlatformUserId, platformUserId)
                    .last("LIMIT 1"));
            if (binding == null) {
                throw new BotAccessException("你还没有绑定 Cognia 账号，请联系管理员完成绑定");
            }
            User user = userMapper.selectById(binding.getUserId());
            if (user == null || !user.isEnabled()) {
                throw new BotAccessException("绑定的 Cognia 账号不可用");
            }
            viewerId = user.getId();
        }

        Long finalViewerId = viewerId;
        List<Long> allowed = bound.stream()
                .filter(id -> channelService.canRead(id, finalViewerId))
                .distinct()
                .sorted(Comparator.naturalOrder())
                .toList();
        if (allowed.isEmpty()) {
            throw new BotAccessException("绑定频道中没有当前成员可访问的频道");
        }
        if (allowed.size() < bound.size()) {
            log.debug("Bot {} scope narrowed from {} to {} channels for viewer {}",
                    bot.getId(), bound.size(), allowed.size(), viewerId);
        }
        return BotScope.of(viewerId, allowed);
    }
}
