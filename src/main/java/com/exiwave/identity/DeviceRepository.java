package com.exiwave.identity;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface DeviceRepository extends JpaRepository<Device, UUID> {
    List<Device> findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(UUID userId);
    Optional<Device> findByIdAndUserId(UUID id, UUID userId);
    long countByUserIdAndRevokedAtIsNull(UUID userId);
    List<Device> findByPushToken(String pushToken);

    @Query("select d from Device d where d.userId in :userIds and d.revokedAt is null")
    List<Device> findActiveByUserIds(List<UUID> userIds);
}
