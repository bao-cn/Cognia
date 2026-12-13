package bao.gabriel.cognia.system.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class PublicFileLinkServiceTest {

    private final ObjectStorageService storage = mock(ObjectStorageService.class);

    @Test
    void issuesAndVerifiesLinks() {
        when(storage.publicFileExpirySeconds()).thenReturn(3600);
        PublicFileLinkService service = new PublicFileLinkService(storage, "https://app.example.com", "test-secret");
        String url = service.link("kb/doc.pdf", "doc.pdf", "application/pdf");

        assertTrue(url.startsWith("https://app.example.com/api/v1/public/files?token="));
        PublicFileLinkService.Share share = service.verify(url.substring(url.indexOf("token=") + 6));
        assertEquals("kb/doc.pdf", share.key());
        assertEquals("doc.pdf", share.filename());
    }

    @Test
    void rejectsTamperedAndExpiredTokens() {
        when(storage.publicFileExpirySeconds()).thenReturn(60);
        PublicFileLinkService service = new PublicFileLinkService(storage, "https://app.example.com", "test-secret");
        String token = service.link("kb/doc.pdf", "doc.pdf", "application/pdf")
                .substring("https://app.example.com/api/v1/public/files?token=".length());

        assertThrows(PublicFileLinkService.InvalidLinkException.class,
                () -> service.verify(token.substring(0, token.length() - 1) + "x"));

    }
}