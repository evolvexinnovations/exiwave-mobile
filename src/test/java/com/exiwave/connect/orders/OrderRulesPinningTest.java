package com.exiwave.connect.orders;

import com.exiwave.common.error.ApiException;
import com.exiwave.connect.catalog.CatalogImageService;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.support.Json;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Pins the rules mutation testing (6 Nov 2026) showed could be broken without any unit test noticing. */
class OrderRulesPinningTest {
    static Object j(String s) { return Json.any(s); }

    @Test
    void phonesOnTheOrder() {
        Map<String, String> f = new LinkedHashMap<>();
        f.put("orders.0.shipping_address.phone", "+91 62815 97586");
        f.put("orders.0.billing.Mobile", "06281597586");         // same number: counted once
        f.put("orders.0.customer.mobileNumber", "9000011111");
        f.put("_phone.0", "+1 (415) 555-0100");
        f.put("orders.0.phone_verified", "true");                // not a number
        f.put("orders.0.name", "#1001 9876543210");              // a number in a non-phone field is ignored
        f.put("orders.0.zip", "500001");
        assertThat(OrderSystems.orderPhones(f)).containsExactly("6281597586", "9000011111", "4155550100");
        assertThat(OrderSystems.orderPhones(Map.of())).isEmpty();
    }

    @Test
    void phonesAnywhereInTheAnswer() {
        assertThat(OrderSystems.allPhones(j("[{\"a\":[{\"contact\":{\"PHONE\":\"111\"}}]},{\"mobile\":null},{\"x\":{\"phone\":{\"number\":\"222\"}}}]")))
                .containsExactly("111");                          // a phone key holding an object is searched inside, nested lists too
        assertThat(OrderSystems.allPhones(j("{\"phone\":\"9\",\"b\":{\"phone\":\"9\"},\"c\":{\"mobile\":7}}"))).containsExactly("9", "7");
        assertThat(OrderSystems.allPhones(null)).isEmpty();
        assertThat(OrderSystems.allPhones(j("{\"note\":\"call 9876543210\"}"))).isEmpty();
    }

    @Test
    void last10Digits() {
        assertThat(OrderSystems.last10(null)).isNull();
        assertThat(OrderSystems.last10("1234567")).isNull();             // 7 digits: too short to be a phone
        assertThat(OrderSystems.last10("12345678")).isEqualTo("12345678");
        assertThat(OrderSystems.last10("9876543210")).isEqualTo("9876543210");
        assertThat(OrderSystems.last10("+91-98765-43210")).isEqualTo("9876543210");
        assertThat(OrderSystems.last10("0919876543210")).isEqualTo("9876543210");
    }

    @Test
    void orderNumbers() {
        assertThat(OrderSystems.cleanOrder(null)).isNull();
        assertThat(OrderSystems.cleanOrder("ORDER 77")).isEqualTo("77");
        assertThat(OrderSystems.cleanOrder("Order No. 77")).isEqualTo("77");
        assertThat(OrderSystems.cleanOrder("No.78")).isEqualTo("78");
        assertThat(OrderSystems.cleanOrder("A-12/3")).isEqualTo("A-12/3");
        assertThat(OrderSystems.cleanOrder("1 2 3")).isEqualTo("123");
        assertThat(OrderSystems.cleanOrder("x".repeat(40))).hasSize(40);
        assertThat(OrderSystems.cleanOrder("x".repeat(41))).isNull();
        assertThat(OrderSystems.cleanOrder("1;drop")).isNull();
    }

    @Test
    void storeAndSiteAddresses() {
        assertThatThrownBy(() -> OrderSystems.shopName(null)).isInstanceOf(ApiException.class);
        assertThat(OrderSystems.shopName("http://shop1.myshopify.com")).isEqualTo("shop1");
        assertThatThrownBy(() -> OrderSystems.siteUrl(null)).isInstanceOf(ApiException.class);
        assertThat(OrderSystems.siteUrl("https://shop.example.in/store///")).isEqualTo("https://shop.example.in/store");
        assertThat(OrderSystems.siteUrl("HTTPS://Shop.example.in")).isEqualTo("HTTPS://Shop.example.in");
        assertThatThrownBy(() -> OrderSystems.siteUrl("https://localhost")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> OrderSystems.siteUrl("https://shop.in/?x=1")).isInstanceOf(ApiException.class);
    }

    @Test
    void shiprocketAndShopifyEdges() {
        assertThat(OrderSystems.shiprocket("S", j("[{\"tracking_data\":{\"track_status\":0,\"error\":\"Order is Cancelled\"}}]"), Map.of()).status()).isEqualTo("Cancelled");
        assertThat(OrderSystems.shiprocket("S", j("[{\"tracking_data\":{\"track_status\":1}}]"), Map.of()).status()).isEqualTo("Shipped");
        assertThat(OrderSystems.shiprocket("S", j("[{\"tracking_data\":{\"track_status\":\"0\"}}]"), Map.of()).found()).isFalse();
        assertThat(OrderSystems.shiprocket("S", j("[]"), Map.of()).found()).isFalse();
        // cancelled wins over a shipment status
        assertThat(OrderSystems.shopify("1", j("{\"orders\":[{\"cancelled_at\":\"2026-11-01\",\"fulfillments\":[{\"shipment_status\":\"delivered\"}]}]}"), Map.of()).status()).isEqualTo("Cancelled");
        assertThat(OrderSystems.shopify("1", j("{\"orders\":[{\"fulfillment_status\":\"partial\"}]}"), Map.of()).status()).isEqualTo("Partly shipped");
        assertThat(OrderSystems.shopify("1", j("{\"orders\":[{\"fulfillment_status\":\"restocked\"}]}"), Map.of()).status()).isEqualTo("Restocked");
    }

