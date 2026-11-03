package com.exiwave.connect.channel;

import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.ConnectEnums.BusinessStatus;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.trust.TrustGate;
import com.exiwave.connect.workflow.NodeType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

/**
 * Channel capability discovery. Every channel declares what it can show (buttons, lists, product cards, media, …) and
 * how its availability stands. The workflow builder asks which chat steps render natively on which channel and which fall
 * back (ExiWave already sends a numbered-text fallback with every interactive message, so a channel without buttons still
 * works by "reply with the number"). Only channels marked LIVE carry customer traffic today; the rest are listed honestly
 * with what they need (a provider account, or not built yet) — nothing pretends to be connected.
 */
@Service
public class ChannelCatalog {
    public enum Availability { LIVE, NEEDS_PROVIDER, PLANNED }
    public enum Support { NATIVE, FALLBACK, UNSUPPORTED }

    /** What a channel can display. 0 = not supported. */
    public record Capabilities(int maxTextChars, int maxButtons, int maxListRows, boolean listSections, boolean productCards, boolean images,
                               boolean documents, boolean audio, boolean video, boolean location, boolean readReceipts, boolean typing,
                               boolean businessInitiatedNeedsTemplate, boolean endToEndEncrypted) {}
    public record ChannelType(String code, String name, String group, Availability availability, String requirement, Capabilities capabilities) {}
    public record ConnectedChannel(String code, String name, UUID businessAccountId, String handle, String displayName, String status, boolean answering) {}
    public record StepSupport(String nodeType, String label, Map<String, Support> byChannel, Map<String, String> notes) {}

    static final List<ChannelType> TYPES = List.of(
            new ChannelType("EXIWAVE_APP", "ExiWave app (business chat)", "ExiWave", Availability.LIVE, null,
                    new Capabilities(4096, 3, 10, false, true, true, true, true, true, true, true, true, false, true)),
            new ChannelType("EXIWAVE_WEB", "ExiWave Web (web.exiwave.org)", "ExiWave", Availability.LIVE, null,
                    new Capabilities(4096, 3, 10, false, true, true, true, true, true, true, true, true, false, true)),
            new ChannelType("WEB_WIDGET", "Website chat widget", "ExiWave", Availability.PLANNED, "Not built yet.",
                    new Capabilities(4096, 3, 10, false, true, true, true, false, false, false, false, true, false, false)),
            new ChannelType("WHATSAPP", "WhatsApp Business Platform", "Messaging", Availability.NEEDS_PROVIDER,
                    "Needs a Meta Business account, a WhatsApp Business phone number and an approved display name (Cloud API).",
                    new Capabilities(4096, 3, 10, true, true, true, true, true, true, true, true, false, true, false)),
            new ChannelType("TELEGRAM", "Telegram", "Messaging", Availability.NEEDS_PROVIDER, "Needs a Telegram bot token from @BotFather.",
                    new Capabilities(4096, 8, 8, false, false, true, true, true, true, true, false, true, false, false)),
            new ChannelType("MESSENGER", "Facebook Messenger", "Messaging", Availability.NEEDS_PROVIDER, "Needs a Facebook Page and Meta app review.",
                    new Capabilities(2000, 3, 13, false, true, true, true, true, true, false, true, true, true, false)),
            new ChannelType("INSTAGRAM", "Instagram messaging", "Messaging", Availability.NEEDS_PROVIDER, "Needs an Instagram professional account linked to a Page.",
                    new Capabilities(1000, 3, 13, false, true, true, false, true, true, false, true, true, true, false)),
            new ChannelType("SMS", "SMS", "Messaging service", Availability.NEEDS_PROVIDER,
                    "Needs an SMS provider (MSG91 / AWS SNS) and, in India, DLT-registered templates for business-initiated messages.",
                    new Capabilities(1000, 0, 0, false, false, false, false, false, false, false, false, false, true, false)),
            new ChannelType("EMAIL", "Email", "Messaging service", Availability.NEEDS_PROVIDER, "Needs a verified sending domain (Amazon SES).",
                    new Capabilities(20000, 0, 0, false, false, true, true, false, false, false, false, false, false, false)),
            new ChannelType("VOICE_IVR", "Voice / IVR", "Voice", Availability.PLANNED, "Not built yet (needs a SIP / PSTN provider).",
                    new Capabilities(0, 9, 9, false, false, false, false, true, false, false, false, false, false, false)));

