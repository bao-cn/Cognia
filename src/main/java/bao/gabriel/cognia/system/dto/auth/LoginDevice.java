package bao.gabriel.cognia.system.dto.auth;

/** Public session handle, without any access, refresh or device credentials. */
public record LoginDevice(String id, String name, boolean mobile, String ip, Long loginTime,
                          Long lastActiveTime, boolean current) {
}
