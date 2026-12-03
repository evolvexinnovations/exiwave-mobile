package com.exiwave.transfer;

import java.io.InputStream;
import java.net.URI;
import java.time.Duration;
import java.util.List;

/**
 * Private object storage for transfers too big for the relay table (QA TC-151: status videos up to 60 s
 * above 25 MB). The phone uploads the (already end-to-end encrypted) bytes straight to storage in parts,
 * using short-lived presigned URLs — the bytes never pass through the API servers and no storage
 * credentials ever reach the phone. Viewers get a short-lived presigned download URL after the usual
 * access check. Disabled (relay only) when no bucket is configured.
 */
public interface LargeObjectStore {
    boolean enabled();
    /** Bytes per part (the last part may be smaller). */
    long partSize();
    /** Largest object accepted for a status video. */
    long maxBytes();

    String startMultipart(String key);
    URI presignPart(String key, String uploadId, int partNumber, Duration ttl);
    void completeMultipart(String key, String uploadId, List<Part> parts);
    void abortMultipart(String key, String uploadId);
    /** Size of the stored object, or -1 if it isn't there. */
    long size(String key);
    URI presignGet(String key, Duration ttl);
    /** For old app versions that download through the API: the object as a stream. */
    InputStream open(String key);
    void delete(String key);

    record Part(int partNumber, String etag) {}

    /** Relay only (no bucket configured). */
    LargeObjectStore DISABLED = new LargeObjectStore() {
        public boolean enabled() { return false; }
        public long partSize() { return 0; }
        public long maxBytes() { return 0; }
        public String startMultipart(String key) { throw new IllegalStateException("large storage disabled"); }
        public URI presignPart(String key, String uploadId, int partNumber, Duration ttl) { throw new IllegalStateException("large storage disabled"); }
        public void completeMultipart(String key, String uploadId, List<Part> parts) { throw new IllegalStateException("large storage disabled"); }
        public void abortMultipart(String key, String uploadId) { }
        public long size(String key) { return -1; }
        public URI presignGet(String key, Duration ttl) { throw new IllegalStateException("large storage disabled"); }
        public InputStream open(String key) { throw new IllegalStateException("large storage disabled"); }
        public void delete(String key) { }
    };

    /** Pure: how many parts an upload of {@code size} bytes needs. */
    static int partCount(long size, long partSize) {
        if (size <= 0 || partSize <= 0) return 0;
        return (int) ((size + partSize - 1) / partSize);
    }

    /** Object key of a transfer (the bucket holds nothing else under this prefix). */
    static String keyOf(java.util.UUID transferId) { return "transfers/" + transferId; }
}
