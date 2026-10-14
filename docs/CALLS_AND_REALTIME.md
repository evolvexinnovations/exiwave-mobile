# Calls and realtime

## Connection architecture
* `/ws` STOMP over native WebSocket through the ALB (idle timeout 120 s > heartbeat 20 s).
* Authentication on CONNECT (JWT + revocation), per-account connection quota (5), SUBSCRIBE limited
  to `/user/queue/events`, SEND limited to `/app/**`; message size 128 KiB; send buffer 2 MiB and
  10 s send time limit drop slow consumers (backpressure instead of unbounded memory).
* Presence (`presence:device:<id>` → instance) expires in 60 s unless refreshed (client ping or
  server refresher every 20 s). Presence means "socket open", not "person present".
* Cross-instance: frames for a device on another task are published to that task's Redis channel.
* Reconnect storms: the connection quota, the per-IP OTP limits and ALB-level rate limiting (WAF,
  to be configured) bound them; clients must back off with jitter.
* Graceful shutdown drains for 25 s and removes the instance's presence entries.

## Call signalling
State machine: `RINGING → ACCEPTED → CONNECTED → ENDED`, ENDED from any state with reason
`COMPLETED | DECLINED | CANCELLED | BUSY | TIMEOUT | FAILED | MAX_DURATION`. Timeouts: ring 45 s,
accepted-but-not-connected 90 s, max duration 4 h (sweeper every 5 s on every task; idempotent).

Authorization: initiation runs the CALL policy; only the caller's device and the callee's accepting
device may send signals; other callee devices get `call.answered-elsewhere`; a third party gets 403
on every call endpoint and 404 on reads. Busy: a callee with a live call ends the new one with BUSY
immediately. One live call per user.

Media: WebRTC peer-to-peer; `GET /calls/ice-servers` returns STUN and short-lived TURN credentials
(coturn `static-auth-secret` scheme, 6 h). TURN relay bandwidth is a separate cost line and should
be metered on the TURN host. Screen sharing is signalled as `kind=screen-share` and tracked as a
flag. **No media touches the backend; no recording exists.** The call is not claimed to be
end-to-end encrypted: DTLS-SRTP protects the media path hop-to-hop (and end-to-end when no relay
decrypts, which TURN does not), but key verification between peers is a client concern.

Push coordination: `call.incoming` high-priority push on initiation (if policy allows), `call.cancelled`
silent push on accept/cancel/timeout so the OS call UI is dismissed, `call.missed` on cancel/timeout.

Failure handling: a task restart loses local socket maps only; call rows are in the DB and the next
signal from either side re-routes via presence. If Redis is down, cross-instance signalling degrades
to "peer offline" until it returns; calls in progress keep flowing peer-to-peer.
