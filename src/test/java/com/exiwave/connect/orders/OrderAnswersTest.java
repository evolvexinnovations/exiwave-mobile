package com.exiwave.connect.orders;

import com.exiwave.common.error.ApiException;
import com.exiwave.connect.support.Json;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** How each system's answer becomes words a customer understands. */
class OrderAnswersTest {
    static Object j(String s) { return Json.any(s); }

    @Test
    void shopify() {
        var l = OrderSystems.shopify("1001", j("{\"orders\":[{\"id\":5551,\"fulfillment_status\":\"fulfilled\",\"fulfillments\":[{\"shipment_status\":\"out_for_delivery\",\"tracking_url\":\"https://track.example/a\",\"tracking_number\":\"AWB1\"}]}]}"), Map.of());
        assertThat(l.found()).isTrue();
        assertThat(l.status()).isEqualTo("Out for delivery");
        assertThat(l.summary()).isEqualTo("Order 1001: Out for delivery.\nTrack it here: https://track.example/a");
        assertThat(l.orderId()).isEqualTo("5551");
        assertThat(OrderSystems.shopify("1", j("{\"orders\":[{\"id\":1,\"fulfillment_status\":null}]}"), Map.of()).status()).isEqualTo("Order received — being packed");
        assertThat(OrderSystems.shopify("1", j("{\"orders\":[{\"id\":1,\"cancelled_at\":\"2026-11-01T10:00:00Z\",\"fulfillment_status\":null}]}"), Map.of()).status()).isEqualTo("Cancelled");
        assertThat(OrderSystems.shopify("1", j("{\"orders\":[]}"), Map.of()).found()).isFalse();
        // a tracking address that isn't https is never shown as a link
        var http = OrderSystems.shopify("1", j("{\"orders\":[{\"id\":1,\"fulfillment_status\":\"fulfilled\",\"fulfillments\":[{\"tracking_url\":\"http://x.example\",\"tracking_number\":\"T9\"}]}]}"), Map.of());
        assertThat(http.trackingUrl()).isNull();
        assertThat(http.summary()).contains("Tracking number: T9");
    }

    @Test
    void wooCommerce() {
        assertThat(OrderSystems.woo("77", j("{\"id\":77,\"status\":\"processing\"}"), Map.of()).status()).isEqualTo("Payment received — being packed");
        assertThat(OrderSystems.woo("77", j("{\"id\":77,\"status\":\"completed\"}"), Map.of()).summary()).isEqualTo("Order 77: Completed.");
        assertThat(OrderSystems.woo("77", j("{\"code\":\"woocommerce_rest_shop_order_invalid_id\"}"), Map.of()).found()).isFalse();
    }

    @Test
    void shiprocket() {
        var l = OrderSystems.shiprocket("SR1", j("[{\"tracking_data\":{\"track_status\":1,\"shipment_track\":[{\"current_status\":\"OUT FOR DELIVERY\",\"awb_code\":\"AWB9\",\"edd\":\"2026-11-08 18:00:00\"}],\"track_url\":\"https://shiprocket.co/tracking/AWB9\"}}]"), Map.of());
        assertThat(l.status()).isEqualTo("Out for delivery");
        assertThat(l.summary()).isEqualTo("Order SR1: Out for delivery. Expected: 2026-11-08 18:00:00.\nTrack it here: https://shiprocket.co/tracking/AWB9");
        assertThat(OrderSystems.shiprocket("X", j("[{\"tracking_data\":{\"track_status\":0,\"error\":\"No activities found\"}}]"), Map.of()).found()).isFalse();
    }

    @Test
    void otherSoftwareUsesThePickedFields_orCommonNames() {
        Object body = j("{\"data\":{\"state\":\"dispatched\",\"links\":{\"track\":\"https://t.example/1\"},\"eta\":\"2026-11-09T00:00:00Z\"}}");
        var auto = OrderSystems.custom("A1", body, Map.of(), Map.of());
        assertThat(auto.status()).isEqualTo("Dispatched");
        assertThat(auto.summary()).isEqualTo("Order A1: Dispatched. Expected: 2026-11-09.");
        var picked = OrderSystems.custom("A1", body, Map.of("statusPath", "data.state", "trackingPath", "data.links.track"), Map.of());
        assertThat(picked.trackingUrl()).isEqualTo("https://t.example/1");
        assertThat(OrderSystems.flatten(body)).containsEntry("data.links.track", "https://t.example/1").containsEntry("data.state", "dispatched");
    }

    @Test
    void orderNumbersAndAddressesAreCleanedOrRefused() {
        assertThat(OrderSystems.cleanOrder(" Order #1001 ")).isEqualTo("#1001");
        assertThat(OrderSystems.cleanOrder("no. 55")).isEqualTo("55");
        assertThat(OrderSystems.cleanOrder("../../admin")).isNull();
        assertThat(OrderSystems.cleanOrder("1001?x=1")).isNull();
        assertThat(OrderSystems.cleanOrder("")).isNull();
        assertThat(OrderSystems.shopName("https://Mehatha-Silk.myshopify.com/admin")).isEqualTo("mehatha-silk");
        assertThat(OrderSystems.shopName("mehatha-silk")).isEqualTo("mehatha-silk");
        assertThatThrownBy(() -> OrderSystems.shopName("evil.com/x?")).isInstanceOf(ApiException.class);
        assertThat(OrderSystems.siteUrl("mehathasilk.com/")).isEqualTo("https://mehathasilk.com");
        assertThatThrownBy(() -> OrderSystems.siteUrl("http://mehathasilk.com")).isInstanceOf(ApiException.class);
    }

    @Test
    void errorsArePlainWords() {
        var net = new com.exiwave.connect.integration.IntegrationGateway.CallResult("NETWORK_ERROR", null, null, 3, "Could not reach the remote system (ConnectException).", false, true);
        assertThat(OrderSystems.plainError(OrderSystems.Kind.SHOPIFY, net)).isEqualTo("We couldn't reach Shopify. Check the store address and try again.").doesNotContain("Exception");
        var denied = new com.exiwave.connect.integration.IntegrationGateway.CallResult("HTTP_ERROR", 401, null, 3, "HTTP 401", false, false);
        assertThat(OrderSystems.plainError(OrderSystems.Kind.WOOCOMMERCE, denied)).startsWith("Your WooCommerce shop refused the key");
        assertThat(OrderSystems.plainError(OrderSystems.Kind.SHIPROCKET, denied)).contains("email or password");
    }

    @Test
    void everyPhoneOnTheOrderIsFound_evenDeepOrLateInTheAnswer() {
        StringBuilder filler = new StringBuilder();
        for (int i = 0; i < 200; i++) filler.append("\"f").append(i).append("\":\"x\",");
        Object body = j("{\"orders\":[{" + filler + "\"customer\":{\"default_address\":{\"phone\":\"+91 62815 97586\"}},\"billing_address\":{\"mobile\":\"06281597586\"},\"phone\":null}]}");
        assertThat(OrderSystems.allPhones(body)).containsExactlyInAnyOrder("+91 62815 97586", "06281597586");
        assertThat(OrderSystems.orderPhones(Map.of("_phone.0", "+91 62815 97586", "_phone.1", "06281597586", "orders.0.name", "#1"))).containsExactly("6281597586");
        assertThat(OrderSystems.last10("12345")).isNull();
    }
}
