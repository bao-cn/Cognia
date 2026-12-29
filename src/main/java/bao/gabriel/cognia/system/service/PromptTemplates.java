package bao.gabriel.cognia.system.service;

import bao.gabriel.cognia.common.exception.BusinessException;
import bao.gabriel.cognia.system.entity.PromptSetting;
import com.alibaba.fastjson2.JSON;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

@Component
public class PromptTemplates {
    public static final Pattern VARIABLE = Pattern.compile("[{][{]([a-zA-Z]+)[}][}]");
    public static final Map<String, String> DEFAULTS = load();
    private final PromptSettingService settings;

    public PromptTemplates(PromptSettingService settings) {
        this.settings = settings;
    }

    public static PromptTemplates defaults() {
        return new PromptTemplates(null);
    }

    public String text(String key) {
        return settings == null ? DEFAULTS.get(key) : settings.getSetting().text(key);
    }

    public String render(String key, Map<String, String> values) {
        return (settings == null ? new PromptSetting() : settings.getSetting()).render(key, values);
    }

    private static Map<String, String> load() {
        try {
            Map<String, String> result = new LinkedHashMap<>();
            var tasks = JSON.parseObject(new ClassPathResource("prompts/tasks.json").getContentAsByteArray());
            tasks.forEach((key, value) -> result.put(key, value.toString()));
            var agent = JSON.parseObject(new ClassPathResource("prompts/agent.json").getContentAsByteArray());
            for (String group : agent.keySet()) {
                agent.getJSONObject(group).forEach((key, value) -> result.put(group + "." + key, value.toString()));
            }
            return Map.copyOf(result);
        } catch (IOException e) {
            throw new IllegalStateException("无法加载内置提示词", e);
        }
    }

    public static Map<String, String> group(Map<String, String> templates, String prefix) {
        Map<String, String> result = new LinkedHashMap<>();
        templates.forEach((key, value) -> {
            if (key.startsWith(prefix)) result.put(key.substring(prefix.length()), value);
        });
        return result;
    }

    public static String update(PromptSetting setting, Map<String, String> changes) {
        var values = setting.templates();
        changes.forEach((key, text) -> {
            if (!DEFAULTS.containsKey(key) || text == null || text.isBlank())
                throw BusinessException.badRequest("提示词不存在或内容为空");
            var required = VARIABLE.matcher(DEFAULTS.get(key)).results().map(m -> m.group()).sorted().toList();
            var actual = VARIABLE.matcher(text).results().map(m -> m.group()).sorted().toList();
            if (!required.equals(actual)) throw BusinessException.badRequest("请保留模板变量 " + String.join("、", required));
            values.put(key, text.strip());
        });
        values.entrySet().removeIf(entry -> entry.getValue().equals(DEFAULTS.get(entry.getKey())));
        return JSON.toJSONString(values);
    }
}
