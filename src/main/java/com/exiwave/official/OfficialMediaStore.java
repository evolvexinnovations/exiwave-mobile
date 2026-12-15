package com.exiwave.official;

import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.PutObjectPresignRequest;

import java.net.URI;
import java.time.Duration;
import java.util.UUID;

/**
 * 10 Dec: image/video for the super-admin announcement's Status and Chat legs (not the Channel post,
 * which stays text-only). This account's broadcast content is deliberately plaintext - same precedent as
 * its already-unencrypted announcement text (see AppAdminService.postAnnouncement) - so unlike
 * LargeObjectStore (client-encrypted status/chat media, private bucket, presigned-GET-only), this writes
 * to the existing public app bucket (app.tf) under official/*, which CloudFront serves back out at a
 * permanent public URL - no per-view presigned GET needed, so chat history never breaks after a TTL.
 * Disabled (no bucket configured) the same way LargeObjectStore is.
 */
public class OfficialMediaStore {
    private final S3Client s3;
    private final S3Presigner presigner;
    private final String bucket;
    private final String publicUrlBase; // e.g. "https://web.exiwave.org", no trailing slash

    public OfficialMediaStore(S3Client s3, S3Presigner presigner, String bucket, String publicUrlBase) {
        this.s3 = s3;
        this.presigner = presigner;
        this.bucket = bucket;
        this.publicUrlBase = publicUrlBase;
    }

    public boolean enabled() { return bucket != null && !bucket.isBlank() && publicUrlBase != null && !publicUrlBase.isBlank(); }

    /** A fresh object key under official/announcements/ for the given content type's usual extension. */
    public String newKey(String extension) {
        return "official/announcements/" + UUID.randomUUID() + "." + extension;
    }

    /** 15 Dec: a fresh key for the song library (official/music/tracks|covers/…), same public bucket. */
    public String newMusicKey(String folder, String extension) {
        return "official/music/" + folder + "/" + UUID.randomUUID() + "." + extension;
    }

    /** A short-lived presigned PUT the admin console's browser uploads the file bytes to directly. */
    public URI presignPut(String key, String contentType, Duration ttl) {
        if (!enabled()) throw new IllegalStateException("official media store disabled");
        PutObjectRequest put = PutObjectRequest.builder().bucket(bucket).key(key).contentType(contentType).build();
        return URI.create(presigner.presignPutObject(PutObjectPresignRequest.builder().signatureDuration(ttl).putObjectRequest(put).build()).url().toString());
    }

    /** The permanent, public (CloudFront) URL for an uploaded object - what gets embedded in the status/chat payload. */
    public String publicUrl(String key) { return publicUrlBase + "/" + key; }

    public long size(String key) {
        try { return s3.headObject(b -> b.bucket(bucket).key(key)).contentLength(); }
        catch (software.amazon.awssdk.services.s3.model.NoSuchKeyException e) { return -1; }
        catch (software.amazon.awssdk.services.s3.model.S3Exception e) { if (e.statusCode() == 404) return -1; throw e; }
    }
}
