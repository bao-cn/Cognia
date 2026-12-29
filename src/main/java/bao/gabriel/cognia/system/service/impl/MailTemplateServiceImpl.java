package bao.gabriel.cognia.system.service.impl;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.dto.settings.MailTemplatePreviewResponse;
import bao.gabriel.cognia.system.dto.settings.MailTemplateResponse;
import bao.gabriel.cognia.system.dto.settings.UpdateMailTemplateRequest;
import bao.gabriel.cognia.system.entity.MailTemplate;
import bao.gabriel.cognia.system.mapper.MailTemplateMapper;
import bao.gabriel.cognia.system.service.EmailHtmlRenderer;
import bao.gabriel.cognia.system.service.MailTemplateService;
import bao.gabriel.cognia.system.service.MailLogoService;
import bao.gabriel.cognia.system.service.RenderedMail;
import bao.gabriel.cognia.system.service.SiteSettingService;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Editable HTML mail templates. Defaults are kept in code so "reset" works
 * even on an older database; startup SQL seeds the same defaults for fresh
 * installations. Content is an HTML fragment; the shared email shell provides
 * an email-client-safe table layout and inline styles.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MailTemplateServiceImpl implements MailTemplateService {

    private static final Pattern PLACEHOLDER_PATTERN =
            Pattern.compile("\\{\\{\\s*([A-Za-z0-9_]+)\\s*}}");

    private static final List<TemplateDefault> DEFAULTS = List.of(
            new TemplateDefault(
                    REGISTER_CODE,
                    "注册验证码邮件",
                    "注册账户时发送的邮箱验证码（HTML）",
                    "【{{siteName}}】邮箱注册验证码",
                    """
                    <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:#111827;">验证您的邮箱</h1>
                    <p style="margin:0 0 16px;">您好！</p>
                    <p style="margin:0 0 16px;">您正在注册 {{siteName}} 账户，本次验证码为：</p>
                    <div style="margin:24px 0;padding:16px 20px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;text-align:center;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:28px;font-weight:700;letter-spacing:8px;color:#111827;">{{code}}</div>
                    <p style="margin:0 0 16px;">验证码 {{ttlMinutes}} 分钟内有效（{{expiresAt}} 前）。如非本人操作，请忽略本邮件。</p>
                    <p style="margin:0;">—— {{siteName}} 团队</p>
                    """,
                    List.of("siteName", "email", "code", "ttlMinutes", "expiresAt", "year")
            ),
            new TemplateDefault(
                    LOGIN_CODE,
                    "登录验证码邮件",
                    "邮箱验证码登录时发送的验证码（HTML）",
                    "【{{siteName}}】登录验证码",
                    """
                    <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:#111827;">登录验证码</h1>
                    <p style="margin:0 0 16px;">您好！</p>
                    <p style="margin:0 0 16px;">您正在登录 {{siteName}} 账户，本次验证码为：</p>
                    <div style="margin:24px 0;padding:16px 20px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;text-align:center;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:28px;font-weight:700;letter-spacing:8px;color:#111827;">{{code}}</div>
                    <p style="margin:0 0 16px;">验证码 {{ttlMinutes}} 分钟内有效（{{expiresAt}} 前）。如非本人操作，请忽略本邮件。</p>
                    <p style="margin:0;">—— {{siteName}} 团队</p>
                    """,
                    List.of("siteName", "email", "code", "ttlMinutes", "expiresAt", "year")
            ),
            new TemplateDefault(
                    PASSWORD_RESET,
                    "密码重置验证码邮件",
                    "用户自助重置密码时发送的邮箱验证码（HTML）",
                    "【{{siteName}}】密码重置验证码",
                    """
                    <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:#111827;">重置您的密码</h1>
                    <p style="margin:0 0 16px;">您好！</p>
                    <p style="margin:0 0 16px;">您正在重置 {{siteName}} 账户密码，本次验证码为：</p>
                    <div style="margin:24px 0;padding:16px 20px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;text-align:center;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:28px;font-weight:700;letter-spacing:8px;color:#111827;">{{code}}</div>
                    <p style="margin:0 0 16px;">验证码 {{ttlMinutes}} 分钟内有效（{{expiresAt}} 前）。如非本人操作，请忽略本邮件，您的密码不会被修改。</p>
                    <p style="margin:0;">—— {{siteName}} 团队</p>
                    """,
                    List.of("siteName", "email", "code", "ttlMinutes", "expiresAt", "year")
            ),
            new TemplateDefault(
                    SMTP_TEST,
                    "SMTP 测试邮件",
                    "控制台发送测试邮件时使用的模板（HTML）",
                    "【{{siteName}}】SMTP 配置测试",
                    """
                    <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:#111827;">SMTP 配置测试</h1>
                    <p style="margin:0 0 16px;">这是一封来自 {{siteName}} 的 SMTP 测试邮件。</p>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;border-collapse:collapse;">
                      <tr>
                        <td style="padding:8px 0;width:96px;color:#6b7280;font-size:13px;">收件人</td>
                        <td style="padding:8px 0;color:#111827;font-size:14px;">{{recipient}}</td>
                      </tr>
                      <tr>
                        <td style="padding:8px 0;color:#6b7280;font-size:13px;">发送时间</td>
                        <td style="padding:8px 0;color:#111827;font-size:14px;">{{sentAt}}</td>
                      </tr>
                    </table>
                    <p style="margin:0 0 16px;">如果您收到此邮件，说明控制台中的邮件服务配置已生效。</p>
                    <p style="margin:0;">—— {{siteName}} 团队</p>
                    """,
                    List.of("siteName", "recipient", "sentAt", "year")),
            new TemplateDefault(
                    CHANNEL_ADMIN_ALERT,
                    "频道管理通知",
                    "频道处理失败、重新向量化完成等维护通知（发送给频道管理员）",
                    "【{{siteName}}】{{channelName}}：{{subject}}",
                    """
                    <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:#111827;">{{subject}}</h1>
                    <p style="margin:0 0 16px;">频道：<strong>{{channelName}}</strong></p>
                    <p style="margin:0 0 16px;white-space:pre-wrap;">{{message}}</p>
                    <p style="margin:0;">—— {{siteName}}</p>
                    """,
                    List.of("siteName", "channelName", "subject", "message", "year")
            ),
            new TemplateDefault(
                    CHANNEL_NOTIFICATION,
                    "频道订阅通知",
                    "频道管理员向通知订阅者发送的通知邮件",
                    "【{{channelName}}】{{subject}}",
                    """
                    <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:#111827;">{{subject}}</h1>
                    <p style="margin:0 0 16px;">来自频道 <strong>{{channelName}}</strong> 的通知：</p>
                    <p style="margin:0 0 16px;white-space:pre-wrap;">{{content}}</p>
                    <p style="margin:0;">—— {{siteName}}</p>
                    """,
                    List.of("siteName", "channelName", "subject", "content", "year")
            ),
            new TemplateDefault(
                    TEAM_JOIN_REQUEST,
                    "团队加入申请",
                    "新申请通知团队所有者，审核结果通知申请人",
                    "【{{teamName}}】{{subject}}",
                    """
                    <h1 style="margin:0 0 16px;font-size:22px;">{{subject}}</h1>
                    <p style="margin:0 0 16px;white-space:pre-wrap;">{{content}}</p>
                    <p>—— {{siteName}}</p>
                    """,
                    List.of("siteName", "teamName", "subject", "content", "year")
            ),
            new TemplateDefault(
                    ISSUE_NOTIFICATION,
                    "议题通知",
                    "议题评论、回复、@提及和指派通知（发送给议题相关用户）",
                    "【{{siteName}}】{{channelName}}议题 #{{issueNumber}}：{{issueTitle}}",
                    """
                    <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:#111827;">{{issueTitle}}</h1>
                    <p style="margin:0 0 12px;color:#6b7280;font-size:13px;">频道「{{channelName}}」 · 议题 #{{issueNumber}}</p>
                    <p style="margin:0 0 16px;">{{reason}}</p>
                    <p style="margin:0 0 8px;color:#6b7280;font-size:13px;">{{actorName}} 的评论</p>
                    <blockquote style="margin:0 0 16px;padding:12px 16px;border-left:3px solid #e5e7eb;background:#f9fafb;white-space:pre-wrap;">{{comment}}</blockquote>
                    <p style="margin:0;">—— {{siteName}}</p>
                    """,
                    List.of("siteName", "channelName", "issueTitle", "issueNumber", "actorName", "reason", "comment", "year")
            )
    );

    private static final Map<String, TemplateDefault> DEFAULT_BY_CODE = DEFAULTS.stream()
            .collect(java.util.stream.Collectors.toMap(TemplateDefault::code, item -> item,
                    (left, right) -> left, LinkedHashMap::new));

    private final MailTemplateMapper templateMapper;
    private final SiteSettingService settingService;
    private final EmailHtmlRenderer emailHtmlRenderer;
    private final MailLogoService logos;
    private static final Pattern SITE_LOGO = Pattern.compile("\\{\\{\\s*siteLogo\\s*}}");

    @Override
    public List<MailTemplateResponse> listTemplates() {
        DEFAULTS.forEach(defaultTemplate -> ensureTemplate(defaultTemplate.code()));
        return templateMapper.selectList(new LambdaQueryWrapper<MailTemplate>().orderByAsc(MailTemplate::getId))
                .stream()
                .filter(template -> DEFAULT_BY_CODE.containsKey(template.getCode()))
                .map(this::toResponse)
                .toList();
    }

    @Override
    @Transactional
    public MailTemplateResponse updateTemplate(String code, UpdateMailTemplateRequest request, Long operatorId) {
        String normalized = normalizeCode(code);
        TemplateDefault defaultTemplate = DEFAULT_BY_CODE.get(normalized);
        if (defaultTemplate == null) {
            throw BusinessException.notFound("邮件模板不存在");
        }
        validateRequest(defaultTemplate, request);

        MailTemplate template = ensureTemplate(normalized);
        template.setSubject(request.subject().trim());
        template.setContent(request.content());
        template.setUpdatedBy(operatorId);
        template.setUpdatedAt(LocalDateTime.now());
        templateMapper.updateById(template);
        log.info("Mail template {} updated by user {}", normalized, operatorId);
        return toResponse(template);
    }

    @Override
    @Transactional
    public MailTemplateResponse resetTemplate(String code, Long operatorId) {
        String normalized = normalizeCode(code);
        TemplateDefault defaultTemplate = DEFAULT_BY_CODE.get(normalized);
        if (defaultTemplate == null) {
            throw BusinessException.notFound("邮件模板不存在");
        }
        MailTemplate template = ensureTemplate(normalized);
        applyDefault(template, defaultTemplate);
        template.setUpdatedBy(operatorId);
        template.setUpdatedAt(LocalDateTime.now());
        templateMapper.updateById(template);
        log.info("Mail template {} reset by user {}", normalized, operatorId);
        return toResponse(template);
    }

    @Override
    public MailTemplatePreviewResponse previewTemplate(String code, UpdateMailTemplateRequest request) {
        String normalized = normalizeCode(code);
        TemplateDefault defaultTemplate = DEFAULT_BY_CODE.get(normalized);
        if (defaultTemplate == null) {
            throw BusinessException.notFound("邮件模板不存在");
        }
        validateRequest(defaultTemplate, request);
        var samples = sampleVariables();
        if (TEAM_JOIN_REQUEST.equals(normalized)) {
            samples.put("subject","新的团队加入申请");
            samples.put("content","小林申请加入「产品设计组」。请前往团队设置的成员管理中审核。");
        }
        RenderedMail rendered = renderTemplate(normalized, request.subject(), request.content(), samples, true);
        String html = emailHtmlRenderer.wrap(siteName(), rendered.subject(), rendered.content());
        return new MailTemplatePreviewResponse(rendered.subject(), html,
                emailHtmlRenderer.plainText(siteName(), rendered.content()));
    }

    @Override
    public RenderedMail render(String code, Map<String, String> variables) {
        String normalized = normalizeCode(code);
        TemplateDefault defaultTemplate = DEFAULT_BY_CODE.get(normalized);
        if (defaultTemplate == null) {
            throw BusinessException.notFound("邮件模板不存在");
        }
        MailTemplate template = ensureTemplate(normalized);
        String subject = StringUtils.hasText(template.getSubject())
                ? template.getSubject() : defaultTemplate.subject();
        String content = StringUtils.hasText(template.getContent())
                ? template.getContent() : defaultTemplate.content();
        return renderTemplate(normalized, subject, content, variables, false);
    }

    private RenderedMail renderTemplate(String code, String subject, String content,
                                        Map<String, String> variables, boolean preview) {
        if (!SITE_LOGO.matcher(content).find()) {
            return RenderedMail.render(code, subject, content, variables);
        }
        var logo = logos.resolve(settingService.getSetting());
        var values = new LinkedHashMap<>(variables);
        values.put("siteLogo", logo.source(preview));
        // A bare token in text inserts an image. Inside a tag the token is its escaped source.
        String body = SITE_LOGO.matcher(content).replaceAll(match -> {
            int position = match.start();
            if (content.lastIndexOf('<', position) > content.lastIndexOf('>', position)) return "{{siteLogo}}";
            return "<img src=\"{{siteLogo}}\" alt=\"{{siteName}}\" width=\"48\" style=\"display:block;height:auto\">";
        });
        RenderedMail rendered = RenderedMail.render(code, subject, body, values);
        return new RenderedMail(rendered.subject(), rendered.content(), preview ? null : logo.image());
    }

    private Map<String, String> sampleVariables() {
        LocalDateTime now = LocalDateTime.now();
        var example = new LinkedHashMap<>(Map.of(
                "siteName", siteName(),
                "email", "user@example.com",
                "code", "123456",
                "ttlMinutes", "5",
                "expiresAt", settingService.formatDateTime(now.plusMinutes(5)),
                "recipient", "user@example.com",
                "sentAt", settingService.formatDateTime(now),
                "year", String.valueOf(LocalDate.now().getYear())
        ));
        example.put("teamName","产品设计组");
        example.put("channelName","产品手册");
        example.put("subject","协作通知");
        example.put("content","你有一条新的协作通知，请登录查看详情。");
        example.put("message","文档处理任务需要检查，请查看任务详情。");
        example.put("issueTitle","更新产品文档");
        example.put("issueNumber","42");
        example.put("actorName","小林");
        example.put("reason","有人在议题中提到了你。");
        example.put("comment","请帮忙确认最新版本。");
        return example;
    }

    private String siteName() {
        String name = settingService.getSetting().getSiteName();
        return StringUtils.hasText(name) ? name : "Cognia";
    }

    private void validateRequest(TemplateDefault defaultTemplate, UpdateMailTemplateRequest request) {
        if (request.subject().contains("\r") || request.subject().contains("\n")) {
            throw BusinessException.badRequest("邮件主题不能包含换行");
        }
        if (SITE_LOGO.matcher(request.subject()).find()) {
            throw BusinessException.badRequest("站点 Logo 只能用于邮件正文");
        }
        validatePlaceholders(defaultTemplate, request.subject() + "\n" + request.content());
        if (!SITE_LOGO.matcher(request.content()).find()
                && (!request.content().contains("<") || !request.content().contains(">"))) {
            throw BusinessException.badRequest("邮件正文必须是 HTML 片段");
        }
    }

    private MailTemplate ensureTemplate(String code) {
        MailTemplate template = templateMapper.selectOne(new LambdaQueryWrapper<MailTemplate>()
                .eq(MailTemplate::getCode, code)
                .last("LIMIT 1"));
        if (template != null) {
            return template;
        }
        TemplateDefault defaultTemplate = DEFAULT_BY_CODE.get(code);
        if (defaultTemplate == null) {
            throw BusinessException.notFound("邮件模板不存在");
        }
        template = new MailTemplate();
        template.setCode(defaultTemplate.code());
        applyDefault(template, defaultTemplate);
        template.setCreateTime(LocalDateTime.now());
        template.setUpdatedAt(LocalDateTime.now());
        templateMapper.insert(template);
        return template;
    }

    private void applyDefault(MailTemplate template, TemplateDefault defaultTemplate) {
        template.setName(defaultTemplate.name());
        template.setDescription(defaultTemplate.description());
        template.setSubject(defaultTemplate.subject());
        template.setContent(defaultTemplate.content());
    }

    private void validatePlaceholders(TemplateDefault defaultTemplate, String text) {
        Set<String> allowed = new LinkedHashSet<>(defaultTemplate.placeholders());
        Set<String> unknown = new LinkedHashSet<>();
        Matcher matcher = PLACEHOLDER_PATTERN.matcher(text);
        while (matcher.find()) {
            String key = matcher.group(1);
            if (!allowed.contains(key)) {
                unknown.add(key);
            }
        }
        if (!unknown.isEmpty()) {
            throw BusinessException.badRequest("不支持模板变量: " + String.join(", ", unknown)
                    + "；可用变量: " + String.join(", ", allowed));
        }
    }

    private String normalizeCode(String code) {
        if (code == null) {
            throw BusinessException.badRequest("邮件模板编码不能为空");
        }
        return code.trim().toUpperCase(Locale.ROOT);
    }

    private MailTemplateResponse toResponse(MailTemplate template) {
        TemplateDefault defaultTemplate = DEFAULT_BY_CODE.get(template.getCode());
        return new MailTemplateResponse(
                template.getCode(),
                template.getName(),
                template.getDescription(),
                template.getSubject(),
                template.getContent(),
                defaultTemplate == null ? List.of() : defaultTemplate.placeholders(),
                settingService.formatDateTime(template.getUpdatedAt())
        );
    }

    private record TemplateDefault(String code, String name, String description,
                                   String subject, String content, List<String> placeholders) {
        TemplateDefault {
            placeholders = java.util.stream.Stream.concat(placeholders.stream(), java.util.stream.Stream.of("siteLogo")).toList();
        }
    }
}
