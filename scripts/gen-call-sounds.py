#!/usr/bin/env python3
"""Deterministic call tones (no binary files in git/patches needed — run this to (re)generate them).
  assets/sounds/incallmanager_ringback.wav  — what the CALLER hears while it rings (Indian ringback: 400+450 Hz, 0.4s on/0.2 off/0.4 on, 2s pause)
  assets/sounds/ringtone.wav                — what the RECEIVER's call notification plays (bright two-tone ring loop, ~8 s)
"""
import math, struct, wave, os
SR = 22050
def write(path, samples):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b''.join(struct.pack('<h', max(-32767, min(32767, int(s * 32767)))) for s in samples))
def tone(freqs, secs, amp=0.5, fade=0.01):
    n = int(SR * secs); out = []
    for i in range(n):
        t = i / SR
        env = min(1.0, i / (SR * fade), (n - i) / (SR * fade))
        out.append(amp * env * sum(math.sin(2 * math.pi * f * t) for f in freqs) / len(freqs))
    return out
def silence(secs): return [0.0] * int(SR * secs)
# ringback
rb = []
for _ in range(2):
    rb += tone([400, 450], 0.4) + silence(0.2) + tone([400, 450], 0.4) + silence(2.0)
write('assets/sounds/incallmanager_ringback.wav', rb)
# ringtone: 4 bursts of alternating 880/1046 Hz, then pause
rt = []
for _ in range(2):
    burst = []
    for k in range(6):
        burst += tone([880 if k % 2 == 0 else 1046.5], 0.12, amp=0.6, fade=0.008) + silence(0.04)
    rt += burst + silence(0.35) + burst + silence(1.6)
write('assets/sounds/ringtone.wav', rt)
print('ok', len(rb) / SR, 's ringback;', len(rt) / SR, 's ringtone')
