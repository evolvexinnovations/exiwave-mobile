package com.exiwave.connect.trust;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 23 Dec (workflow audit F8): Connect platform settings kept in {@code connect_setting}, and how long verification
 * reviews take (so an owner waiting for review sees a real number, not a promise).
 */
@Service
public class ConnectSettings {
    static final String TRIAL_DAYS = "workflow_trial_days";
    private final JdbcTemplate jdbc;
    private final ConnectAccess access;
    private final AuditService audit;

    public ConnectSettings(JdbcTemplate jdbc, ConnectAccess access, AuditService audit) {
        this.jdbc = jdbc;
        this.access = access;
        this.audit = audit;
    }

    /** Free trial for an organization's first workflow, in days; 0 = off (the default). */
    public int workflowTrialDays() {
        try {
            return jdbc.query("select value from connect_setting where key = ?", rs -> rs.next() ? Integer.parseInt(rs.getString(1)) : 0, TRIAL_DAYS);
        } catch (RuntimeException e) {
            return 0;
        }
    }

    public Map<String, Object> adminView(AuthenticatedUser me) {
        access.requirePlatform(me);
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("workflowTrialDays", workflowTrialDays());
        TrustDtos.ReviewTimes rt = reviewTimes();
        m.put("reviewTypicalHours", rt.typicalHours());
        m.put("reviews", rt.reviews());
        return m;
    }

    @Transactional
    public Map<String, Object> setTrialDays(AuthenticatedUser me, int days, String reason) {
        access.requireSuperAdmin(me);
        int d = Math.max(0, Math.min(30, days));
        jdbc.update("insert into connect_setting (key, value, updated_by, updated_at) values (?, ?, ?, now()) on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()",
                TRIAL_DAYS, String.valueOf(d), me.userId());
        audit.record(me.userId(), me.deviceId(), "CONNECT_TRIAL_DAYS_SET", "setting", TRIAL_DAYS, "SUCCESS", d + " days: " + reason.trim());
        return adminView(me);
    }

    /** Median hours from a request reaching review (PENDING) to ExiWave's decision, over the last 90 days; null with fewer than 3. */
    public TrustDtos.ReviewTimes reviewTimes() {
        try {
            return jdbc.query("""
                    with d as (
                      select extract(epoch from (dec.created_at - sub.created_at)) / 3600.0 as hours
                        from business_verification_event dec
                        join lateral (select s.created_at from business_verification_event s
                                       where s.business_account_id = dec.business_account_id and s.to_status = 'PENDING' and s.created_at <= dec.created_at
                                       order by s.created_at desc limit 1) sub on true
                       where dec.to_status in ('APPROVED', 'REJECTED', 'NEEDS_INFO') and dec.created_at > now() - interval '90 days')
                    select percentile_cont(0.5) within group (order by hours), count(*) from d""",
                    rs -> {
                        rs.next();
                        int n = rs.getInt(2);
                        double h = rs.getDouble(1);
                        return new TrustDtos.ReviewTimes(n >= 3 ? Math.round(h * 10) / 10.0 : null, n);
                    });
        } catch (RuntimeException e) {
            return new TrustDtos.ReviewTimes(null, 0);
        }
    }
}
