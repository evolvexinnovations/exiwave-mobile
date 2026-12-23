package com.exiwave.abuse;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.ContactService;
import com.exiwave.identity.UserService;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

/**
 * Abuse reports. Filing a report never reveals anything to the reported user. Reports are reviewed by
 * operators through the internal API; automatic enforcement is limited to a metric/alert when a user
 * accumulates many distinct reports (no automatic suspension without human review).
 */
@Service
public class AbuseService {
    private final AbuseReportRepository reports;
    private final UserService users;
    private final ContactService contacts;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final MeterRegistry metrics;
    private final Clock clock;

    public AbuseService(AbuseReportRepository reports, UserService users, ContactService contacts, RateLimiter rateLimiter, AuditService audit, MeterRegistry metrics, Clock clock) {
        this.reports = reports;
        this.users = users;
        this.contacts = contacts;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.metrics = metrics;
        this.clock = clock;
    }

    public record ReportRequest(UUID reportedUserId, UUID groupId, UUID statusId, @NotNull @Pattern(regexp = "SPAM|HARASSMENT|ILLEGAL|OTHER") String category,
                                @Size(max = 500) String note, boolean alsoBlock, UUID channelId, UUID communityId) {
        public ReportRequest(UUID reportedUserId, UUID groupId, UUID statusId, String category, String note, boolean alsoBlock) {
            this(reportedUserId, groupId, statusId, category, note, alsoBlock, null, null);
        }
        public ReportRequest(UUID reportedUserId, UUID groupId, UUID statusId, String category, String note, boolean alsoBlock, UUID channelId) {
            this(reportedUserId, groupId, statusId, category, note, alsoBlock, channelId, null);
        }
    }
    public record ReportView(UUID id, UUID reporterId, UUID reportedUserId, UUID groupId, UUID statusId, String category, String note, String state, Instant createdAt) {}

    @Transactional
    public ReportView report(AuthenticatedUser me, ReportRequest req) {
        rateLimiter.check("abuse:report:" + me.userId(), 30, Duration.ofDays(1));
        if (req.reportedUserId() == null && req.groupId() == null && req.statusId() == null && req.channelId() == null && req.communityId() == null) throw ApiException.badRequest("Report a user, group, circle, status or channel.");
        if (req.reportedUserId() != null && req.reportedUserId().equals(me.userId())) throw ApiException.badRequest("You cannot report yourself.");
        AbuseReport draft = new AbuseReport(me.userId(), req.reportedUserId(), req.groupId(), req.statusId(), req.category(), req.note(), clock.instant());
        draft.setChannelId(req.channelId());
        draft.setCommunityId(req.communityId());
        AbuseReport r = reports.save(draft);
        if (req.alsoBlock() && req.reportedUserId() != null) contacts.block(me, req.reportedUserId());
        audit.success(me.userId(), me.deviceId(), "ABUSE_REPORTED", "report", r.getId().toString());
        metrics.counter("exiwave.abuse.reports", "category", req.category()).increment();
        if (req.reportedUserId() != null && reports.countByReportedUserIdAndCreatedAtAfter(req.reportedUserId(), clock.instant().minus(Duration.ofDays(7))) >= 5) {
            metrics.counter("exiwave.abuse.threshold_reached").increment();
        }
        return view(r);
    }

    @Transactional(readOnly = true)
    public PageResponse<ReportView> queue(String state, int page, int size) {
        return PageResponse.from(reports.findByStateOrderByCreatedAtAsc(state, PageRequest.of(page, Math.min(size, 200))), AbuseService::view);
    }

    @Transactional
    public ReportView review(UUID id, String state) {
        AbuseReport r = reports.findById(id).orElseThrow(() -> ApiException.notFound("Report"));
        if (!state.matches("OPEN|REVIEWED|DISMISSED")) throw ApiException.badRequest("Unknown state.");
        r.setState(state);
        return view(reports.save(r));
    }

    static ReportView view(AbuseReport r) {
        return new ReportView(r.getId(), r.getReporterId(), r.getReportedUserId(), r.getGroupId(), r.getStatusId(), r.getCategory(), r.getNote(), r.getState(), r.getCreatedAt());
    }
}
