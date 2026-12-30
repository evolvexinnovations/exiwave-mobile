import { useCallback, useEffect, useRef, useState } from 'react'
import * as Speech from 'expo-speech'
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { claimSpeech, releaseSpeech, speechOwner } from '../exi/speechOwner'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import { useCallStore } from '../../core/calls/callStore'
import { callsApi } from '../../modules/calls'
import {
  needsTranslation, remoteVolumeFor, upsertSegment, patchSegment, SpeechQueue, localeOf, conversationLines, sttErrorAction,
  type CaptionMode, type AudioMode, type Segment
} from './captionPolicy'
import { canRecognise, canSpeak, planFor } from './callLanguages'

/**
 * Live captions and translation for a 1:1 call.
 *
 * Consent is per speaker: turning captions ON asks the OTHER phone; its owner sees exactly what will
 * happen and must allow it before their phone transcribes anything. The server records that consent
 * and refuses to translate anyone's words without it.
 *
 *  Speaker's phone:  their speech → on-device recognition → text segments over the call's encrypted
 *                    data channel (partials provisional, finals closed).
 *  Listener's phone: shows segments; for a different language sends FINAL text to the server for
 *                    translation (call-scoped, consent-checked); optionally speaks the translation with
 *                    the phone's own voice, the other person's original voice lowered locally and this
 *                    phone's microphone paused while it speaks, so the synthetic voice never goes back
 *                    into the call.
 * No audio is recorded or uploaded by this feature; captions live only on screen.
 */
export type RequestState = 'idle' | 'waiting' | 'granted' | 'declined'

