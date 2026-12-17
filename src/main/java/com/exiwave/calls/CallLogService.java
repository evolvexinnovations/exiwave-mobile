package com.exiwave.calls;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.util.List;
import java.util.UUID;

/**
 * 5 Dec (owner): delete calls from MY call log — one, several, or all. Nothing is removed for the other person, and
 * the call records stay (abuse reports, limits). Only calls I was part of can be hidden: my 1:1 calls, and calls of
 * groups I'm in. A call that's still going can't be deleted.
 */
@Service
public class CallLogService {
    public static final int MAX_PER_REQUEST = 200;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public CallLogService(JdbcTemplate jdbc, Clock clock) { this.jdbc = jdbc; this.clock = clock; }

    @Transactional
    public int hide(AuthenticatedUser me, List<UUID> ids) {
        if (ids == null || ids.isEmpty()) return 0;
        if (ids.size() > MAX_PER_REQUEST) throw ApiException.badRequest("Delete at most " + MAX_PER_REQUEST + " calls at a time.");
        Timestamp now = Timestamp.from(clock.instant());
        int n = 0;
        for (UUID id : ids.stream().distinct().toList()) {
            n += jdbc.update("""
                    insert into call_log_hidden (user_id, call_id, hidden_at)
                    select ?, ?, ? where (
                      exists (select 1 from call_session c where c.id = ? and (c.caller_id = ? or c.callee_id = ?) and c.state = 'ENDED')
                      or exists (select 1 from group_call g join group_member m on m.group_id = g.group_id and m.user_id = ?
                                  where g.id = ? and g.state = 'ENDED'))
                    on conflict do nothing""", me.userId(), id, now, id, me.userId(), me.userId(), me.userId(), id);
        }
        return n;
    }

    /** "Clear call log": every ended call I can see now. */
    @Transactional
    public int clear(AuthenticatedUser me) {
        return clearFor(me.userId());
    }

    /**
     * 17 Dec (tester TC45): "Clear chat" also clears the calls shown in that chat — with one person (peerId) or in
     * one group (groupId). Only my log changes.
     */
    @Transactional
    public int clearWith(AuthenticatedUser me, UUID peerId, UUID groupId) {
        Timestamp now = Timestamp.from(clock.instant());
        if (peerId != null) return jdbc.update("""
                insert into call_log_hidden (user_id, call_id, hidden_at)
                select ?, c.id, ? from call_session c
                where ((c.caller_id = ? and c.callee_id = ?) or (c.caller_id = ? and c.callee_id = ?)) and c.state = 'ENDED'
                on conflict do nothing""", me.userId(), now, me.userId(), peerId, peerId, me.userId());
        if (groupId != null) return jdbc.update("""
                insert into call_log_hidden (user_id, call_id, hidden_at)
                select ?, g.id, ? from group_call g join group_member m on m.group_id = g.group_id and m.user_id = ?
                where g.group_id = ? and g.state = 'ENDED'
                on conflict do nothing""", me.userId(), now, me.userId(), groupId);
        return 0;
    }

    /**
     * 17 Dec (tester TC28/TC29): asking to delete the account empties the call log at once, like the chats on the
     * phone. Signing in again during the grace period cancels the deletion but does not bring the old log back
     * (the final purge deletes the call records themselves).
     */
    @org.springframework.context.event.EventListener
    public void onAccountState(com.exiwave.common.events.DomainEvents.AccountStateChanged e) {
        if ("DELETION_REQUESTED".equals(e.state())) clearFor(e.userId());
    }

    int clearFor(java.util.UUID userId) {
        AuthenticatedUser me = new AuthenticatedUser(userId, null, null);
        Timestamp now = Timestamp.from(clock.instant());
        int a = jdbc.update("""
                insert into call_log_hidden (user_id, call_id, hidden_at)
                select ?, c.id, ? from call_session c where (c.caller_id = ? or c.callee_id = ?) and c.state = 'ENDED'
                on conflict do nothing""", me.userId(), now, me.userId(), me.userId());
        int b = jdbc.update("""
                insert into call_log_hidden (user_id, call_id, hidden_at)
                select ?, g.id, ? from group_call g join group_member m on m.group_id = g.group_id and m.user_id = ? where g.state = 'ENDED'
                on conflict do nothing""", me.userId(), now, me.userId());
        return a + b;
    }
}
