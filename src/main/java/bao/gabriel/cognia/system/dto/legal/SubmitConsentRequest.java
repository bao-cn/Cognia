package bao.gabriel.cognia.system.dto.legal;

import jakarta.validation.constraints.NotBlank;

public record SubmitConsentRequest(
        @NotBlank(message = "隐私政策版本不能为空")
        String privacyVersion,

        @NotBlank(message = "用户协议版本不能为空")
        String termsVersion
) {
}
