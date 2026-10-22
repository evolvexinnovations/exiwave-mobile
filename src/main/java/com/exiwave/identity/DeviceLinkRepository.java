package com.exiwave.identity;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.UUID;

public interface DeviceLinkRepository extends JpaRepository<DeviceLink, UUID> {
    Optional<DeviceLink> findByCode(String code);
}
