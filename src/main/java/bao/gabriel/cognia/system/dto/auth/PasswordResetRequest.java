package bao.gabriel.cognia.system.dto.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record PasswordResetRequest(
        @NotBlank(message = "请输入用户名或邮箱")
        @Size(max = 128, message = "账号长度不能超过 128 个字符")
        String account,

        @NotBlank(message = "请输入邮箱验证码")
        @Pattern(regexp = "^\\d{6}$", message = "请输入 6 位邮箱验证码")
        String code,

        @NotBlank(message = "请输入新密码")
        @Size(min = 8, max = 32, message = "密码长度需为 8-32 位")
        @Pattern(regexp = "^(?=.*[A-Za-z])(?=.*\\d).{8,32}$",
                message = "密码长度需为 8-32 位，且同时包含字母和数字")
        String newPassword
) {
}