export function useCallCaptions() {
  const appLang = useAppPrefs((s) => s.language)
  const lk = useCallStore((s) => s.lk)
  const call = useCallStore((s) => s.call)
  const phase = useCallStore((s) => s.phase)
  const peerConsent = useCallStore((s) => s.peerCaptionsConsent)
  const myConsent = useCallStore((s) => s.myCaptionsConsent)
  const setMyConsent = useCallStore((s) => s.setMyCaptionsConsent)

  // listener settings
  const [mode, setModeState] = useState<CaptionMode>('off')
  const [audio, setAudioState] = useState<AudioMode>('original')
  const [target, setTarget] = useState<string>(appLang)
  const [asked, setAsked] = useState<'idle' | 'waiting' | 'declined'>('idle')
  const [segments, setSegments] = useState<Segment[]>([])
  /** My own words (shown as "You" so the band reads as the whole conversation). */
  const [mine, setMine] = useState<Segment[]>([])
  /** The other phone stopped captioning (its speech recogniser failed). */
  const [peerProblem, setPeerProblem] = useState(false)
  const [ttsOk, setTtsOk] = useState<boolean | null>(null)
  // speaker settings
  const [speakLang, setSpeakLangState] = useState<string>(appLang)
  /** The language the OTHER person speaks (what their phone listens for), as they last told us. */
  const [peerLang, setPeerLangState] = useState<string | null>(null)
  /** Their phone can't caption the language they chose (TC-127: said so, never switched to English). */
  const [peerUnsupported, setPeerUnsupported] = useState<string | null>(null)
  /** Someone set my caption language from their phone (shown once). */
  const [langNotice, setLangNotice] = useState<string | null>(null)
  /** After 'language-not-supported' in continuous mode: retry once in the classic online mode. */
  const forceClassic = useRef(false)
  const currentPlan = useRef<{ continuous: boolean } | null>(null)
  /** A language switch is in progress: the old session's 'end' must not restart it with the old language. */
  const switching = useRef(false)
  /** This language can't be recognised here: don't restart until the language changes. */
  const gaveUp = useRef(false)
  const [consentPrompt, setConsentPrompt] = useState(false)
  const [sttProblem, setSttProblem] = useState<'unsupported' | 'failed' | null>(null)
  const declinedOnce = useRef(false)
  const sharing = myConsent && phase === 'active'
  const callId = call?.id ?? null
  const active = mode !== 'off' || audio !== 'original'
  const request: RequestState = peerConsent ? 'granted' : asked

  const send = useCallback((p: Record<string, unknown>) => { void lk?.sendData(p) }, [lk])

  /**
   * Share (or stop sharing) MY speech as captions. The server records it; the other phone is also told
   * over the call's data channel, so it re-checks with the server at once instead of waiting for a
   * realtime event that may never arrive (that left captions stuck on "Waiting…").
   */
  const shareMine = useCallback(async (on: boolean) => {
    const done = await setMyConsent(on)
    send({ type: 'caption-consent', on })
    if (!on) setMine([])
    return done
  }, [setMyConsent, send])
  const lastRefresh = useRef(0)
  const refreshPeerConsent = useCallback(() => {
    const id = useCallStore.getState().call?.id
    if (!id || Date.now() - lastRefresh.current < 3000) return
    lastRefresh.current = Date.now()
    callsApi.get(id).then((v) => { if (useCallStore.getState().call?.id === id) useCallStore.setState({ peerCaptionsConsent: !!v.peerCaptionsConsent }) }).catch(() => {})
  }, [])
  /** I turned captions on myself (not because the other person asked): undone when I turn them off. */
  const autoShared = useRef(false)
  const peerAsked = useRef(false)

  // ---------------------------------------------------------------- listener: translation + spoken translation
  const queue = useRef(new SpeechQueue())
  const speaking = useRef(false)
  const settings = useRef({ mode, audio, target, ttsOk, callId })
  useEffect(() => { settings.current = { mode, audio, target, ttsOk, callId } })

  useEffect(() => { let live = true; void canSpeak(target).then((ok) => { if (live) setTtsOk(ok) }); return () => { live = false } }, [target])

  const speakNextRef = useRef<() => void>(() => {})
  useEffect(() => {
    speakNextRef.current = () => {
      if (speaking.current) return
      const item = queue.current.next(Date.now())
      if (!item) return
      speaking.current = true
      // Mic paused while the synthetic voice plays: it must never reach the other person.
      useCallStore.getState().lk?.setMuted(true)
      const done = () => {
        speaking.current = false
        const now = useCallStore.getState(); now.lk?.setMuted(now.muted)
        speakNextRef.current()
      }
      Speech.speak(item.text, { language: localeOf(settings.current.target), rate: 1.0, onDone: done, onStopped: done, onError: done })
    }
  })

  const onFinal = useCallback((seg: { seq: number; text: string; lang: string }) => {
    const { mode: m, audio: a, target: t, callId: id } = settings.current
    if (!id || !needsTranslation(m, a, seg.lang, t) || seg.text.trim().length < 2) return
    setSegments((list) => patchSegment(list, seg.seq, { trState: 'pending' }))
    const slow = setTimeout(() => setSegments((list) => patchSegment(list, seg.seq, { trState: 'delayed' })), 2500)
    callsApi.translateCaption(id, seg.text, t, seg.lang)
      .then((r) => {
        clearTimeout(slow)
        if (!r.translated) { setSegments((list) => patchSegment(list, seg.seq, { trState: 'unavailable' })); return }
        setSegments((list) => patchSegment(list, seg.seq, { translated: r.text, trState: 'done' }))
        const cur = settings.current
        if (cur.audio !== 'original' && cur.ttsOk) { queue.current.push(seg.seq, r.text, Date.now()); speakNextRef.current() }
      })
      .catch(() => { clearTimeout(slow); setSegments((list) => patchSegment(list, seg.seq, { trState: 'unavailable' })) })
  }, [])

  // ---------------------------------------------------------------- data channel (both directions)
  useEffect(() => {
    if (!lk) return
    lk.setDataListener((_from, p) => {
      if (p.type === 'caption-request') {
        if (p.on === true) {
          peerAsked.current = true
          if (useCallStore.getState().myCaptionsConsent) { autoShared.current = false; return }
          if (declinedOnce.current) { send({ type: 'caption-declined' }); return }
          setConsentPrompt(true)
        } else { peerAsked.current = false; setConsentPrompt(false); if (!autoShared.current) void shareMine(false) }
      } else if (p.type === 'caption-declined') {
        setAsked('declined')
      } else if (p.type === 'caption-consent') {
        refreshPeerConsent()
      } else if (p.type === 'caption-problem') {
        setPeerProblem(true)
        if (p.reason === 'unsupported' && typeof p.lang === 'string') setPeerUnsupported(p.lang)
      } else if (p.type === 'caption-lang' && typeof p.lang === 'string') {
        // The other person picked the language I speak (their captions of me were wrong): listen for it.
        setSpeakLangState(p.lang); setLangNotice(p.lang)
      } else if (p.type === 'caption-lang-is' && typeof p.lang === 'string') {
        setPeerLangState(p.lang); setPeerUnsupported(null)
      } else if (p.type === 'caption' && typeof p.text === 'string' && typeof p.seq === 'number') {
        setPeerProblem(false)
        const seg = { seq: p.seq, text: p.text.slice(0, 600), lang: String(p.lang ?? 'en'), final: !!p.final, at: Date.now() }
        setSegments((list) => upsertSegment(list, seg))
        // Shown (and translated) only once the server confirms the speaker agreed; check now if not yet.
        if (!useCallStore.getState().peerCaptionsConsent) { refreshPeerConsent(); return }
        if (seg.final) onFinal(seg)
      }
    })
    return () => lk.setDataListener(undefined)
  }, [lk, send, shareMine, onFinal, refreshPeerConsent])

  // ---------------------------------------------------------------- listener: ask / stop asking
  const setMode = useCallback((m: CaptionMode) => {
    setModeState(m)
    const wantsAny = m !== 'off' || audio !== 'original'
    if (wantsAny && !useCallStore.getState().peerCaptionsConsent) { setAsked('waiting'); send({ type: 'caption-request', on: true }) }
    // Captions are for the whole conversation: turning them on also captions MY words (the band shows
    // "Your speech is captioned" with Stop). Turning them off undoes that unless the other person asked.
    if (wantsAny && !useCallStore.getState().myCaptionsConsent) { autoShared.current = true; void shareMine(true) }
    if (!wantsAny) {
      setAsked('idle'); send({ type: 'caption-request', on: false }); setSegments([])
      if (autoShared.current && !peerAsked.current) { autoShared.current = false; void shareMine(false) }
    }
  }, [audio, send, shareMine])
  const setAudio = useCallback((a: AudioMode) => {
    setAudioState(a)
    if (a !== 'original' && !useCallStore.getState().peerCaptionsConsent) { setAsked('waiting'); send({ type: 'caption-request', on: true }) }
    if (a === 'original') {
      queue.current.clear(); void Speech.stop() // translated audio off → stops immediately
      if (mode === 'off') { setAsked('idle'); send({ type: 'caption-request', on: false }) }
    }
  }, [mode, send])

  // original voice level on THIS phone only
  useEffect(() => {
    lk?.setRemoteVolume(remoteVolumeFor(ttsOk ? audio : 'original', peerConsent && audio !== 'original'))
  }, [lk, audio, peerConsent, ttsOk])

  // ---------------------------------------------------------------- speaker: my speech → captions
  const seq = useRef(0)
  const lastPartialAt = useRef(0)
  const errors = useRef<number[]>([])
  const startRec = useCallback(async (): Promise<'unsupported' | 'failed' | null> => {
    try {
      if ((await canRecognise(speakLang)) === false) {
        send({ type: 'caption-problem', reason: 'unsupported', lang: speakLang })
        return 'unsupported'
      }
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
      if (!perm.granted) return 'failed'
      // TC-127: continuous + punctuation only where the language is installed on the phone; otherwise the
      // online recogniser in its classic mode (restarted after every sentence by the 'end' handler).
      const plan = await planFor(speakLang, forceClassic.current)
      currentPlan.current = { continuous: plan.continuous }
      claimSpeech('captions')
      ExpoSpeechRecognitionModule.start({ lang: plan.locale, interimResults: true, continuous: plan.continuous, addsPunctuation: plan.punctuation })
      return null
    } catch { return 'failed' }
  }, [speakLang, send])

  useSpeechRecognitionEvent('result', (e) => {
    if (speechOwner() !== 'captions') return
    if (!useCallStore.getState().myCaptionsConsent) return
    const text = e.results?.[0]?.transcript ?? ''
    if (!text) return
    const now = Date.now()
    if (!e.isFinal && now - lastPartialAt.current < 300) return // partials throttled
    lastPartialAt.current = now
    const seg = { seq: seq.current, text: text.slice(0, 600), lang: speakLang, final: !!e.isFinal, at: now }
    send({ type: 'caption', seq: seg.seq, text: seg.text, lang: seg.lang, final: seg.final })
    setMine((list) => upsertSegment(list, seg))
    if (e.isFinal) seq.current++
  })
  useSpeechRecognitionEvent('end', () => {
    if (speechOwner() !== 'captions') return
    if (switching.current || gaveUp.current) return // a switch starts the new session itself; a dead language isn't retried
    const st = useCallStore.getState()
    if (st.myCaptionsConsent && st.phase === 'active') void startRec().then(setSttProblem)
  })
  useSpeechRecognitionEvent('error', (e) => {
    if (speechOwner() !== 'captions') return
    const action = sttErrorAction(e.error, !!currentPlan.current?.continuous)
    if (action === 'ignore') return // 'end' restarts
    if (action === 'classic') { forceClassic.current = true; return } // 'end' restarts in the classic mode
    if (action === 'unsupported') {
      // Really not available on this phone: stop and say so (no English instead, no endless restarts).
      gaveUp.current = true
      setSttProblem('unsupported'); send({ type: 'caption-problem', reason: 'unsupported', lang: speakLang })
      try { ExpoSpeechRecognitionModule.abort() } catch { /* ignore */ }
      releaseSpeech('captions')
      return
    }
    const now = Date.now()
    errors.current = [...errors.current.filter((t) => now - t < 60_000), now]
    // Bounded: stop instead of looping, and tell the other phone why its captions stopped.
    if (errors.current.length >= 5) { setSttProblem('failed'); send({ type: 'caption-problem' }); void shareMine(false) }
  })
  useEffect(() => {
    if (!sharing) { try { ExpoSpeechRecognitionModule.stop() } catch { /* ignore */ } return undefined }
    let live = true
    // Starting, or switching language (TC-127 D): the previous session was aborted by the cleanup below;
    // give the speech service a moment to let go before the new language starts (an immediate start was
    // refused as "busy" and captions stayed silent). The call's own audio is never touched.
    switching.current = true
    gaveUp.current = false
    errors.current = []
    const h = setTimeout(() => {
      switching.current = false
      void startRec().then((p) => { if (!live) return; if (p === 'unsupported') gaveUp.current = true; setSttProblem(p) })
    }, 350)
    // Tell the other phone which language I speak, so their "They speak" choice shows it.
    send({ type: 'caption-lang-is', lang: speakLang })
    return () => {
      live = false; clearTimeout(h)
      try { ExpoSpeechRecognitionModule.abort() } catch { /* ignore */ }
    }
  }, [sharing, startRec, send, speakLang])

  // Allowing also turns captions on here, so both people see the whole conversation.
  const allow = useCallback(async () => {
    setConsentPrompt(false); autoShared.current = false
    await shareMine(true)
    if (mode === 'off') setMode('original')
  }, [shareMine, mode, setMode])
  const decline = useCallback(() => { setConsentPrompt(false); declinedOnce.current = true; send({ type: 'caption-declined' }) }, [send])
  const stopSharing = useCallback(() => { send({ type: 'caption-declined' }); autoShared.current = false; void shareMine(false) }, [send, shareMine])
  /** I change the language I speak: a fresh plan for it. */
  const setSpeakLang = useCallback((lang: string) => { forceClassic.current = false; setLangNotice(null); setSpeakLangState(lang) }, [])
  /** I tell the other phone which language THEY speak (their captions of them come from their phone). */
  const setPeerLang = useCallback((lang: string) => { setPeerLangState(lang); setPeerUnsupported(null); send({ type: 'caption-lang', lang }) }, [send])

  // ---------------------------------------------------------------- end of call: nothing left running
  useEffect(() => {
    const q = queue.current
    return () => {
      releaseSpeech('captions')
      try { ExpoSpeechRecognitionModule.stop() } catch { /* ignore */ }
      void Speech.stop()
      q.clear()
    }
  }, [])

  return {
    available: !!lk, // captions use the call's data channel (LiveKit transport)
    mode, setMode, audio, setAudio, target, setTarget, ttsOk, request, segments: peerConsent ? segments : [],
    /** The conversation: their lines (once allowed) and mine, in order. */
    lines: conversationLines(peerConsent ? segments : [], sharing ? mine : []),
    peerProblem,
    active, speakLang, setSpeakLang, consentPrompt, allow, decline, sharing, stopSharing, sttProblem,
    peerLang, setPeerLang, peerUnsupported, langNotice
  }
}
