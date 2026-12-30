# ExiWave incoming-call tone, synthesized from scratch (no samples, no third-party audio): a soft
# marimba/bell-like rising motif, played twice per 4-second loop, then a short rest.
import numpy as np, wave, sys
SR = 44100
def note(freq, dur, amp=1.0):
    t = np.arange(int(SR * dur)) / SR
    # Mallet tone: fundamental + a few gently decaying partials (marimba-ish ratios), soft 6 ms attack.
    partials = [(1.0, 1.0, 3.2), (4.0, 0.22, 9.0), (9.8, 0.06, 16.0), (2.0, 0.12, 5.0)]
    s = sum(a * np.exp(-d * t) * np.sin(2 * np.pi * freq * r * t) for r, a, d in partials)
    attack = np.minimum(1.0, t / 0.006)
    return amp * s * attack
def place(buf, sig, at):
    i = int(at * SR); n = min(len(sig), len(buf) - i)
    buf[i:i + n] += sig[:n]
LOOP = 4.0
buf = np.zeros(int(SR * LOOP))
# E major arpeggio motif: E5 G#5 B5 E6 … (bright, friendly, clearly not a message "ding")
motif = [(659.25, 0.00), (830.61, 0.16), (987.77, 0.32), (1318.51, 0.48)]
for rep, start in enumerate([0.0, 1.15]):
    for f, off in motif:
        place(buf, note(f, 1.4, 0.9 if f < 1300 else 0.75), start + off)
# a gentle answering chord after the two phrases
for f in (659.25, 987.77, 1318.51):
    place(buf, note(f, 1.5, 0.45), 2.35)
# Soft room: two quiet early reflections.
room = buf.copy()
for delay, g in ((0.055, 0.18), (0.11, 0.09)):
    d = int(delay * SR); room[d:] += g * buf[:-d]
buf = room
# Fade the tail so the loop point is clean (last 0.6 s nearly silent anyway).
fade = int(0.35 * SR); buf[-fade:] *= np.linspace(1, 0, fade)
buf /= np.max(np.abs(buf)); buf *= 10 ** (-6 / 20)  # peak -6 dBFS: comfortable, no clipping
st = buf
pcm = (st * 32767).astype('<i2')
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('peak dBFS', 20*np.log10(np.max(np.abs(buf))), 'rms dBFS', 20*np.log10(np.sqrt(np.mean(buf**2))), 'secs', len(buf)/SR)
