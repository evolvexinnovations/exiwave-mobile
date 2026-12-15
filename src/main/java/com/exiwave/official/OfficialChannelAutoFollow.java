package com.exiwave.official;

import com.exiwave.channels.ChannelEntities;
import com.exiwave.channels.ChannelRepositories;
import com.exiwave.common.events.DomainEvents;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;

/**
 * Every new account follows the official "ExiWave" channel from the moment it's created, so feature
 * announcements (posted from App Admin) reach them too - existing accounts were backfilled once in
 * V93__official_announcements.sql.
 */
@Component
public class OfficialChannelAutoFollow {
    private final ChannelRepositories.Follows follows;
    private final Clock clock;

    public OfficialChannelAutoFollow(ChannelRepositories.Follows follows, Clock clock) {
        this.follows = follows;
        this.clock = clock;
    }

    @EventListener
    @Transactional
    public void on(DomainEvents.AccountStateChanged e) {
        if (!"CREATED".equals(e.state())) return;
        if (e.userId().equals(OfficialAccount.USER_ID)) return;
        if (follows.existsById(new ChannelEntities.MemberKey(OfficialAccount.CHANNEL_ID, e.userId()))) return;
        follows.save(new ChannelEntities.Follow(OfficialAccount.CHANNEL_ID, e.userId(), clock.instant()));
    }
}
