# ADR-0003: No Kafka in the first release
Status: accepted. Redis pub/sub routes realtime frames to the task holding a socket; PostgreSQL outbox
tables (push_outbox, message_delivery, reminder) give durable, retried work with SKIP LOCKED claims.
Revisit when: sustained > ~2k frames/s per task, a second consumer type needs the same event stream, or
cross-region replication is required. Never put plaintext content or contact books on the bus.