    private final ConnectRepositories.BusinessAccounts businesses;
    private final ConnectAccess access;
    private final TrustGate trust;

    public ChannelCatalog(ConnectRepositories.BusinessAccounts businesses, ConnectAccess access, TrustGate trust) {
        this.businesses = businesses;
        this.access = access;
        this.trust = trust;
    }

    public List<ChannelType> types() { return TYPES; }

    public Optional<ChannelType> type(String code) { return TYPES.stream().filter(t -> t.code().equals(code)).findFirst(); }

    /** The organization's channels in use: each business account is reachable in the ExiWave app and on ExiWave Web. */
    @Transactional(readOnly = true)
    public List<ConnectedChannel> connected(AuthenticatedUser me, UUID orgId) {
        var ctx = access.require(me, orgId, Permission.ORG_VIEW);
        List<ConnectedChannel> out = new ArrayList<>();
        for (BusinessAccount b : businesses.findByOrgIdOrderByDisplayNameAsc(ctx.orgId())) {
            boolean answering = b.getStatus() == BusinessStatus.ACTIVE && trust.canAnswer(b);
            String status = b.getStatus() != BusinessStatus.ACTIVE ? b.getStatus().name() : answering ? "ANSWERING" : "WAITING_FOR_VERIFICATION_OR_PLAN";
            for (String code : List.of("EXIWAVE_APP", "EXIWAVE_WEB"))
                out.add(new ConnectedChannel(code, type(code).orElseThrow().name(), b.getId(), b.getHandle(), b.getDisplayName(), status, answering));
        }
        return out;
    }

    /** For every chat step: native on which channels, numbered-text fallback on which, impossible on which. */
    public List<StepSupport> stepSupport() {
        List<StepSupport> out = new ArrayList<>();
        for (NodeType n : NodeType.values()) {
            if (n.kind() != NodeType.Kind.CONVERSATION) continue;
            Map<String, Support> by = new LinkedHashMap<>();
            Map<String, String> notes = new LinkedHashMap<>();
            for (ChannelType c : TYPES) {
                Support s = support(n, c.capabilities());
                by.put(c.code(), s);
                if (s == Support.FALLBACK) notes.put(c.code(), fallbackNote(n));
            }
            out.add(new StepSupport(n.name(), n.label(), by, notes));
        }
        return out;
    }

    static Support support(NodeType n, Capabilities c) {
        if (c.maxTextChars() == 0) return n == NodeType.SERVICE_MENU || n == NodeType.BUTTON_MENU || n == NodeType.CONFIRMATION ? Support.FALLBACK : Support.UNSUPPORTED;
        return switch (n) {
            case SERVICE_MENU -> c.maxListRows() > 0 ? Support.NATIVE : Support.FALLBACK;
            case BUTTON_MENU, CONFIRMATION -> c.maxButtons() > 0 ? Support.NATIVE : Support.FALLBACK;
            case PRODUCT_LIST, PRODUCT_DETAILS -> c.productCards() ? Support.NATIVE : Support.FALLBACK;
            default -> Support.NATIVE;
        };
    }

    static String fallbackNote(NodeType n) {
        return switch (n) {
            case SERVICE_MENU, BUTTON_MENU, CONFIRMATION -> "Sent as a numbered list — the customer replies with the number or the option's name.";
            case PRODUCT_LIST, PRODUCT_DETAILS -> "Sent as text with names, prices and links.";
            default -> "Sent as plain text.";
        };
    }
}
