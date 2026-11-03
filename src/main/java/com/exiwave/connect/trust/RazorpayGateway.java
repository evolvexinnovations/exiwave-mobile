package com.exiwave.connect.trust;

import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.Map;

/**
 * Razorpay Orders API + signature checks. The key secret never leaves the server: the browser gets only the
 * public key id and the order id, and the payment counts only when Razorpay's signature checks out.
 * See https://razorpay.com/docs/payments/server-integration/java/ (orders, payment signature, webhooks).
 */
@Component
public class RazorpayGateway {
    public record Order(String id, long amount, String currency, String status) {}

    private final TrustProperties props;
    private final ObjectMapper json;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();

    public RazorpayGateway(TrustProperties props, ObjectMapper json) {
        this.props = props;
        this.json = json;
    }

    public boolean configured() { return props.razorpay().configured(); }

    public String keyId() { return props.razorpay().keyId(); }

    public Order createOrder(long amountPaise, String currency, String receipt, Map<String, String> notes) {
        if (!configured()) throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "Payments aren't switched on yet. Please try again later.");
        try {
            String body = json.writeValueAsString(Map.of("amount", amountPaise, "currency", currency, "receipt", receipt, "notes", notes));
            String auth = Base64.getEncoder().encodeToString((props.razorpay().keyId() + ":" + props.razorpay().keySecret()).getBytes(StandardCharsets.UTF_8));
            HttpRequest req = HttpRequest.newBuilder(URI.create(props.razorpay().baseUrl().replaceAll("/+$", "") + "/v1/orders"))
                    .timeout(Duration.ofSeconds(15)).header("Authorization", "Basic " + auth).header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body)).build();
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() / 100 != 2) {
                org.slf4j.LoggerFactory.getLogger(getClass()).warn("razorpay order failed: HTTP {}", res.statusCode());
                throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "The payment service didn't accept the order. Please try again.");
            }
            JsonNode n = json.readTree(res.body());
            if (n.path("amount").asLong() != amountPaise || !currency.equals(n.path("currency").asText()))
                throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "The payment service returned an unexpected order.");
            return new Order(n.path("id").asText(), n.path("amount").asLong(), n.path("currency").asText(), n.path("status").asText());
        } catch (ApiException e) {
            throw e;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "The payment service is unreachable. Please try again.");
        } catch (Exception e) {
            throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "The payment service is unreachable. Please try again.");
        }
    }

    /** Checkout handler signature: HMAC-SHA256(order_id + "|" + payment_id, key_secret), hex. */
    public boolean paymentSignatureValid(String orderId, String paymentId, String signature) {
        if (!configured() || orderId == null || paymentId == null || signature == null) return false;
        return Hashing.constantTimeEquals(Hashing.hmacSha256Hex(props.razorpay().keySecret(), orderId + "|" + paymentId), signature.trim().toLowerCase());
    }

    /** Webhook signature: HMAC-SHA256(raw body, webhook_secret), hex, in X-Razorpay-Signature. */
    public boolean webhookSignatureValid(String rawBody, String signature) {
        String secret = props.razorpay().webhookSecret();
        if (secret == null || secret.isBlank() || rawBody == null || signature == null) return false;
        return Hashing.constantTimeEquals(Hashing.hmacSha256Hex(secret, rawBody), signature.trim().toLowerCase());
    }
}
