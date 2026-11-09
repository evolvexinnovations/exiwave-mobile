package com.exiwave.common.audit;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.annotation.PreDestroy;
import org.springframework.boot.autoconfigure.jdbc.DataSourceProperties;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;

/**
 * Writes audit rows on a tiny connection pool of their own, in autocommit.
 *
 * <p>Why not {@code REQUIRES_NEW} on the main pool: an audited request already holds one connection for its
 * transaction, so a nested audit transaction needed a second one at the same time. With more concurrent audited
 * requests than half the pool, every request held one connection and waited for another — nobody could proceed, and
 * all failed after the 5 s connection timeout (load test: 60 people signing in at once → 80 % HTTP 500). A separate
 * pool can never be part of that circular wait: an audit insert takes ~1 ms and gives its connection straight back.
 * Autocommit also keeps the old guarantee: a rolled-back operation still leaves its audit trail.</p>
 */
@Component
public class AuditWriter {
    static final int POOL_SIZE = 2;
    private final HikariDataSource pool;
    private final JdbcTemplate jdbc;

    public AuditWriter(DataSourceProperties props) {
        HikariConfig c = new HikariConfig();
        c.setPoolName("audit");
        c.setJdbcUrl(props.determineUrl());
        c.setUsername(props.determineUsername());
        c.setPassword(props.determinePassword());
        if (props.getDriverClassName() != null) c.setDriverClassName(props.getDriverClassName());
        c.setMaximumPoolSize(POOL_SIZE);
        c.setMinimumIdle(0);                 // no standing connections: it only holds one while writing
        c.setIdleTimeout(60_000);
        c.setConnectionTimeout(5_000);
        c.setAutoCommit(true);
        c.setInitializationFailTimeout(-1);  // never block start-up on the audit pool
        this.pool = new HikariDataSource(c);
        this.jdbc = new JdbcTemplate(pool);
    }

    void insert(AuditEvent e) {
        jdbc.update("insert into audit_event (id, occurred_at, actor_user_id, actor_device_id, action, target_type, target_id, outcome, request_id, metadata, org_id) "
                        + "values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                e.getId(), Timestamp.from(e.getOccurredAt()), e.getActorUserId(), e.getActorDeviceId(), e.getAction(), e.getTargetType(), e.getTargetId(),
                e.getOutcome(), e.getRequestId(), e.getMetadata(), e.getOrgId());
    }

    @PreDestroy
    void close() { pool.close(); }
}