    @Test
    void customFieldsAndDates() {
        Object body = j("{\"s\":\"ready\",\"t\":\"https://t.in/1\",\"when\":\"2026-11-09\",\"status\":\"ignored\"}");
        var l = OrderSystems.custom("9", body, Map.of("statusPath", "s", "trackingPath", "t", "etaPath", "when"), Map.of());
        assertThat(l.summary()).isEqualTo("Order 9: Ready. Expected: 2026-11-09.\nTrack it here: https://t.in/1");
        // an ISO date-time is cut to the date; a 10-character date or other text is kept
        assertThat(OrderSystems.custom("9", j("{\"status\":\"x\",\"eta\":\"2026-11-09T10:00\"}"), Map.of(), Map.of()).summary()).contains("Expected: 2026-11-09.");
        assertThat(OrderSystems.custom("9", j("{\"status\":\"x\",\"eta\":\"2026-11-09 T\"}"), Map.of(), Map.of()).summary()).contains("Expected: 2026-11-09 T.");
        assertThat(OrderSystems.custom("9", j("{\"status\":\"x\",\"eta\":\"tomorrow\"}"), Map.of(), Map.of()).summary()).contains("Expected: tomorrow.");
        assertThat(OrderSystems.custom("9", j("{\"nothing\":1}"), Map.of("statusPath", "s"), Map.of()).found()).isFalse();
    }

    @Test
    void photosAreTypedByTheirBytes() throws Exception {
        var sniff = CatalogImageService.class.getDeclaredMethod("sniff", byte[].class);
        sniff.setAccessible(true);
        assertThat(sniff.invoke(null, (Object) new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF})).isEqualTo("image/jpeg");
        assertThat(sniff.invoke(null, (Object) new byte[]{(byte) 0xFF, (byte) 0xD8})).isNull();
        assertThat(sniff.invoke(null, (Object) new byte[]{(byte) 0xFF, (byte) 0xD9, (byte) 0xFF})).isNull();
        assertThat(sniff.invoke(null, (Object) new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A})).isEqualTo("image/png");
        assertThat(sniff.invoke(null, (Object) new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A})).isNull();
        assertThat(sniff.invoke(null, (Object) new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0B})).isNull();
        assertThat(sniff.invoke(null, (Object) "RIFF0000WEBP".getBytes())).isEqualTo("image/webp");
        assertThat(sniff.invoke(null, (Object) "RIFF0000WAVE".getBytes())).isNull();
        assertThat(sniff.invoke(null, (Object) "RIFF0000WEB".getBytes())).isNull();
        assertThat(sniff.invoke(null, (Object) "<svg onload=alert(1)>".getBytes())).isNull();
        assertThat(sniff.invoke(null, (Object) "GIF89a".getBytes())).isNull();
    }

    @Test
    void businessNamesAreCappedAndNullSafe() {
        assertThat(BusinessAccount.nameKey(null)).isNull();
        assertThat(BusinessAccount.nameKey("a".repeat(120))).hasSize(120);
        assertThat(BusinessAccount.nameKey("a".repeat(121))).hasSize(120);
        assertThat(BusinessAccount.nameKey("Ab-C 1")).isEqualTo("abc1");
    }

    @Test
    void everySignatureByteMatters() throws Exception {
        var sniff = CatalogImageService.class.getDeclaredMethod("sniff", byte[].class);
        sniff.setAccessible(true);
        byte[][] good = { {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF}, {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}, "RIFF0000WEBP".getBytes() };
        int[][] checked = { {0, 1, 2}, {0, 1, 2, 3, 4, 5, 6, 7}, {0, 1, 2, 3, 8, 9, 10, 11} };
        for (int g = 0; g < good.length; g++) {
            assertThat(sniff.invoke(null, (Object) good[g])).as("signature " + g).isNotNull();
            for (int i : checked[g]) {
                byte[] bad = good[g].clone();
                bad[i] = (byte) (bad[i] ^ 0x20);
                assertThat(sniff.invoke(null, (Object) bad)).as("signature " + g + " byte " + i).isNull();
            }
        }
    }

    @Test
    void onlyTheLastPartOfAFieldNameDecidesItIsAPhone() {
        assertThat(OrderSystems.orderPhones(Map.of("orders.0.phonebook.title", "9876543210", "mobile_app.version", "12345678"))).isEmpty();
        assertThat(OrderSystems.orderPhones(Map.of("phone", "9876543210"))).containsExactly("9876543210");
    }
}
