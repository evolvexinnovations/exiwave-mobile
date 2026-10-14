package com.exiwave.transfer;

import java.util.Optional;
import java.util.UUID;

/** Port for temporary blob storage. The default implementation is the database; S3 is a documented option. */
public interface TransferBlobStore {
    void put(UUID sessionId, byte[] data);
    Optional<byte[]> get(UUID sessionId);
    void delete(UUID sessionId);
}
