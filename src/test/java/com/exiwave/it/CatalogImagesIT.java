package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/** Product photos are uploaded (not linked), typed by their bytes, size-capped, and usable only on the uploader's items. */
class CatalogImagesIT extends AbstractIT {
    static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 'I', 'H', 'D', 'R', 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0};

    private String org(Session s) throws Exception {
        return data(postJson("/api/v1/connect/register", s, Map.of("name", "Photos " + UUID.randomUUID().toString().substring(0, 5), "industryCode", "RETAIL", "acceptTerms", true)).andReturn()).get("id").asText();
    }
    private org.springframework.mock.web.MockHttpServletResponse upload(String orgId, Session s, String type, byte[] body) throws Exception {
        var b = put("/api/v1/connect/orgs/" + orgId + "/catalog/images").contentType(type).content(body).header("X-Client", "web");
        return mvc.perform(s == null ? b : auth(b, s)).andReturn().getResponse();
    }

    @Test
    void uploadShowAndUseOnlyOnYourOwnItems() throws Exception {
        Session a = signUp(), b = signUp();
        String orgA = org(a), orgB = org(b);

        var up = upload(orgA, a, "image/png", PNG);
        assertThat(up.getStatus()).as(up.getContentAsString()).isEqualTo(200);
        JsonNode img = json.readTree(up.getContentAsString()).get("data");
        String url = img.get("url").asText();
        assertThat(img.get("contentType").asText()).isEqualTo("image/png");
        assertThat(url).contains("/api/v1/public/catalog/images/" + img.get("id").asText());

        // anyone (the customer's app) can load it, with safe headers
        var shown = mvc.perform(get("/api/v1/public/catalog/images/" + img.get("id").asText())).andReturn().getResponse();
        assertThat(shown.getStatus()).isEqualTo(200);
        assertThat(shown.getContentType()).isEqualTo("image/png");
        assertThat(shown.getContentAsByteArray()).isEqualTo(PNG);
        assertThat(shown.getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(mvc.perform(get("/api/v1/public/catalog/images/" + UUID.randomUUID())).andReturn().getResponse().getStatus()).isEqualTo(404);

        // the uploader's item may use it without any allowed link domain; another business may not
        Map<String, Object> item = Map.of("type", "PRODUCT", "name", "Orange Banarasi silk saree", "priceMinor", 120000, "currency", "INR", "actionType", "SHOW_DETAILS", "imageUrl", url);
        var saved = postJson("/api/v1/connect/orgs/" + orgA + "/catalog/items", a, item).andReturn().getResponse();
        assertThat(saved.getStatus()).as(saved.getContentAsString()).isEqualTo(200);
        assertThat(json.readTree(saved.getContentAsString()).get("data").get("imageUrl").asText()).isEqualTo(url);
        var borrowed = postJson("/api/v1/connect/orgs/" + orgB + "/catalog/items", b, item).andReturn().getResponse();
        assertThat(borrowed.getStatus()).isEqualTo(400);
        assertThat(borrowed.getContentAsString()).contains("another organization");
        // other sites' images still need an allowed domain
        assertThat(postJson("/api/v1/connect/orgs/" + orgA + "/catalog/items", a, Map.of("type", "PRODUCT", "name", "X", "imageUrl", "https://images.example.com/1.jpg"))
                .andReturn().getResponse().getStatus()).isEqualTo(400);
    }

    @Test
    void onlyRealPhotosFromMembersAreAccepted() throws Exception {
        Session a = signUp(), stranger = signUp();
        String orgA = org(a);
        // the bytes decide: SVG / HTML sent as "image/png" is refused
        var svg = upload(orgA, a, "image/png", "<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>".getBytes());
        assertThat(svg.getStatus()).isEqualTo(415);
        assertThat(upload(orgA, a, "image/jpeg", new byte[0]).getStatus()).isEqualTo(400);
        byte[] big = new byte[2 * 1024 * 1024 + 10];
        big[0] = (byte) 0xFF; big[1] = (byte) 0xD8; big[2] = (byte) 0xFF;
        assertThat(upload(orgA, a, "image/jpeg", big).getStatus()).isEqualTo(413);
        assertThat(upload(orgA, stranger, "image/png", PNG).getStatus()).isIn(403, 404);
        assertThat(upload(orgA, null, "image/png", PNG).getStatus()).isEqualTo(401);
        // a JPEG and a WebP are fine
        byte[] jpg = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 16, 'J', 'F', 'I', 'F'};
        byte[] webp = {'R', 'I', 'F', 'F', 4, 0, 0, 0, 'W', 'E', 'B', 'P', 'V', 'P', '8', ' '};
        assertThat(upload(orgA, a, "image/jpeg", jpg).getStatus()).isEqualTo(200);
        assertThat(json.readTree(upload(orgA, a, "application/octet-stream", webp).getContentAsString()).get("data").get("contentType").asText()).isEqualTo("image/webp");
    }
}
