package com.exiwave.transfer;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.domain.Pageable;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class TransferRepositories {
    private TransferRepositories() {}

    public interface Sessions extends JpaRepository<TransferSession, UUID> {
        @Query("select s from TransferSession s where s.expiresAt < :now and s.state in ('CREATED','READY')")
        List<TransferSession> findExpired(Instant now, Pageable pageable);
        @Query("select s.id from TransferSession s where s.state in ('COMPLETED','EXPIRED','CANCELLED') and s.createdAt < :before")
        List<UUID> findFinishedBefore(Instant before, Pageable pageable);
        @Modifying @Query("delete from TransferSession s where s.id in :ids")
        int deleteByIds(List<UUID> ids);
        @Query("select s.id from TransferSession s where s.senderId = :userId or s.recipientUserId = :userId")
        List<UUID> idsInvolving(UUID userId);
        long countBySenderIdAndStateIn(UUID senderId, List<String> states);
        /** 5 Dec: abandoned uploads (created, never filled) of one sender, oldest first. */
        @Query("select s from TransferSession s where s.senderId = :senderId and s.state = 'CREATED' and s.createdAt < :before order by s.createdAt asc")
        List<TransferSession> findAbandoned(@org.springframework.data.repository.query.Param("senderId") UUID senderId,
                                            @org.springframework.data.repository.query.Param("before") java.time.Instant before,
                                            org.springframework.data.domain.Pageable page);
        List<TransferSession> findByStatusIdIn(List<UUID> statusIds);
    }

    public interface Blobs extends JpaRepository<TransferBlob, UUID> {}
}
