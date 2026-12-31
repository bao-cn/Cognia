package bao.gabriel.cognia.mobile;

import bao.gabriel.cognia.security.SecurityUtils;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.context.request.async.DeferredResult;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Short-lived, in-memory rendezvous. The server never receives the QR key.
 * Only an authenticated desktop can register. The desktop and phone use
 * separate random capabilities, never a user credential, on subsequent calls.
 */
@RestController
@RequestMapping("/api/v1/mobile")
public class MobileRelayController {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final ConcurrentHashMap<String, Room> rooms = new ConcurrentHashMap<>();

    public record Registration(String room, String desktop) {}
    private record Call(String payload, DeferredResult<ResponseEntity<String>> response) {}

    private static String secret() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static ResponseEntity<String> result(int status, String body) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(body);
    }

    private static final class Room {
        final long owner;
        final String desktop = secret();
        final long expires = System.currentTimeMillis() + 8 * 3600_000L + 180_000;
        volatile long heartbeat = System.currentTimeMillis();
        final LinkedHashMap<String, Call> calls = new LinkedHashMap<>();
        DeferredResult<ResponseEntity<String>> poll;

        Room(long owner) { this.owner = owner; }

        boolean expired() {
            long now = System.currentTimeMillis();
            return now >= expires || now - heartbeat >= 90_000;
        }

        // Deliver each envelope at most once. A retry is a new sealed request.
        void deliver() {
            if (poll == null) return;
            for (var entry : calls.entrySet()) {
                Call call = entry.getValue();
                if (call.payload() == null || call.response().isSetOrExpired()) continue;
                if (poll.setResult(result(200, entry.getKey() + "." + call.payload()))) {
                    entry.setValue(new Call(null, call.response()));
                }
                poll = null;
                return;
            }
        }

        synchronized void close() {
            heartbeat = 0;
            if (poll != null) poll.setResult(result(410, ""));
            calls.values().forEach(c -> c.response().setResult(result(410, "")));
            calls.clear();
        }
    }

    @Scheduled(fixedDelay = 30_000)
    public void cleanup() {
        rooms.forEach((id, room) -> {
            if (room.expired() && rooms.remove(id, room)) room.close();
        });
    }

    @PostMapping("/open")
    @PreAuthorize("hasAuthority('chat:use')")
    public synchronized ResponseEntity<Registration> open() {
        long owner = SecurityUtils.getUserId();
        if (rooms.size() >= 1024 || rooms.values().stream().filter(r -> r.owner == owner).count() >= 6)
            return ResponseEntity.status(429).build();
        String id = secret();
        Room room = new Room(owner);
        rooms.put(id, room);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Registration(id, room.desktop));
    }

    @PostMapping({"/poll", "/call", "/reply", "/close"})
    public Object exchange(HttpServletRequest request) throws IOException {
        String id = request.getHeader("X-Cognia-Room");
        Room room = id == null ? null : rooms.get(id);
        String action = request.getRequestURI().substring(request.getRequestURI().lastIndexOf('/') + 1);
        if (room == null || room.expired() || (!action.equals("call") &&
                !room.desktop.equals(request.getHeader("X-Cognia-Desktop")))) return result(410, "");
        String payload = null;
        if (action.equals("call") || action.equals("reply")) {
            int max = action.equals("call") ? 40_960 : 2_097_152;
            if (request.getContentLengthLong() > max) return result(413, "");
            byte[] bytes = request.getInputStream().readNBytes(max + 1);
            if (bytes.length < 40 || bytes.length > max) return result(413, "");
            payload = new String(bytes, StandardCharsets.US_ASCII);
        }
        synchronized (room) {
            if (room.expired()) return result(410, "");
            switch (action) {
                case "poll" -> {
                    room.heartbeat = System.currentTimeMillis();
                    if (room.poll != null) room.poll.setResult(result(204, ""));
                    var pending = new DeferredResult<ResponseEntity<String>>(18_000L, result(204, ""));
                    room.poll = pending;
                    room.deliver();
                    return pending;
                }
                case "call" -> {
                    if (room.calls.size() >= 3) return result(429, "");
                    var response = new DeferredResult<ResponseEntity<String>>(16_000L, result(504, ""));
                    String key = UUID.randomUUID().toString();
                    response.onCompletion(() -> {
                        synchronized (room) { room.calls.remove(key); }
                    });
                    room.calls.put(key, new Call(payload, response));
                    room.deliver();
                    return response;
                }
                case "reply" -> {
                    Call call = room.calls.remove(request.getHeader("X-Cognia-Request"));
                    if (call == null || call.payload() != null) return result(404, "");
                    call.response().setResult(result(200, payload));
                    return result(204, "");
                }
                case "close" -> {
                    rooms.remove(id, room);
                    room.close();
                    return result(204, "");
                }
                default -> { return result(404, ""); }
            }
        }
    }
}
