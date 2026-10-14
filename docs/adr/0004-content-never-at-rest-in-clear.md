# ADR-0004: The server stores content only as opaque, expiring ciphertext
Status: accepted. message_envelope.ciphertext, status_post.ciphertext and transfer_blob.data are bytes the
client encrypted; every row has expires_at and is deleted by RetentionJobs or on acknowledgement.
Server-generated system envelopes (receipts, group events) carry ids and states only.
What this does NOT claim: end-to-end encryption. The server provides key-bundle storage/fetch per device
and per-device ciphertexts; the client protocol (key agreement, ratchet) is not part of this repository and
must be reviewed before any E2E claim is made to users.
