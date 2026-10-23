package com.exiwave.backup;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.UUID;

public interface ChatBackupRepository extends JpaRepository<ChatBackup, UUID> {}
