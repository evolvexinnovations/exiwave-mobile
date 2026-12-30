// Pure WebRTC stats → aggregate call-quality summary (no React Native) so it is unit-tested.
// Only numbers and whitelisted enumerations leave the phone — never audio, never content.

export type QualityReport = {
  transport: 'livekit' | 'p2p'
  codec: 'opus' | 'pcmu' | 'pcma' | 'g722' | 'other' | null
  candidateType: 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown' | null
  rttMs: number | null
  jitterMs: number | null
  packetLossPct: number | null
  bitrateKbps: number | null
  reconnects: number
  setupMs: number | null
}

type Stat = Record<string, unknown> & { type?: string; id?: string }

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const round = (v: number | null, d = 1) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d)

export function codecOf(mime: unknown): QualityReport['codec'] {
  if (typeof mime !== 'string') return null
  const m = mime.toLowerCase()
  if (m.endsWith('/opus')) return 'opus'
  if (m.endsWith('/pcmu')) return 'pcmu'
  if (m.endsWith('/pcma')) return 'pcma'
  if (m.endsWith('/g722')) return 'g722'
  return 'other'
}

/**
 * Summarise one snapshot of RTCStatsReport values (audio only). `prev` (an earlier snapshot of the
 * same report) lets us compute bitrate; without it bitrate is null.
 */
export function summarizeStats(stats: Stat[], prev?: { bytes: number; at: number } | null, now = Date.now()):
  Omit<QualityReport, 'transport' | 'reconnects' | 'setupMs'> & { bytes: number | null } {
  const byId = new Map<string, Stat>()
  for (const s of stats) if (typeof s.id === 'string') byId.set(s.id, s)
  const inbound = stats.filter((s) => s.type === 'inbound-rtp' && (s.kind === 'audio' || s.mediaType === 'audio'))
  let lost = 0, received = 0, jitter: number | null = null, bytes = 0, codec: QualityReport['codec'] = null
  for (const s of inbound) {
    lost += Math.max(0, num(s.packetsLost) ?? 0)
    received += Math.max(0, num(s.packetsReceived) ?? 0)
    const j = num(s.jitter); if (j !== null) jitter = Math.max(jitter ?? 0, j)
    bytes += Math.max(0, num(s.bytesReceived) ?? 0)
    if (!codec && typeof s.codecId === 'string') codec = codecOf(byId.get(s.codecId)?.mimeType)
  }
  const pair = stats.find((s) => s.type === 'candidate-pair' && (s.nominated === true || s.selected === true) && s.state === 'succeeded')
    ?? stats.find((s) => s.type === 'candidate-pair' && s.state === 'succeeded')
  let rtt = num(pair?.currentRoundTripTime)
  if (rtt === null) for (const s of stats) if (s.type === 'remote-inbound-rtp') { const r = num(s.roundTripTime); if (r !== null) rtt = r }
  const local = pair && typeof pair.localCandidateId === 'string' ? byId.get(pair.localCandidateId) : undefined
  const ct = local?.candidateType
  const candidateType: QualityReport['candidateType'] = ct === 'host' || ct === 'srflx' || ct === 'prflx' || ct === 'relay' ? ct : pair ? 'unknown' : null
  const total = lost + received
  let bitrateKbps: number | null = null
  if (prev && inbound.length && now > prev.at && bytes >= prev.bytes) bitrateKbps = ((bytes - prev.bytes) * 8) / (now - prev.at) // bytes/ms*8 = kbit/s
  return {
    codec,
    candidateType,
    rttMs: round(rtt === null ? null : rtt * 1000),
    jitterMs: round(jitter === null ? null : jitter * 1000),
    packetLossPct: total > 0 ? round((lost / total) * 100, 2) : null,
    bitrateKbps: round(bitrateKbps),
    bytes: inbound.length ? bytes : null
  }
}

/** Plain-language quality for the call screen ("good" / "weak" / "poor"); null when unknown. */
export function qualityLevel(q: { rttMs: number | null; packetLossPct: number | null; jitterMs: number | null }): 'good' | 'weak' | 'poor' | null {
  if (q.rttMs === null && q.packetLossPct === null && q.jitterMs === null) return null
  const loss = q.packetLossPct ?? 0, rtt = q.rttMs ?? 0, jit = q.jitterMs ?? 0
  if (loss >= 8 || rtt >= 600 || jit >= 80) return 'poor'
  if (loss >= 3 || rtt >= 300 || jit >= 40) return 'weak'
  return 'good'
}
