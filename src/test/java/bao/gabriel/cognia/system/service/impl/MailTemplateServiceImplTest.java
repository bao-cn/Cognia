package bao.gabriel.cognia.system.service.impl;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.dto.settings.UpdateMailTemplateRequest;
import bao.gabriel.cognia.system.entity.MailTemplate;
import bao.gabriel.cognia.system.mapper.MailTemplateMapper;
import bao.gabriel.cognia.system.service.EmailHtmlRenderer;
import bao.gabriel.cognia.system.service.MailTemplateService;
import bao.gabriel.cognia.system.service.RenderedMail;
import bao.gabriel.cognia.system.service.SiteSettingService;
import bao.gabriel.cognia.system.entity.SiteSetting;
import bao.gabriel.cognia.system.service.MailLogoService;
import bao.gabriel.cognia.system.service.MinioStorageService;
import jakarta.mail.BodyPart;
import jakarta.mail.Part;
import jakarta.mail.internet.MimeMultipart;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class MailTemplateServiceImplTest {

    private final MailTemplateMapper mapper = mock(MailTemplateMapper.class);
    private final SiteSettingService settingService = mock(SiteSettingService.class);
    private final MinioStorageService storage = mock(MinioStorageService.class);
    private final MailTemplateServiceImpl service = new MailTemplateServiceImpl(
            mapper, settingService, new EmailHtmlRenderer(), new MailLogoService(storage, "https://example.org"));

    @Test
    void renderUsesTheStoredTemplateAndVariables() {
        MailTemplate template = new MailTemplate();
        template.setCode(MailTemplateService.REGISTER_CODE);
        template.setSubject("【{{siteName}}】验证码");
        template.setContent("您的验证码是 {{code}}");
        when(mapper.selectOne(any())).thenReturn(template);

        RenderedMail mail = service.render(MailTemplateService.REGISTER_CODE,
                Map.of("siteName", "Cognia", "code", "654321"));

        assertEquals("【Cognia】验证码", mail.subject());
        assertEquals("您的验证码是 654321", mail.content());
    }

    @Test
    void rejectsUnknownPlaceholdersBeforeSaving() {
        BusinessException exception = assertThrows(BusinessException.class,
                () -> service.updateTemplate(MailTemplateService.REGISTER_CODE,
                        new UpdateMailTemplateRequest("主题 {{unknown}}", "内容"), 1L));

        assertEquals("不支持模板变量: unknown；可用变量: siteName, email, code, ttlMinutes, expiresAt, year, siteLogo",
                exception.getMessage());
    }

    @Test
    void uploadedLogoMatchesTheHtmlAndMimePart() throws Exception {
        var site = new SiteSetting();
        site.setSiteName("Example");
        when(settingService.formatDateTime(any())).thenReturn("2026-12-29");
        site.setLogoUrl("/api/v1/settings/logo?v=1");
        site.setLogoObjectKey("branding/site-logo.png");
        when(settingService.getSetting()).thenReturn(site);
        byte[] bytes = new byte[]{1,2,3};
        when(storage.readObject(site.getLogoObjectKey())).thenReturn(bytes);
        var template = new MailTemplate();
        template.setCode(MailTemplateService.REGISTER_CODE);
        template.setSubject("Welcome");
        template.setContent("<div>{{ siteLogo }}</div><img src=\"{{siteLogo}}\"><p>{{email}}</p>");
        when(mapper.selectOne(any())).thenReturn(template);
        var preview = service.previewTemplate(template.getCode(), new UpdateMailTemplateRequest("Welcome",template.getContent()));
        assertTrue(preview.html().contains("<div><img src=\"data:image/png;base64,AQID\""));
        assertFalse(preview.text().contains("base64"));
        var bare = service.previewTemplate(template.getCode(), new UpdateMailTemplateRequest("Welcome","{{siteLogo}}"));
        assertTrue(bare.html().contains("<img src=\"data:image/png;base64,AQID\""));
        var mail = service.render(template.getCode(), Map.of("email","<img src=test>"));
        assertTrue(mail.content().contains("<img src=\"cid:site-logo@cognia\">"));
        assertTrue(mail.content().contains("&lt;img src=test&gt;"));

        var smtp = new DatabaseEmailService(settingService, service, new EmailHtmlRenderer());
        var message = new JavaMailSenderImpl().createMimeMessage();
        var helper = new MimeMessageHelper(message, true, "UTF-8");
        smtp.setContent(helper, mail);
        message.saveChanges();
        MimeMultipart related = helper.getMimeMultipart();
        assertEquals(2, related.getCount());
        BodyPart image = related.getBodyPart(1);
        assertEquals(Part.INLINE, image.getDisposition());
        assertEquals("<site-logo@cognia>", image.getHeader("Content-ID")[0]);
        assertArrayEquals(bytes, image.getInputStream().readAllBytes());
    }

    @Test
    void logoUsesEscapedUrlsOrTheBundledImageAndIsNotValidInSubjects() {
        var site = new SiteSetting();
        when(settingService.getSetting()).thenReturn(site);
        var template = new MailTemplate();
        template.setCode(MailTemplateService.SMTP_TEST);
        template.setSubject("Hello");
        template.setContent("<img src=\"{{siteLogo}}\">");
        when(mapper.selectOne(any())).thenReturn(template);
        site.setLogoUrl("https://cdn.example.org/logo?a=1&b=2");
        var mail = service.render(template.getCode(),Map.of());
        assertNull(mail.inlineLogo());
        assertEquals("<img src=\"https://cdn.example.org/logo?a=1&amp;b=2\">", mail.content());
        site.setLogoUrl("/brand/icon.png");
        assertTrue(service.render(template.getCode(),Map.of()).content().contains("https://example.org/brand/icon.png"));
        for (String value : java.util.List.of("/logo.png", "javascript:alert(1)")) {
            site.setLogoUrl(value);
            var embedded = service.render(template.getCode(),Map.of());
            assertEquals("image/png",embedded.inlineLogo().mimeType());
            assertTrue(embedded.inlineLogo().resource().contentLength() > 100);
        }
        assertThrows(BusinessException.class, () -> service.previewTemplate(template.getCode(),
                new UpdateMailTemplateRequest("{{siteLogo}}",template.getContent())));
    }
}
