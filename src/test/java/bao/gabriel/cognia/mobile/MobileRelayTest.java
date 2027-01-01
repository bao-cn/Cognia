package bao.gabriel.cognia.mobile;

import bao.gabriel.cognia.security.LoginUser;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class MobileRelayTest {
    @Test
    void authenticatedResumeSurvivesRelayRestartAndRotatesCapabilities() throws Exception {
        var relay = new MobileRelayController();
        var seed = "a".repeat(43);
        var user = LoginUser.builder().userId(77L).build();
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user, null));
        try {
            assertTrue(relay.open("invalid").getStatusCode().is4xxClientError());
            var initial = relay.open(seed).getBody();
            assertNotNull(initial);
            var next = relay.open(seed).getBody();
            assertNotNull(next);
            assertEquals(initial.room(), next.room());
            assertNotEquals(initial.desktop(), next.desktop());
            assertNotEquals(initial.stream(), next.stream());
            assertEquals(initial.room(), new MobileRelayController().open(seed).getBody().room());
            var mvc = MockMvcBuilders.standaloneSetup(relay).build();
            mvc.perform(post("/api/v1/mobile/poll").header("X-Cognia-Room", initial.room())
                    .header("X-Cognia-Desktop", initial.desktop())).andExpect(status().isGone());
            mvc.perform(post("/api/v1/mobile/close").header("X-Cognia-Room", next.room())
                    .header("X-Cognia-Desktop", next.desktop()).header("X-Cognia-Revoke", "1"))
                    .andExpect(status().isNoContent());
            mvc.perform(post("/api/v1/mobile/call").header("X-Cognia-Room", next.room()))
                    .andExpect(status().isConflict());
            assertEquals(409, relay.open(seed).getStatusCode().value());
            SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                    LoginUser.builder().userId(78L).build(), null));
            assertNotEquals(next.room(), relay.open(seed).getBody().room());
        } finally {
            SecurityContextHolder.clearContext();
        }
    }

    @Test
    void relaySeparatesPhoneAndDesktopAndRevokesPendingRequests() throws Exception {
        var controller = new MobileRelayController();
        var mvc = MockMvcBuilders.standaloneSetup(controller).build();
        var user = LoginUser.builder().userId(77L).build();
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user, null));
        MobileRelayController.Registration room;
        try {
            room = controller.open(null).getBody();
        } finally {
            SecurityContextHolder.clearContext();
        }
        assertNotNull(room);
        String id = "X-Cognia-Room", secret = "X-Cognia-Desktop", base = "/api/v1/mobile/";
        assertNotEquals(room.desktop(), room.stream());
        mvc.perform(get(base + "events").header(id, room.room()).header("X-Cognia-Stream", room.desktop()))
                .andExpect(status().isGone());
        mvc.perform(post(base + "event").header(id, room.room()).header(secret, room.stream()))
                .andExpect(status().isGone());
        mvc.perform(post(base + "call").header(id, room.room()).header("X-Cognia-Upload", "1")
                .content("x".repeat(524289))).andExpect(status().is(413));
        mvc.perform(post(base + "poll").header(id, room.room())).andExpect(status().isGone());
        mvc.perform(post(base + "call").header(id, room.room()).content("x".repeat(41000))).andExpect(status().is(413));
        var poll = mvc.perform(post(base + "poll").header(id, room.room()).header(secret, room.desktop()))
                .andExpect(request().asyncStarted()).andReturn();
        var phone = mvc.perform(post(base + "call").header(id, room.room()).content("X".repeat(60)))
                .andExpect(request().asyncStarted()).andReturn();
        var packet = mvc.perform(asyncDispatch(poll)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertTrue(packet.endsWith("." + "X".repeat(60)));
        var reply = post(base + "reply").header(id, room.room()).header("X-Cognia-Request", packet.substring(0, 36)).content("Y".repeat(60));
        mvc.perform(reply).andExpect(status().isGone());
        mvc.perform(reply.header(secret, room.desktop())).andExpect(status().isNoContent());
        mvc.perform(asyncDispatch(phone)).andExpect(content().string("Y".repeat(60)));
        var waiting = mvc.perform(post(base + "call").header(id, room.room()).content("Z".repeat(60)))
                .andExpect(request().asyncStarted()).andReturn();
        mvc.perform(post(base + "close").header(id, room.room()).header(secret, room.desktop())).andExpect(status().isNoContent());
        mvc.perform(asyncDispatch(waiting)).andExpect(status().isGone());
        mvc.perform(post(base + "call").header(id, room.room()).content("Z".repeat(60))).andExpect(status().isGone());
    }
}
