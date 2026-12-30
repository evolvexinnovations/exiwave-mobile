package com.exiwave.notifications.push;

import com.exiwave.common.config.ExiWaveProperties;
import com.fasterxml.jackson.databind.JsonNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Expo push service adapter (the mobile client registers Expo push tokens). Titles/bodies are generic
 * category labels; the client renders details locally from the ids in {@code data}.
 */
public class ExpoPushProvider implements PushProvider {
    private static final Logger log = LoggerFactory.getLogger(ExpoPushProvider.class);
    private final RestClient client;
    private final String receiptsUrl;

    public ExpoPushProvider(ExiWaveProperties props) {
        var f = new org.springframework.http.client.SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(5));
        f.setReadTimeout(Duration.ofSeconds(10));
        RestClient.Builder b = RestClient.builder().baseUrl(props.push().expo().url()).requestFactory(f)
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE);
        if (props.push().expo().accessToken() != null && !props.push().expo().accessToken().isBlank()) {
            b.defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + props.push().expo().accessToken());
        }
        this.client = b.build();
        this.receiptsUrl = receiptsUrl(props.push().expo().url());
    }

    /** https://exp.host/--/api/v2/push/send → …/push/getReceipts */
    static String receiptsUrl(String sendUrl) {
        return sendUrl.endsWith("/send") ? sendUrl.substring(0, sendUrl.length() - "/send".length()) + "/getReceipts" : sendUrl + "/../getReceipts";
    }

    /** Expo returns at most 1000 receipts per request. */
    static final int EXPO_MAX_RECEIPTS = 1000;

    @Override
    public Map<String, Receipt> receipts(List<String> ticketIds) {
        Map<String, Receipt> out = new LinkedHashMap<>();
        for (int from = 0; from < ticketIds.size(); from += EXPO_MAX_RECEIPTS) {
            List<String> ids = ticketIds.subList(from, Math.min(ticketIds.size(), from + EXPO_MAX_RECEIPTS));
            try {
                JsonNode res = client.post().uri(receiptsUrl).contentType(MediaType.APPLICATION_JSON).body(Map.of("ids", ids)).retrieve().body(JsonNode.class);
                out.putAll(parseReceipts(res));
            } catch (RestClientException e) {
                log.warn("expo receipts request failed: {}", e.getClass().getSimpleName());
            }
        }
        return out;
    }

    static Map<String, Receipt> parseReceipts(JsonNode res) {
        Map<String, Receipt> out = new LinkedHashMap<>();
        JsonNode data = res == null ? null : res.get("data");
        if (data == null || !data.isObject()) return out;
        data.fields().forEachRemaining(e -> {
            String status = e.getValue().path("status").asText("");
            String error = e.getValue().path("details").path("error").asText("");
            if (error.isEmpty()) error = e.getValue().path("message").asText("");
            out.put(e.getKey(), "ok".equals(status) ? new Receipt("ok", null) : new Receipt("error", error.isEmpty() ? status : error));
        });
        return out;
    }

    static final int EXPO_MAX_PER_REQUEST = 100;
    /** Data-only "fetch now" push: no title, body or sound. */
    public static final String SILENT_SYNC_TYPE = "message.sync";

    @Override
    public List<PushResult> send(List<PushMessage> batch) {
        List<Map<String, Object>> body = new ArrayList<>();
        int[] primaryIndex = new int[batch.size()];
        int batchIndex = 0;
        for (PushMessage m : batch) {
            if (SILENT_SYNC_TYPE.equals(m.type())) {            // muted chat: the wake-up alone, no banner
                primaryIndex[batchIndex++] = body.size();
                body.add(silentSync(m, false));
                continue;
            }
            Map<String, Object> msg = new LinkedHashMap<>();
            msg.put("to", m.token());
            boolean chat = "message.new".equals(m.type());
            msg.put("title", chat ? messageTitle(m.data()) : callTitle(m.type(), m.data()) != null ? callTitle(m.type(), m.data()) : title(m.type(), m.data()));
            // Channels are public broadcasts (not end-to-end encrypted), so the post preview can be shown.
            msg.put("body", "channel.post".equals(m.type()) && !m.data().getOrDefault("preview", "").isBlank() ? m.data().get("preview")
                    : "connect.notify".equals(m.type()) && !m.data().getOrDefault("message", "").isBlank() ? m.data().get("message")
                    : chat ? messageBody(m.data()) : callBody(m.type(), m.data()) != null ? callBody(m.type(), m.data()) : bodyFor(m.type()));
            // 11 Dec: every push of one chat shares an Android tag, so a new one REPLACES the one already showing
            // (with the new count) instead of stacking up - and the app's own notification for that chat uses the same id.
            String tag = chat ? chatTag(m.data()) : likeTag(m.type(), m.data());
            if (tag != null) msg.put("tag", tag);
            // 28 Dec (owner: activity notifications late or missing on the phone): every VISIBLE push goes high
            // priority. "default" is FCM normal priority on Android, which a dozing phone (and vivo's battery manager)
            // holds back until its next maintenance window - group invites, likes, channel posts arrived much later
            // or not at all. Each of these shows a notification, which is what FCM's high priority is for.
            msg.put("priority", "high");
            // Android: the channel decides the sound/vibration/lock-screen behaviour (set up by the app);
            // iOS: play the per-category sound bundled with the app (falls back to the system sound).
            msg.put("channelId", channelFor(m.type(), m.data()));
            String sound = sound(m.type(), m.data());
            if (sound != null) msg.put("sound", sound);
            Map<String, String> data = new LinkedHashMap<>(m.data());
            data.put("type", m.type());
            msg.put("data", data);
            if ("call.cancelled".equals(m.type())) {
                msg.put("_contentAvailable", true);
            }
            // TC-275: a call invitation is only worth delivering while it can still be answered (the ring
            // lasts 45 s): FCM/APNs drop it after that instead of ringing a phone for a call that's over.
            if ("call.incoming".equals(m.type()) || "call.group".equals(m.type())) msg.put("ttl", 45);
            primaryIndex[batchIndex++] = body.size();
            body.add(msg);
            Map<String, Object> wake = wakeUp(m);
            if (wake != null) body.add(wake);
        }
        // Expo accepts at most 100 messages per request; the wake-ups can double a batch, so post in chunks.
        JsonNode[] tickets = new JsonNode[body.size()];
        boolean[] unreachable = new boolean[body.size()];
        for (int from = 0; from < body.size(); from += EXPO_MAX_PER_REQUEST) {
            int to = Math.min(body.size(), from + EXPO_MAX_PER_REQUEST);
            try {
                JsonNode res = client.post().contentType(MediaType.APPLICATION_JSON).body(body.subList(from, to)).retrieve().body(JsonNode.class);
                JsonNode data = res == null ? null : res.get("data");
                for (int k = from; k < to; k++) tickets[k] = data != null && data.isArray() && k - from < data.size() ? data.get(k - from) : null;
            } catch (RestClientException e) {
                log.warn("expo push batch failed: {}", e.getClass().getSimpleName());
                for (int k = from; k < to; k++) unreachable[k] = true;
            }
        }
        List<PushResult> results = new ArrayList<>();
        for (int i = 0; i < batch.size(); i++) {
            int at = primaryIndex[i];
            results.add(unreachable[at] ? new PushResult(batch.get(i).outboxId(), Outcome.RETRYABLE_FAILURE, null, "provider_unreachable")
                    : toResult(batch.get(i), tickets[at]));
        }
        return results;
    }

    private static PushResult toResult(PushMessage m, JsonNode ticket) {
        if (ticket == null) return new PushResult(m.outboxId(), Outcome.RETRYABLE_FAILURE, null, "no_ticket");
        String status = ticket.path("status").asText("");
        if ("ok".equals(status)) return new PushResult(m.outboxId(), Outcome.ACCEPTED, ticket.path("id").asText(null), null);
        String error = ticket.path("details").path("error").asText("");
        if ("DeviceNotRegistered".equals(error)) return new PushResult(m.outboxId(), Outcome.INVALID_TOKEN, null, error);
        if ("MessageTooBig".equals(error) || "InvalidCredentials".equals(error)) return new PushResult(m.outboxId(), Outcome.PERMANENT_FAILURE, null, error);
        return new PushResult(m.outboxId(), Outcome.RETRYABLE_FAILURE, null, error.isEmpty() ? status : error);
    }

    /** "Exi Stars" / "Gowthami" when the person allows names (see NotificationPreference), else the generic title. */
    static String messageTitle(Map<String, String> data) {
        String name = data.getOrDefault("chatName", "");
        if (name.isBlank()) return title("message.new", data);
        return "1".equals(data.get("mention")) ? name + " - you were mentioned" : name;
    }

    /** 18 Dec (owner): "Gowthami" as the title of a call push when the person allows names; else null (generic). */
    static String callTitle(String type, Map<String, String> data) {
        String name = data.getOrDefault("callerName", "");
        if (name.isBlank() || !("call.incoming".equals(type) || "call.missed".equals(type))) return null;
        return name;
    }

    /** "Incoming voice call" / "Incoming video call" / "Missed voice call" when the title names the caller. */
    static String callBody(String type, Map<String, String> data) {
        if (callTitle(type, data) == null) return null;
        boolean video = "VIDEO".equals(data.get("media"));
        return "call.incoming".equals(type) ? (video ? "Incoming video call" : "Incoming voice call")
                : (video ? "Missed video call" : "Missed voice call");
    }

    /** "You have a new message." or "3 new messages". */
    static String messageBody(Map<String, String> data) {
        int n;
        try { n = Integer.parseInt(data.getOrDefault("unread", "1")); } catch (NumberFormatException e) { n = 1; }
        return n > 1 ? n + " new messages" : bodyFor("message.new");
    }

    /** The app's notification id for a chat (features/chat/notifier.ts chatNotificationId): "chat:group:<id>" / "chat:direct:<id>". */
    static String chatTag(Map<String, String> data) {
        String group = data.getOrDefault("groupId", "");
        if ("GROUP".equals(data.get("conversationType")) && !group.isBlank()) return "chat:group:" + group.toLowerCase(java.util.Locale.ROOT);
        String sender = data.getOrDefault("senderId", "");
        return sender.isBlank() ? null : "chat:direct:" + sender.toLowerCase(java.util.Locale.ROOT);
    }

    static String title(String type, Map<String, String> data) {
        return switch (type) {
            case "message.new" -> "1".equals(data.get("mention")) ? "You were mentioned in a group"
                    : "GROUP".equals(data.get("conversationType")) ? "New group message" : "New message";
            case "call.incoming" -> "Incoming call";
            case "call.group" -> "Incoming group call";
            case "call.missed" -> "Missed call";
            case "group.event" -> "Group update";
            case "group.voicechat.started" -> "Voice chat started";
            case "group.added" -> data.getOrDefault("groupName", "").isBlank() ? "Added to a group" : "Added to " + data.get("groupName");
            case "circle.added" -> "Added to a circle";
            case "circle.invite" -> "Circle invitation";
            case "status.new" -> "New status";
            case "status.like" -> "Status liked";
            case "status.live" -> "Status posted";
            case "channel.post", "channel.status" -> data.getOrDefault("channelName", "").isBlank() ? "Channel update" : data.get("channelName");
            // 30 Dec (tester row 33): asking to follow a private channel, and the answer.
            case "channel.join-request", "channel.join-approved" -> data.getOrDefault("channelName", "").isBlank() ? "Channel" : data.get("channelName");
            case "channel.admin-invite", "channel.admin-accepted", "channel.ownership" -> data.getOrDefault("channelName", "").isBlank() ? "Channel" : data.get("channelName");
            case "circle.event" -> "Circle update";
            case "circle.announcement", "circle.item-created" -> data.getOrDefault("circleName", "").isBlank() ? "Circle announcement" : data.get("circleName");
            case "circle.verification" -> "Circle verification";
            case "verification.queue" -> "Verification review";
            case "business.trust" -> "Business account";
            case "business.handoff" -> ("true".equals(data.get("reminder")) ? "Still waiting — " : "Customer waiting — ") + data.getOrDefault("businessName", "your business");
            case "reminder.due" -> data.getOrDefault("title", "").isBlank() ? "Reminder" : data.get("title");
            case "connect.notify" -> data.getOrDefault("title", "").isBlank() ? "Business update" : data.get("title");
            case "reminder.alarm" -> data.getOrDefault("title", "").isBlank() ? "Alarm" : "Alarm: " + data.get("title");
            case "security.event" -> "Security alert";
            case "game.challenge" -> "Game challenge";
            case "game.accepted" -> "Challenge accepted";
            case "game.finished" -> "Match over";
            default -> "ExiWave";
        };
    }

    static String bodyFor(String type) {
        return switch (type) {
            case "message.new" -> "You have a new message.";
            case "call.incoming" -> "Someone is calling you.";
            case "call.group" -> "A group call has started. Tap to join.";
            case "call.missed" -> "You missed a call.";
            case "reminder.due" -> "A reminder is due.";
            case "reminder.alarm" -> "Your alarm is ringing.";
            case "security.event" -> "There was a change to your account security.";
            case "game.challenge" -> "A friend challenged you to a game. Tap to play.";
            case "game.accepted" -> "Your challenge was accepted. It's game on!";
            case "game.finished" -> "Your match has finished. See how you did.";
            case "circle.verification" -> "There's an update on your circle's verification.";
            case "circle.announcement", "circle.item-created" -> "New announcement in your circle.";
            case "verification.queue" -> "A circle verification request needs review.";
            case "business.trust" -> "There's an update on your business account's verification, subscription or workflows.";
            case "business.handoff" -> "A customer asked for a person. Tap to reply.";
            case "connect.notify" -> "You have a new update.";
            case "channel.post" -> "New update from a channel you follow.";
            case "channel.status" -> "Posted a new status.";
            case "channel.join-request" -> "Someone asked to follow your channel. Open it to accept or decline.";
            case "channel.join-approved" -> "Your request was accepted. You now follow this channel.";
            case "channel.admin-invite" -> "You're invited to be an admin of this channel. Open it to accept.";
            case "channel.admin-accepted" -> "Your admin invite was accepted.";
            case "channel.ownership" -> "You're now the owner of this channel.";
            case "group.voicechat.started" -> "A voice chat started in your group. Tap to join.";
            case "status.like" -> "Someone liked your status.";
            case "status.live" -> "Your scheduled status is now live.";
            default -> "Open ExiWave to see what's new.";
        };
    }

    /** Android channel ids — must match the channels the app creates (see mobile core/push/push.ts). */
    static final String CH_PERSONAL = "messages-v2";
    static final String CH_GROUP = "groups-v2";
    static final String CH_COMMUNITY = "communities-v2";
    /** v3: the app gives this channel the ringtone (v2 rang like a message on many phones). */
    static final String CH_CALLS = "calls-v3";
    static final String CH_DEFAULT = "default";

    /**
     * A silent, data-only companion for a chat-message push. Android only runs the app's background
     * task for data-only pushes when the app is fully closed (iOS needs content-available), so the
     * visible "New message" push alone never let the phone fetch the message — the sender kept a
     * single tick until the app was opened. This wake-up makes the app sync, which acknowledges the
     * message and turns the sender's tick into "delivered". It carries only ids, never content.
     */
    static Map<String, Object> wakeUp(PushMessage m) {
        if ("message.new".equals(m.type())) return silentSync(m, true);
        if ("status.like".equals(m.type())) return likeName(m);
        return null;
    }

    /**
     * 30 Dec (owner: "when someone likes my status it first shows 'Someone', then the name"): the like push carries
     * the same Android tag as the app's own "Neetha liked your status" (likeNoticeModel.likeNoticeId), so the named
     * one REPLACES "Someone liked your status." in place instead of showing as a second notification.
     */
    static String likeTag(String type, Map<String, String> data) {
        if (!"status.like".equals(type) || data == null) return null;
        String status = data.getOrDefault("statusId", ""), liker = data.getOrDefault("likerId", "");
        return status.isBlank() || liker.isBlank() ? null : "slike:" + status + ":" + liker;
    }

    /** Data-only companion of a status-like push: the app looks the liker up in its own contacts. */
    public static final String LIKE_NAME_TYPE = "status.like.name";

    /**
     * The visible "status.like" push can't carry the liker's name (it passes through Expo/FCM and shows on
     * the lock screen; the server never knows your contact names anyway). This silent companion wakes the
     * app, which swaps the generic banner for "Neetha liked your status" using the name saved on the phone.
     */
    static Map<String, Object> likeName(PushMessage m) {
        Map<String, Object> wake = new LinkedHashMap<>();
        wake.put("to", m.token());
        wake.put("priority", "high");
        wake.put("_contentAvailable", true);
        Map<String, String> data = new LinkedHashMap<>();
        for (String k : new String[]{"statusId", "likerId"}) {
            String v = m.data().get(k);
            if (v != null) data.put(k, v);
        }
        data.put("type", LIKE_NAME_TYPE);
        wake.put("data", data);
        return wake;
    }

    /** `shown`: a visible push for the same message goes out too, so the app must not raise its own banner. */
    static Map<String, Object> silentSync(PushMessage m, boolean shown) {
        Map<String, Object> wake = new LinkedHashMap<>();
        wake.put("to", m.token());
        wake.put("priority", "high");
        wake.put("_contentAvailable", true);
        Map<String, String> data = new LinkedHashMap<>();
        for (String k : new String[]{"envelopeId", "conversationType", "groupId", "senderId", "deliveryId", "ackToken", "fallback"}) {
            String v = m.data().get(k);
            if (v != null) data.put(k, v);
        }
        data.put("shown", shown ? "1" : "0");
        data.put("type", SILENT_SYNC_TYPE);
        wake.put("data", data);
        return wake;
    }

    /** 23 Dec: a Groups / Circles / Channels tone + vibration the person picked (the app made that channel). */
    static String channelFor(String type, Map<String, String> data) {
        String custom = data == null ? null : data.get("androidChannel");
        if (custom != null && custom.matches("^exi-c-[a-z]{2,12}-[a-z]{2,12}-v1$") && !type.startsWith("call.")) return custom;
        return channel(type, data);
    }

    static String channel(String type, Map<String, String> data) {
        if (type.startsWith("call.")) return CH_CALLS;
        if (type.startsWith("message.")) return "GROUP".equals(data.get("conversationType")) ? CH_GROUP : CH_PERSONAL;
        if (type.startsWith("group.")) return CH_GROUP;
        if (type.startsWith("circle.")) return CH_COMMUNITY;   // circles are ExiWave's communities
        if (type.startsWith("channel.")) return CH_COMMUNITY;  // channel updates: the quieter community channel
        return CH_DEFAULT;
    }

    /** iOS sound file name (bundled by the app); null = silent (call cancel) or system default. */
    static String sound(String type, Map<String, String> data) {
        if ("call.cancelled".equals(type)) return null;
        return switch (channel(type, data)) {
            case CH_PERSONAL -> "personal.wav";
            case CH_GROUP -> "group.wav";
            case CH_COMMUNITY -> "community.wav";
            default -> "default";
        };
    }

    @Override
    public String name() { return "expo"; }
}
