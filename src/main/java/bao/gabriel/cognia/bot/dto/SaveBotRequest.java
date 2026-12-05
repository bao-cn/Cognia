package bao.gabriel.cognia.bot.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.Map;

/**
 * Credentials are optional on update: a blank value preserves the stored one.
 */
public record SaveBotRequest(
        @NotBlank @Size(max = 64) String name,
        @NotBlank String platform,
        @Size(max = 64) String callbackToken,
        Map<String, String> credentials,
        @Size(max = 8000) String systemPrompt,
        @NotEmpty @Size(max = 50) List<Long> channelIds,
        Boolean securityMode,
        Boolean enabled
) {
}
