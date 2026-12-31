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
    void relaySeparatesPhoneAndDesktopAndRevokesPendingRequests() throws Exception {
        var controller = new MobileRelayController();
        var mvc = MockMvcBuilders.standaloneSetup(controller).build();
        var user = LoginUser.builder().userId(77L).build();
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user, null));
        MobileRelayController.Registration room;
        try {
            room = controller.open().getBody();
        } finally {
            SecurityContextHolder.clearContext();
        }
        assertNotNull(room);
        String id = "X-Cognia-Room", secret = "X-Cognia-Desktop", base = "/api/v1/mobile/";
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
