package com.exiwave.transfer;

import org.springframework.stereotype.Component;

import java.util.Optional;
import java.util.UUID;

@Component
public class DbTransferBlobStore implements TransferBlobStore {
    private final TransferRepositories.Blobs blobs;

    public DbTransferBlobStore(TransferRepositories.Blobs blobs) {
        this.blobs = blobs;
    }

    @Override public void put(UUID sessionId, byte[] data) { blobs.save(new TransferBlob(sessionId, data)); }
    @Override public Optional<byte[]> get(UUID sessionId) { return blobs.findById(sessionId).map(TransferBlob::getData); }
    @Override public void delete(UUID sessionId) { if (blobs.existsById(sessionId)) blobs.deleteById(sessionId); }
}
