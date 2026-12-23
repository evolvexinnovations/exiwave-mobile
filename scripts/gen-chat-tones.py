#!/usr/bin/env python3
"""In-chat conversation tones (like WhatsApp's): deterministic, generated, no third-party audio.
  assets/sounds/sent.wav      — short soft rising "pop/whoosh" when YOU send a message (~0.12 s)
  assets/sounds/received.wav  — gentle two-note bell "ding-dong" when a message arrives in the open chat (~0.35 s)
"""
import math, struct, wave, os
SR = 44100
def write(path, s):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b''.join(struct.pack('<h', max(-32767, min(32767, int(x * 32767)))) for x in s))
# sent: pitch sweep 520 -> 1250 Hz with fast attack and exponential decay, plus a soft octave
sent = []; n = int(SR * 0.12); ph = 0.0
for i in range(n):
    t = i / SR; f = 520 + (1250 - 520) * (t / 0.12) ** 0.6
    ph += 2 * math.pi * f / SR
    env = min(1.0, i / (SR * 0.004)) * math.exp(-t * 28)
    sent.append(0.42 * env * (math.sin(ph) + 0.25 * math.sin(2 * ph)))
write('assets/sounds/sent.wav', sent)
# received: two bell notes (B5 then E6) with inharmonic partials and long-ish decay
def bell(f, secs, amp):
    out = []; n = int(SR * secs)
    for i in range(n):
        t = i / SR
        env = min(1.0, i / (SR * 0.003)) * math.exp(-t * 9)
        out.append(amp * env * (math.sin(2*math.pi*f*t) + 0.35*math.sin(2*math.pi*f*2.01*t) + 0.12*math.sin(2*math.pi*f*3.02*t)) / 1.47)
    return out
a = bell(987.8, 0.33, 0.5); b = bell(1318.5, 0.36, 0.5)
off = int(SR * 0.11)
rec = [0.0] * (off + len(b))
for i, x in enumerate(a): rec[i] += x
for i, x in enumerate(b): rec[off + i] += x
write('assets/sounds/received.wav', rec)
print('ok', round(len(sent)/SR, 3), 's sent;', round(len(rec)/SR, 3), 's received')
