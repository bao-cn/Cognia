package bao.gabriel.cognia.rag.ingestion;

import bao.gabriel.cognia.system.service.AlertRecipientService;
import bao.gabriel.cognia.system.service.EmailService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Component
@RequiredArgsConstructor
public class IngestionAlertMonitor {
    private final IngestionSettingService settingService;
    private final IngestionMetricsService metricsService;
    private final IngestionQueueService queueService;
    private final EmbeddingHealthService healthService;
    private final EmailService emailService;
    private final AlertRecipientService recipientService;
    private final Map<String, Instant> lastSent = new ConcurrentHashMap<>();

    @Scheduled(fixedDelay = 60_000, initialDelay = 45_000)
    public void check() {
        IngestionSetting setting = settingService.get();
        if (!setting.alertEmailEnabled()) {
            return;
        }
        int depth = queueService.depth();
        if (depth >= setting.queueAlertDepth()) {
            alert("queue", "文档处理队列积压",
                    "当前队列深度 " + depth + "，已超过阈值 " + setting.queueAlertDepth() + "。");
        }
        double failureRate = metricsService.jobOutcomes().failureRate();
        if (failureRate >= setting.failureAlertPercent()) {
            alert("failure", "文档处理失败率升高",
                    String.format("近 24 小时失败率 %.1f%%，已超过阈值 %d%%。", failureRate, setting.failureAlertPercent()));
        }
        var health = healthService.snapshot();
        int threshold = setting.healthFailureThreshold();
        if (health.unhealthy(threshold)) {
            alert("health", "Embedding 服务健康度异常",
                    String.format("近 10 分钟调用 %d 次，失败 %d 次，成功率 %.2f%%，当前连续失败 %d 次。"
                                    + "成功率低于 90%% 或连续失败达到 %d 次时告警。",
                            health.calls(), health.failures(), health.successRate(), health.consecutiveFailures(), threshold));
        }
    }

    private void alert(String key, String subject, String message) {
        try {
            var current = settingService.get();
            var recipients = recipientService.opsEmails(current.alertRoleCode(), current.getAlertRecipient());
            if (recipients.isEmpty()) {
                log.warn("Ingestion alert skipped: no recipient for role {}", current.alertRoleCode());
                return;
            }
            for (String recipient : recipients) {
                String delivery = key + ":" + recipient;
                Instant last = lastSent.get(delivery);
                if (last != null && Duration.between(last, Instant.now()).toMinutes() < 30) continue;
                try {
                    emailService.sendAlert(recipient, subject, message);
                    lastSent.put(delivery, Instant.now());
                    log.info("Ingestion alert sent: {}", subject);
                } catch (Exception ex) {
                    log.warn("Ingestion alert not sent: {} ({})", subject, ex.getClass().getSimpleName());
                }
            }
        } catch (Exception ex) {
            log.warn("Ingestion alert email failed: {}", ex.getMessage());
        }
    }
}
