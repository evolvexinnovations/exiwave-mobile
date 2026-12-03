package com.exiwave.transfer;

import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.*;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest;
import software.amazon.awssdk.services.s3.presigner.model.UploadPartPresignRequest;

import java.io.InputStream;
import java.net.URI;
import java.time.Duration;
import java.util.Comparator;
import java.util.List;

/** {@link LargeObjectStore} on Amazon S3 (credentials and region from the ECS task role / AWS_REGION). */
public class S3LargeObjectStore implements LargeObjectStore {
    private final S3Client s3;
    private final S3Presigner presigner;
    private final String bucket;
    private final long partSize;
    private final long maxBytes;

    public S3LargeObjectStore(S3Client s3, S3Presigner presigner, String bucket, long partSize, long maxBytes) {
        this.s3 = s3;
        this.presigner = presigner;
        this.bucket = bucket;
        this.partSize = partSize;
        this.maxBytes = maxBytes;
    }

    @Override public boolean enabled() { return true; }
    @Override public long partSize() { return partSize; }
    @Override public long maxBytes() { return maxBytes; }

    @Override public String startMultipart(String key) {
        return s3.createMultipartUpload(CreateMultipartUploadRequest.builder().bucket(bucket).key(key)
                .contentType("application/octet-stream").serverSideEncryption(ServerSideEncryption.AES256).build()).uploadId();
    }

    @Override public URI presignPart(String key, String uploadId, int partNumber, Duration ttl) {
        UploadPartRequest part = UploadPartRequest.builder().bucket(bucket).key(key).uploadId(uploadId).partNumber(partNumber).build();
        return URI.create(presigner.presignUploadPart(UploadPartPresignRequest.builder().signatureDuration(ttl).uploadPartRequest(part).build()).url().toString());
    }

    @Override public void completeMultipart(String key, String uploadId, List<Part> parts) {
        List<CompletedPart> done = parts.stream().sorted(Comparator.comparingInt(Part::partNumber))
                .map(p -> CompletedPart.builder().partNumber(p.partNumber()).eTag(p.etag()).build()).toList();
        s3.completeMultipartUpload(CompleteMultipartUploadRequest.builder().bucket(bucket).key(key).uploadId(uploadId)
                .multipartUpload(CompletedMultipartUpload.builder().parts(done).build()).build());
    }

    @Override public void abortMultipart(String key, String uploadId) {
        if (uploadId == null) return;
        try { s3.abortMultipartUpload(AbortMultipartUploadRequest.builder().bucket(bucket).key(key).uploadId(uploadId).build()); }
        catch (NoSuchUploadException ignored) { /* already completed or aborted */ }
    }

    @Override public long size(String key) {
        try { return s3.headObject(HeadObjectRequest.builder().bucket(bucket).key(key).build()).contentLength(); }
        catch (NoSuchKeyException e) { return -1; }
        catch (S3Exception e) { if (e.statusCode() == 404) return -1; throw e; }
    }

    @Override public URI presignGet(String key, Duration ttl) {
        GetObjectRequest get = GetObjectRequest.builder().bucket(bucket).key(key).build();
        return URI.create(presigner.presignGetObject(GetObjectPresignRequest.builder().signatureDuration(ttl).getObjectRequest(get).build()).url().toString());
    }

    @Override public InputStream open(String key) {
        ResponseInputStream<GetObjectResponse> in = s3.getObject(GetObjectRequest.builder().bucket(bucket).key(key).build());
        return in;
    }

    @Override public void delete(String key) {
        try { s3.deleteObject(DeleteObjectRequest.builder().bucket(bucket).key(key).build()); } catch (NoSuchKeyException ignored) { /* gone */ }
    }
}
