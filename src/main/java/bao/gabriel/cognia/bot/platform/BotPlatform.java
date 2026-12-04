package bao.gabriel.cognia.bot.platform;

import bao.gabriel.cognia.common.exception.BusinessException;

import java.util.Locale;

public enum BotPlatform {
    FEISHU("飞书"),
    DINGTALK("钉钉"),
    QQ("QQ");

    private final String label;

    BotPlatform(String label) {
        this.label = label;
    }

    public String label() {
        return label;
    }

    public static BotPlatform from(String value) {
        if (value == null || value.isBlank()) {
            throw BusinessException.badRequest("请选择机器人平台");
        }
        try {
            return valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw BusinessException.badRequest("不支持的机器人平台：" + value);
        }
    }
}
