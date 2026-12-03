-- QA TC-151 (30 Nov): status videos above the relay limit are stored in S3 (presigned multipart upload);
-- the session records where its bytes live and the open multipart upload id. Existing rows stay in the DB.
ALTER TABLE transfer_session ADD COLUMN storage VARCHAR(8) NOT NULL DEFAULT 'DB';
ALTER TABLE transfer_session ADD COLUMN upload_id VARCHAR(1024);
