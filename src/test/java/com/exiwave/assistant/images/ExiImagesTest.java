package com.exiwave.assistant.images;

import com.exiwave.assistant.AssistantService.Status;
import com.exiwave.common.ratelimit.RateLimiter;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;

import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

class ExiImagesTest {
    static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10, 0, 0};

    /** In-memory twin of exi_image_quota. */
    static class MemQuota implements QuotaStore {
        final Map<String, Integer> used = new HashMap<>();
        final Map<String, LocalDate> period = new HashMap<>();
        static String k(UUID u, String kind) { return u + "/" + kind; }
        @Override public boolean reserve(UUID u, String kind, LocalDate p, int limit) {
            String k = k(u, kind);
            int n = p.equals(period.get(k)) ? used.getOrDefault(k, 0) : 0;
            if (n >= limit) return false;
            used.put(k, n + 1); period.put(k, p); return true;
        }
        @Override public void refund(UUID u, String kind, LocalDate p) { String k = k(u, kind); if (p.equals(period.get(k))) used.put(k, Math.max(0, used.getOrDefault(k, 0) - 1)); }
        @Override public int used(UUID u, String kind, LocalDate p) { String k = k(u, kind); return p.equals(period.get(k)) ? used.getOrDefault(k, 0) : 0; }
        @Override public void delete(UUID u) { used.keySet().removeIf(k -> k.startsWith(u + "/")); period.keySet().removeIf(k -> k.startsWith(u + "/")); }
    }

    static class FakeProvider implements ImageProvider {
        boolean fail; final AtomicInteger calls = new AtomicInteger(); String lastPrompt;
        @Override public Optional<Image> generate(String prompt) { calls.incrementAndGet(); lastPrompt = prompt; return fail ? Optional.empty() : Optional.of(new Image(PNG, "image/png")); }
        @Override public boolean enabled() { return true; }
    }

    final MemQuota quota = new MemQuota();
    final FakeProvider provider = new FakeProvider();
    final UUID me = UUID.randomUUID();

    ExiImages images(ImageProvider p, ExiImages.Period per, Clock clock) {
        return new ExiImages(p, quota, mock(RateLimiter.class), new SimpleMeterRegistry(), clock, new ExiImages.Settings(10, per));
    }
    ExiImages images() { return images(provider, ExiImages.Period.TOTAL, Clock.systemUTC()); }

    @Test void recognisesImageRequests() {
        assertThat(ExiImages.imageRequest("Draw a picture of a cat on the moon")).contains("a cat on the moon");
        assertThat(ExiImages.imageRequest("can you generate an image of Hyderabad at night?")).contains("Hyderabad at night");
        assertThat(ExiImages.imageRequest("create a logo for my bakery Sweet Bites")).contains("my bakery Sweet Bites");
        assertThat(ExiImages.imageRequest("hey exi, make me a cartoon picture: a dancing elephant")).contains("a dancing elephant");
        assertThat(ExiImages.imageRequest("make a drawing")).contains("");
        assertThat(ExiImages.imageRequest("what is a picture element in HTML")).isEmpty();
        assertThat(ExiImages.imageRequest("how do I make a photo collage in Canva")).isEmpty();
        assertThat(ExiImages.imageRequest("play songs on YouTube")).isEmpty();
    }

    @Test void tenImagesPerAccountThenPoliteStepByStep() {
        ExiImages ex = images();
        for (int i = 1; i <= 10; i++) {
            var r = ex.generate(me, "a cat on the moon", "en");
            assertThat(r.status()).isEqualTo(Status.DONE);
            assertThat(r.action()).isEqualTo("image.generate");
            assertThat(r.data()).containsEntry("mime", "image/png").containsEntry("remaining", 10 - i).containsEntry("limit", 10);
            assertThat((String) r.data().get("imageBase64")).isEqualTo(Base64.getEncoder().encodeToString(PNG));
        }
        var last = ex.quota(me);
        assertThat(last.remaining()).isZero();
        var r = ex.generate(me, "a dog", "en");
        assertThat(r.status()).isEqualTo(Status.UNSUPPORTED);
        assertThat(r.message()).contains("used all 10").contains("1. Open ChatGPT").contains("5. Back in ExiWave").contains("a dog");
        assertThat(provider.calls.get()).isEqualTo(10);
        // Another account has its own 10.
        assertThat(ex.generate(UUID.randomUUID(), "a dog", "en").status()).isEqualTo(Status.DONE);
    }

    /** 11 Dec (owner): an UNLIMITED Exi grant means no picture limit; everyone else keeps theirs. */
    @Test void unlimitedGrantHasNoPictureLimit() {
        ExiImages ex = images();
        UUID vip = UUID.randomUUID();
        ex.setUnlimited(u -> u.equals(vip));
        for (int i = 0; i < 25; i++) assertThat(ex.generate(vip, "a cat on the moon", "en").status()).isEqualTo(Status.DONE);
        var r = ex.generate(vip, "one more", "en");
        assertThat(r.message()).isEqualTo("Here's your image.");
        assertThat(r.data()).containsEntry("unlimited", true);
        assertThat(ex.quota(vip).period()).isEqualTo("unlimited");
        assertThat(quota.used(vip, "image", java.time.LocalDate.of(2000, 1, 1))).isZero();
        for (int i = 0; i < 10; i++) ex.generate(me, "x", "en");
        assertThat(ex.generate(me, "x", "en").status()).isEqualTo(Status.UNSUPPORTED);
        assertThat(ExiImages.firstSentence("यह रही आपकी तस्वीर। आपके पास 3 बची हैं।")).isEqualTo("यह रही आपकी तस्वीर।");
    }

    @Test void failedAttemptIsNotCounted() {
        provider.fail = true;
        var r = images().generate(me, "a lighthouse", "en");
        assertThat(r.status()).isEqualTo(Status.FAILED);
        assertThat(r.message()).contains("wasn't counted").contains("1. ");
        assertThat(images().quota(me).used()).isZero();
    }

    @Test void notSetUpExplainsHowToDoItElsewhere() {
        var r = images(ImageProvider.DISABLED, ExiImages.Period.TOTAL, Clock.systemUTC()).generate(me, "a sunset", "te");
        assertThat(r.status()).isEqualTo(Status.UNSUPPORTED);
        assertThat(r.message()).contains("ChatGPT").contains("1.").contains("5.");
        assertThat(r.message()).contains("క్షమించండి");
    }

    @Test void harmfulRequestsRefusedPolitelyWithoutUsingTheAllowance() {
        var r = images().generate(me, "a naked woman", "en");
        assertThat(r.status()).isEqualTo(Status.UNSUPPORTED);
        assertThat(r.message()).startsWith("Sorry").doesNotContain("ChatGPT");
        assertThat(provider.calls.get()).isZero();
        assertThat(images().quota(me).used()).isZero();
    }

    @Test void emptyPromptAsksWhatToDraw() {
        assertThat(images().generate(me, "  ", "hi").status()).isEqualTo(Status.NEEDS_CLARIFICATION);
    }

    @Test void dailyPeriodResetsAtMidnightInIndia() {
        // 23:59 IST on 2 Dec, then 00:01 IST on 3 Dec (18:29 / 18:31 UTC).
        Clock late = Clock.fixed(Instant.parse("2026-12-02T18:29:00Z"), ZoneOffset.UTC);
        Clock next = Clock.fixed(Instant.parse("2026-12-02T18:31:00Z"), ZoneOffset.UTC);
        ExiImages a = images(provider, ExiImages.Period.DAY, late);
        for (int i = 0; i < 10; i++) assertThat(a.generate(me, "x", "en").status()).isEqualTo(Status.DONE);
        var over = a.generate(me, "x", "en");
        assertThat(over.status()).isEqualTo(Status.UNSUPPORTED);
        assertThat(over.message()).contains("today's images").contains("10 more tomorrow").contains("1. Open ChatGPT");
        assertThat(images(provider, ExiImages.Period.DAY, next).generate(me, "x", "en").status()).isEqualTo(Status.DONE);
    }

    @Test void twentyQuestionsADayThenPoliteSteps() {
        Clock day = Clock.fixed(Instant.parse("2026-12-02T10:00:00Z"), ZoneOffset.UTC);
        ExiQuestions q = new ExiQuestions(quota, new SimpleMeterRegistry(), day, 20, ZoneId.of("Asia/Kolkata"));
        for (int i = 0; i < 20; i++) assertThat(q.take(me, "en")).isEmpty();
        var over = q.take(me, "hi");
        assertThat(over).isPresent();
        assertThat(over.get().status()).isEqualTo(Status.UNSUPPORTED);
        assertThat(over.get().action()).isEqualTo("exi.limit");
        assertThat(over.get().message()).contains("20").contains("1. ChatGPT");
        assertThat(q.allowance(me).remaining()).isZero();
        q.giveBack(me);
        assertThat(q.allowance(me).remaining()).isEqualTo(1);
        // Pictures and questions are counted separately.
        assertThat(images().quota(me).used()).isZero();
        // 0 = no limit.
        ExiQuestions open = new ExiQuestions(quota, new SimpleMeterRegistry(), day, 0, ZoneId.of("Asia/Kolkata"));
        for (int i = 0; i < 50; i++) assertThat(open.take(me, "en")).isEmpty();
    }

    @Test void monthlyPeriodResetsNextMonth() {
        Clock nov = Clock.fixed(Instant.parse("2026-11-20T10:00:00Z"), ZoneOffset.UTC);
        Clock dec = Clock.fixed(Instant.parse("2026-12-02T10:00:00Z"), ZoneOffset.UTC);
        ExiImages n = images(provider, ExiImages.Period.MONTH, nov);
        for (int i = 0; i < 10; i++) n.generate(me, "x", "en");
        assertThat(n.generate(me, "x", "en").message()).contains("this month");
        assertThat(images(provider, ExiImages.Period.MONTH, dec).generate(me, "x", "en").status()).isEqualTo(Status.DONE);
    }

    @Test void imageTypeCheckedByBytes() {
        assertThat(OpenAiCompatibleImageProvider.mime(PNG)).isEqualTo("image/png");
        assertThat(OpenAiCompatibleImageProvider.mime(new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0})).isEqualTo("image/jpeg");
        assertThat(OpenAiCompatibleImageProvider.mime("<html>error</html>".getBytes())).isNull();
    }
}
