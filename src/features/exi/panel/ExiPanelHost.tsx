import { useEffect, useRef, useState } from 'react'
import { useExiAvailable } from '../useExiAvailable'
import { syncHeyExi } from '../wake'
import { voiceProblem } from '../voiceErrors'
import { voiceProblemNow } from '../../../core/i18n/extra/exi1130'
import { View, Pressable, ScrollView, Animated, Easing, Linking, StyleSheet, Platform, Keyboard, AppState } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { router } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { ExiWake } from '../../../../modules/exi-wake'
import { Txt, Avatar } from '../../../ui/components'
import { PeerAvatar } from '../../../ui/PhotoAvatar'
import { useTheme, BRAND, FEATURE } from '../../../ui/theme'
import { useAppPrefs } from '../../../core/prefs/appPrefs'
import { useCallStore } from '../../../core/calls/callStore'
import { tNow } from '../../../core/i18n'
import { useRExiT } from '../../../core/i18n/extra/r1116Exi'
import { assistantApi } from '../../../modules/assistant'
import { useExiUsage, useRefreshExiAllowance } from '../useExiAllowance'
import { hasNewImage, EXI_IMAGE_ACTION } from '../exiImageModel'
import { keepExiImage } from '../exiImageFile'
import { deliverToExiChat } from '../exiInbox'
import type { AssistantResult, ReminderView } from '../../../modules/types'
import { ApiError } from '../../../shared/errors'
import { claimSpeech, releaseSpeech, speechOwner } from '../speechOwner'
import { speak, stopSpeaking, SPEECH_LANG } from '../voice'
import { stripWakePhrase, EXI_BIAS } from '../transcript'
import { ListenSession, type ListenAction } from '../listenSession'
import { syncLocalAlarm } from '../alarms'
import { remindersIn } from '../../reminders/ringReadiness'
import { currentRingIssue, fixRingIssue } from '../../reminders/ringPermissions'
import { RING_ISSUE_TEXT } from '../../reminders/RingStatusNote'
import { useR23MT } from '../../../core/i18n/extra/r1123Misc'
import { queueFromHandoff, queueParam } from '../media/mediaModel'
import { Orb, type OrbMood } from '../ui/Orb'
import { tint } from '../ui/tint'
import { parseCallCommand, matchCallContacts, planCall, callTarget, telUrl, type CallCommand, type CallMatch, type CallPlan } from '../voiceCall'
import { loadCallCandidates, contactsPermission, forgetCallContactsCache } from '../callContacts'
import { placePhoneCall } from '../phoneCall'
import { levelToBars, panelState, panelControls, callConfirmation, CALL_COUNTDOWN_S, type PanelPhase, type PanelRequest, type PanelState, type PanelControls } from '../panelModel'
import { parseAppCommand, NAV_PATHS, type AppCommand } from '../panelCommands'
import { useX37T, x37Now, type X37Key } from '../../../core/i18n/extra/exi1201'
import { useChatExtras } from '../../chat/chatExtras'
import { directKey } from '../../chat/messageStore'
import { useExiPanel, closeExiPanel, minimiseExiPanel, expandExiPanel } from './panelStore'

/**
 * The floating "Hey Exi" assistant (tester rows 88/89/101, 16 Nov) — like Google Assistant / Gemini:
 * a panel at the bottom OVER the current screen with a waveform that follows your voice, the words as
 * they are recognised, then Exi's answer with action chips (matching contacts with Call / Message, Yes,
 * options…), and Stop / Mic / Minimise / Close. Opened by the wake word (wakeIntent.ts) or by the Exi tab.
 *
 * Mount ONCE at the app root, inside the QueryClient / SafeArea providers and after the navigator so it
 * draws on top:   <ExiPanelHost />
 */
/** 30 Dec (owner): the "Hey Exi" panel only for people who have Exi; for others "Hey Exi" listening stops too. */
export function ExiPanelHost() {
  const { shown, denied } = useExiAvailable()
  useEffect(() => { if (denied) syncHeyExi() }, [denied])
  return shown ? <ExiPanelHostInner /> : null
}

function ExiPanelHostInner() {
  useEffect(() => {
    useExiPanel.setState((s) => ({ hostMounted: s.hostMounted + 1 }))
    return () => useExiPanel.setState((s) => ({ hostMounted: Math.max(0, s.hostMounted - 1), open: false, request: null }))
  }, [])
  const open = useExiPanel((s) => s.open)
  return open ? <ExiPanel /> : null
}

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
const ASK_TIMEOUT_MS = 90_000 // long answers and pictures
const BARS = 5
const nowMs = () => Date.now()
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
type IconName = keyof typeof Ionicons.glyphMap
interface Chip { key: string; label: string; icon?: IconName; primary?: boolean; onPress: () => void }
type Turn = { role: 'user' | 'assistant'; content: string }

function ExiPanel() {
  const t = useTheme()
  const exiUsage = useExiUsage()
  const refreshAllowance = useRefreshExiAllowance()
  const r = useRExiT()
  const r23 = useR23MT()
  const x = useX37T()
  const insets = useSafeAreaInsets()
  const qc = useQueryClient()
  const language = useAppPrefs((s) => s.language)
  const minimised = useExiPanel((s) => s.minimised)
  const request = useExiPanel((s) => s.request)

  const [phase, setPhase] = useState<PanelPhase>('idle')
  const phaseRef = useRef<PanelPhase>('idle')
  const setPh = (p: PanelPhase) => { phaseRef.current = p; setPhase(p) }
  const [heard, setHeard] = useState('')
  const [answer, setAnswer] = useState('')
  const [people, setPeople] = useState<{ list: CallMatch[]; cmd: CallCommand; mode: 'call' | 'chat'; body?: string } | null>(null)
  const [chips, setChips] = useState<Chip[]>([])
  const [level, setLevel] = useState(-2)
  /** A clearly-matched call counting down (Cancel / Call now). */
  const [countdown, setCountdown] = useState<{ plan: Extract<CallPlan, { kind: 'call' }>; left: number } | null>(null)

  const session = useRef<ListenSession | null>(null)
  const turnStart = useRef(0)
  const tickTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const countTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const restarts = useRef(0)
  const wakeRelisten = useRef(false)
  /** Bumped by Stop / Close / Cancel / a new request: async work started before it is dropped. */
  const seq = useRef(0)
  const history = useRef<Turn[]>([])
  const reqRef = useRef<PanelRequest | null>(null)
  /** Words heard before Pause: Resume continues after them. */
  const carry = useRef('')
  /** The live words (for Pause, which keeps them). */
  const heardRef = useRef('')
  /** One action at a time: a second tap / a repeated command never starts a second call. */
  const acting = useRef(false)

  const showHeard = (v: string) => { heardRef.current = v; setHeard(v) }
  const joinCarry = (v: string) => [carry.current, v].map((w) => w.trim()).filter(Boolean).join(' ')

  // ---------------------------------------------------------------- microphone
  const resumeWake = () => { if (useCallStore.getState().phase === 'idle') { try { ExiWake.resume() } catch { /* ignore */ } } }
  function clearTimers() {
    if (tickTimer.current) { clearInterval(tickTimer.current); tickTimer.current = null }
    if (pollTimer.current) { clearInterval(pollTimer.current); pollTimer.current = null }
  }
  function clearCountdown() {
    if (countTimer.current) { clearInterval(countTimer.current); countTimer.current = null }
    setCountdown(null)
  }
  function endListen(abortEngine: boolean) {
    session.current = null
    clearTimers()
    if (abortEngine) { try { ExpoSpeechRecognitionModule.abort() } catch { /* ignore */ } }
    releaseSpeech('exiPanel')
    setLevel(-2)
    resumeWake()
  }
  function showError(msg: string, retryText?: string) {
    setPh('error'); setAnswer(msg)
    setChips(retryText ? [{ key: 'retry', label: tNow('common.retry'), icon: 'refresh', primary: true, onPress: () => { void process(retryText) } }] : [])
  }

  /** Start a listening turn. `resume`: continue after Pause, keeping what was already heard. */
  async function startListening(restart = 0, resume = false) {
    if (useCallStore.getState().phase !== 'idle') { setPh('error'); setAnswer(x('x37.inCall')); setChips([]); return }
    const my = ++seq.current
    clearCountdown()
    acting.current = false
    if (!resume && restart === 0) carry.current = ''
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
      if (my !== seq.current) return
      if (!perm.granted) { askMicPermission(perm.canAskAgain !== false); return }
      stopSpeaking()
      if (session.current) { session.current = null; clearTimers(); try { ExpoSpeechRecognitionModule.abort() } catch { /* ignore */ } }
      const wakeHeld = (() => { try { return ExiWake.isRunning() } catch { return false } })()
      try { ExiWake.pause() } catch { /* ignore */ }
      showHeard(carry.current); setAnswer(''); setPeople(null); setChips([]); setPh('listening')
      // One microphone: give the "Hey Exi" service a moment to let go of it.
      if (wakeHeld) await sleep(300)
      if (my !== seq.current || useCallStore.getState().phase !== 'idle') { resumeWake(); return }
      restarts.current = restart
      // TC-254: a silent restart keeps the turn's start, so the 8 s wait for the first word isn't cut short.
      if (restart === 0) turnStart.current = nowMs()
      const s = new ListenSession(nowMs(), restart, undefined, turnStart.current)
      session.current = s
      claimSpeech('exiPanel')
      const continuous = Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) >= 33)
      ExpoSpeechRecognitionModule.start({
        lang: SPEECH_LANG[language] ?? 'en-IN',
        interimResults: true,
        continuous,
        maxAlternatives: 3,
        contextualStrings: contactBias(qc),
        // The waveform follows the real microphone level (Android / iOS recogniser volume events).
        volumeChangeEventOptions: { enabled: true, intervalMillis: 90 },
        androidIntentOptions: continuous ? undefined : {
          EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 2000,
          EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 2000,
          EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS: 1500
        }
      })
      clearTimers()
      tickTimer.current = setInterval(() => {
        const cur = session.current
        if (!cur) { clearTimers(); return }
        act(cur.tick(nowMs()), false)
      }, 200)
    } catch {
      endListen(false)
      showError(voiceProblemNow('init'))
    }
  }

  /** Microphone permission missing: say so, with Allow (or Open settings when Android won't ask again). */
  function askMicPermission(canAsk: boolean) {
    setPh('permission'); setPeople(null)
    setAnswer(canAsk ? x('x37.permBody') : x('x37.permSettings'))
    setChips(canAsk ? [] : [{ key: 'settings', label: x('x37.openSettings'), icon: 'settings-outline', primary: true, onPress: () => { void Linking.openSettings() } }])
  }
  async function onAllowMic() {
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
      if (perm.granted) { void startListening(); return }
      if (perm.canAskAgain === false) { void Linking.openSettings() }
      askMicPermission(perm.canAskAgain !== false)
    } catch { showError(voiceProblemNow('init')) }
  }

  function stopListening() {
    session.current?.requestStop(nowMs())
    try { ExpoSpeechRecognitionModule.stop() } catch { /* ignore */ }
  }

  /** Pause: let go of the microphone, keep what was heard; Resume continues. */
  function pauseListening(reason?: string) {
    if (phaseRef.current !== 'listening') return
    seq.current++
    carry.current = heardRef.current.trim()
    if (session.current) endListen(true)
    else { clearTimers(); setLevel(-2); try { ExiWake.ackWakeSpeech() } catch { /* ignore */ } resumeWake() }
    showHeard(carry.current)
    setAnswer(reason ?? ''); setChips([]); setPh('paused')
  }

  function act(a: ListenAction, engineEnded: boolean) {
    switch (a.kind) {
      case 'none': return
      case 'stop': try { ExpoSpeechRecognitionModule.stop() } catch { /* ignore */ } return
      case 'deliver': endListen(!engineEnded); handleHeard(joinCarry(a.text)); return
      case 'didntCatch': endListen(!engineEnded); if (carry.current) handleHeard(carry.current); else didntCatch(); return
      case 'restart': { endListen(!engineEnded); const n = restarts.current + 1; setTimeout(() => { void startListening(n, true) }, 350); return }
      case 'fail': {
        endListen(!engineEnded)
        const k = voiceProblem(a.error)
        if (k === 'permission') { askMicPermission(true); return }
        showError(k === 'network' ? r('rexi.panel.offline') : voiceProblemNow(k))
        return
      }
    }
  }

  useSpeechRecognitionEvent('start', () => { if (speechOwner() === 'exiPanel') session.current?.started() })
  useSpeechRecognitionEvent('speechstart', () => { if (speechOwner() === 'exiPanel') session.current?.speechStart(nowMs()) })
  useSpeechRecognitionEvent('volumechange', (e) => { if (speechOwner() === 'exiPanel' && session.current) setLevel(e.value) })
  useSpeechRecognitionEvent('result', (e) => {
    const s = session.current
    if (speechOwner() !== 'exiPanel' || !s) return
    const best = e.results?.[0]
    const a = s.result(best?.transcript ?? '', !!e.isFinal, best?.confidence, nowMs())
    const all = s.heard()
    showHeard(joinCarry(stripWakePhrase(all) || all))
    act(a, false)
  })
  useSpeechRecognitionEvent('end', () => { const s = session.current; if (speechOwner() === 'exiPanel' && s) act(s.end(nowMs()), true) })
  useSpeechRecognitionEvent('error', (e) => { const s = session.current; if (speechOwner() === 'exiPanel' && s) act(s.error(e.error, nowMs()), true) })

  // A call starting (incoming or outgoing) takes the microphone: let go at once.
  useEffect(() => useCallStore.subscribe((st, prev) => {
    if (prev.phase === 'idle' && st.phase !== 'idle') {
      if (session.current) { endListen(true); if (phaseRef.current === 'listening') setPh('idle') }
      // An incoming call while a voice call was counting down: never dial over it.
      if (countTimer.current) { seq.current++; clearCountdown(); setPh('idle') }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])

  // ExiWave leaving the screen (home button, another app) while listening: Android stops the recogniser —
  // pause cleanly instead of failing, and keep what was heard.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background' && phaseRef.current === 'listening') pauseListening(x37Now('x37.interrupted'))
    })
    return () => sub.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** The wake service already heard what you said after "Hey Exi": show it live, then act on it. */
  function followWakeSpeech() {
    const my = ++seq.current
    const started = nowMs()
    carry.current = ''
    showHeard(''); setAnswer(''); setPeople(null); setChips([]); setPh('listening')
    let lastPartial = ''
    pollTimer.current = setInterval(() => {
      if (my !== seq.current) { clearTimers(); return }
      const w = ExiWake.wakeSpeech()
      if (w.state === 'listening' && nowMs() - started < 13_000) {
        if (w.partial) showHeard(stripWakePhrase(w.partial) || w.partial)
        // No volume from the service: let new words move the waveform.
        setLevel(w.partial !== lastPartial ? 7 : 1.5); lastPartial = w.partial
        return
      }
      clearTimers(); setLevel(-2)
      try { ExiWake.ackWakeSpeech() } catch { /* ignore */ }
      resumeWake()
      const said = (w.text || w.partial || '').trim()
      if (w.state === 'done' && stripWakePhrase(said)) { handleHeard(said); return }
      void startListening()
    }, 120)
  }

  // ---------------------------------------------------------------- understanding
  function didntCatch() {
    const msg = r('rexi.panel.didntCatch')
    setPh('error'); setAnswer(msg); setPeople(null)
    setChips([])
    void say(msg, seq.current, 'error')
  }

  function handleHeard(raw: string) {
    const q = stripWakePhrase(raw.trim())
    // Only "Hey Exi" was heard: keep listening for the request (once).
    if (raw.trim() && !q && !wakeRelisten.current) { wakeRelisten.current = true; setTimeout(() => { void startListening() }, 250); return }
    wakeRelisten.current = false
    carry.current = ''
    if (!q) { didntCatch(); return }
    void process(q)
  }

  /** Recognize → Interpret → Resolve → Confirm → Execute → Result. */
  async function process(q: string) {
    const my = ++seq.current
    clearCountdown()
    acting.current = false
    showHeard(q); setAnswer(''); setPeople(null); setChips([])
    // "You said …" stays on screen while Exi works on it.
    setPh('recognized')
    await sleep(350)
    if (my !== seq.current) return
    const cmd = parseCallCommand(q)
    if (cmd) { await handleCall(cmd, q, my); return }
    const app = parseAppCommand(q)
    if (app) { await handleApp(app, q, my); return }
    await askServer(q, my)
  }

  async function say(msg: string, my: number, after: PanelPhase = 'answer') {
    if (!msg.trim()) return
    setPh('speaking')
    await speak(msg, language, { maxChars: 500 })
    if (my === seq.current && phaseRef.current === 'speaking') setPh(after)
  }

  // ---- "call Neetha"
  async function handleCall(cmd: CallCommand, q: string, my: number) {
    setPh('thinking')
    const { list, denied } = await loadCallCandidates(qc)
    if (my !== seq.current) return
    const plan = planCall(cmd, matchCallContacts(cmd.name, list))
    switch (plan.kind) {
      case 'notFound':
        if (denied) { contactsNeeded(q, my); return }
        // Maybe Exi knows who that is ("call Mom" → a remembered name): ask the server.
        await askServer(q, my, r('rexi.call.notFound', { name: cmd.name }))
        return
      case 'choose': {
        // Several people match: never call a guess — you pick.
        const msg = r('rexi.call.which', { name: cmd.name })
        setPeople({ list: plan.options, cmd, mode: 'call' }); setPh('answer'); setAnswer(msg); setChips([])
        void say(msg, my)
        return
      }
      case 'noNumber': {
        const msg = r('rexi.call.noNumber', { name: plan.target.name })
        setPeople({ list: [plan.target], cmd, mode: 'call' }); setPh('answer'); setAnswer(msg); setChips([])
        void say(msg, my)
        return
      }
      case 'call':
        setPeople({ list: [plan.target], cmd, mode: 'call' })
        if (callConfirmation(plan.target.score) === 'ask') {
          // Only a sound-alike matched ("Neeta" → "Neetha"): show them and let you choose how to reach them.
          const msg = x('x37.didYouMean', { name: plan.target.name })
          setPh('answer'); setAnswer(msg); setChips([])
          void say(msg, my)
          return
        }
        startCountdown(plan, my)
    }
  }

  function contactsNeeded(q: string, my: number) {
    const msg = r('rexi.call.contactsNeeded')
    setPh('answer'); setAnswer(msg)
    setChips([{ key: 'allow', label: r('rexi.call.allowContacts'), icon: 'people', primary: true, onPress: async () => { if (await contactsPermission(true)) { forgetCallContactsCache(); void process(q) } } }])
    void say(msg, my)
  }

  /** One clear match: "Calling Neetha in 3…" with Cancel / Call now, then the call. */
  function startCountdown(plan: Extract<CallPlan, { kind: 'call' }>, my: number) {
    const name = plan.target.name
    const spoken = plan.fellBackToPhone ? r('rexi.call.notOnExi', { name }) : r(plan.media === 'VIDEO' ? 'rexi.call.videoCalling' : 'rexi.call.calling', { name })
    setAnswer(spoken); setChips([]); setPh('answer')
    setCountdown({ plan, left: CALL_COUNTDOWN_S })
    void speak(spoken, language, { maxChars: 160 })
    let left = CALL_COUNTDOWN_S
    if (countTimer.current) clearInterval(countTimer.current)
    countTimer.current = setInterval(() => {
      if (my !== seq.current) {
        if (countTimer.current) { clearInterval(countTimer.current) }
        countTimer.current = null
        return
      }
      left -= 1
      if (left > 0) { setCountdown({ plan, left }); return }
      if (countTimer.current) clearInterval(countTimer.current)
      countTimer.current = null
      setCountdown(null)
      void placeCall(plan, my, true)
    }, 1000)
  }

  async function placeCall(plan: Extract<CallPlan, { kind: 'call' }>, my: number, announced = false) {
    if (acting.current) return
    acting.current = true
    clearCountdown()
    const name = plan.target.name
    if (!announced) {
      const msg = plan.fellBackToPhone ? r('rexi.call.notOnExi', { name }) : r(plan.media === 'VIDEO' ? 'rexi.call.videoCalling' : 'rexi.call.calling', { name })
      setAnswer(msg); setChips([]); setPh('speaking')
      // "Calling Neetha" first (the dialer takes the audio), but never wait long for it.
      await Promise.race([speak(msg, language, { maxChars: 120 }), sleep(4000)])
      if (my !== seq.current) { acting.current = false; return }
    }
    stopSpeaking()
    try {
      if (plan.via === 'phone') {
        // TC-351: the phone's own call screen places the call (the dialer when that permission was refused).
        await placePhoneCall(plan.target.phone ?? '')
      } else {
        await useCallStore.getState().startOutgoing(plan.target.userId!, plan.media)
      }
      setAnswer(x('x37.callStarted')); setPh('done')
      finish(false)
    } catch {
      acting.current = false
      if (my !== seq.current) return
      showError(r('rexi.call.failed'))
    }
  }

  function onPersonAction(p: CallMatch, kind: 'phone' | 'exiwave' | 'video' | 'message' | 'sms') {
    if (acting.current) return
    const my = ++seq.current
    clearCountdown()
    stopSpeaking()
    if (kind === 'message') { openChat(p, people?.body, my); return }
    if (kind === 'sms') {
      const n = (p.phone ?? '').replace(/[^\d+]/g, '')
      if (!n) return
      acting.current = true
      const body = people?.body ? `?body=${encodeURIComponent(people.body)}` : ''
      Linking.openURL(`sms:${n}${body}`).then(() => finish(false)).catch(() => { acting.current = false })
      return
    }
    const plan = callTarget({ via: kind === 'phone' ? 'phone' : 'exiwave', media: kind === 'video' ? 'VIDEO' : 'AUDIO' }, p)
    if (plan.kind === 'call') void placeCall(plan, my)
    else { setAnswer(r('rexi.call.noNumber', { name: p.name })); setPh('answer') }
  }

  // ---- "open chat with Neetha" / "send a message to Neetha saying …" / "open settings"
  async function handleApp(cmd: AppCommand, q: string, my: number) {
    if (cmd.kind === 'nav') {
      const place = x(`x37.place.${cmd.to}` as X37Key)
      setAnswer(x('x37.opening', { place })); setPh('done')
      acting.current = true
      router.navigate(NAV_PATHS[cmd.to] as never)
      setTimeout(() => { if (my === seq.current) finish(false) }, 700)
      return
    }
    setPh('thinking')
    const { list, denied } = await loadCallCandidates(qc)
    if (my !== seq.current) return
    const matches = matchCallContacts(cmd.name, list)
    const asCall: CallCommand = { name: cmd.name, via: 'exiwave', media: 'AUDIO' }
    if (!matches.length) {
      if (denied) { contactsNeeded(q, my); return }
      showError(r('rexi.call.notFound', { name: cmd.name }))
      return
    }
    setPeople({ list: matches, cmd: asCall, mode: 'chat', body: cmd.body })
    if (matches.length > 1) {
      const msg = x('x37.chatWhich', { name: cmd.name })
      setPh('answer'); setAnswer(msg); setChips([])
      void say(msg, my)
      return
    }
    const p = matches[0]
    if (!p.userId) {
      const msg = x('x37.notOnExiChat', { name: p.name })
      setPh('answer'); setAnswer(msg); setChips([])
      void say(msg, my)
      return
    }
    if (callConfirmation(p.score) === 'ask') {
      const msg = x('x37.didYouMean', { name: p.name })
      setPh('answer'); setAnswer(msg); setChips([])
      void say(msg, my)
      return
    }
    openChat(p, cmd.body, my)
  }

  /** Open the chat; spoken words go in as a draft — never sent without you pressing Send. */
  function openChat(p: CallMatch, body: string | undefined, my: number) {
    if (acting.current) return
    if (!p.userId) {
      const n = (p.phone ?? '').replace(/[^\d+]/g, '')
      if (n) { acting.current = true; Linking.openURL(`sms:${n}${body ? `?body=${encodeURIComponent(body)}` : ''}`).then(() => finish(false)).catch(() => { acting.current = false }) }
      return
    }
    acting.current = true
    if (body) useChatExtras.getState().setDraft(directKey(p.userId), body)
    router.push({ pathname: '/chat/[id]', params: { id: p.userId, kind: 'direct' } })
    setAnswer(body ? x('x37.draftReady', { name: p.name }) : x('x37.chatOpened', { name: p.name })); setPh('done')
    setTimeout(() => { if (my === seq.current) finish(false) }, body ? 1400 : 700)
  }

  // ---- everything else: Exi's server
  function withTimeout<T>(p: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = setTimeout(() => reject(new Error('timeout')), ASK_TIMEOUT_MS)
      p.then((v) => { clearTimeout(id); resolve(v) }, (e) => { clearTimeout(id); reject(e) })
    })
  }

  async function askServer(q: string, my: number, prefix?: string) {
    setPh('thinking')
    try {
      let res = await withTimeout(assistantApi.ask(q, TZ, language, history.current.slice(-10)))
      refreshAllowance()
      // A created picture goes into the Exi chat (saved on this phone); the panel offers to open it.
      if (hasNewImage(res)) { res = await keepExiImage(res); void deliverToExiChat(q, res) }
      if (my !== seq.current) return
      history.current = [...history.current, { role: 'user' as const, content: q }].slice(-10)
      await applyResult(res, my, prefix)
    } catch (e) {
      if (my !== seq.current) return
      if (prefix) { setPh('answer'); setAnswer(prefix); setChips([]); void say(prefix, my); return }
      const msg = e instanceof ApiError ? r('rexi.panel.error') : r('rexi.panel.offline')
      showError(msg, q)
      void say(msg, my, 'error')
    }
  }

  async function confirm(id: string) {
    if (acting.current) return
    acting.current = true
    const my = ++seq.current
    setPh('thinking'); setChips([])
    try { const res = await withTimeout(assistantApi.confirm(id)); if (my === seq.current) await applyResult(res, my) }
    catch { if (my === seq.current) showError(r('rexi.panel.error')) }
    finally { acting.current = false }
  }

  async function applyResult(res: AssistantResult, my: number, prefix?: string) {
    const text = (typeof res.message === 'string' && res.message.trim()) ? res.message.trim() : tNow('exi.fallback')
    const shown = prefix && res.status !== 'DONE' ? `${prefix} ${text}` : text
    history.current = [...history.current, { role: 'assistant' as const, content: text }].slice(-10)
    sideEffects(res)
    const data = (res.data ?? {}) as Record<string, unknown>
    const next: Chip[] = []
    if (res.status === 'NEEDS_CONFIRMATION' && res.confirmationId) {
      const calleeId = typeof data.calleeId === 'string' ? data.calleeId : null
      if (calleeId) {
        const media = data.media === 'VIDEO' ? 'VIDEO' : 'AUDIO'
        next.push({ key: 'call', label: `${r('rexi.call.phone')} ${String(data.name ?? '')}`.trim(), icon: media === 'VIDEO' ? 'videocam' : 'call', primary: true,
          onPress: () => {
            if (acting.current) return
            acting.current = true
            void useCallStore.getState().startOutgoing(calleeId, media).then(() => finish(false)).catch(() => { acting.current = false; showError(r('rexi.call.failed')) })
          } })
      } else {
        const cid = res.confirmationId
        next.push({ key: 'yes', label: r('rexi.panel.yesGo'), icon: 'checkmark', primary: true, onPress: () => { void confirm(cid) } })
      }
    }
    if (res.status === 'NEEDS_CLARIFICATION') {
      const opts = Array.isArray(data.options) ? (data.options as (string | { label?: string; value?: string })[]) : []
      const cands = Array.isArray(data.candidates) ? (data.candidates as { name?: string }[]) : []
      const all = [
        ...opts.map((o) => (typeof o === 'string' ? { label: o, value: o } : { label: o.label ?? o.value ?? '', value: o.value ?? o.label ?? '' })),
        ...cands.map((c) => ({ label: c.name ?? '', value: c.name ?? '' }))
      ].filter((c) => c.label).slice(0, 6)
      all.forEach((c, i) => next.push({ key: `o${i}`, label: c.label, onPress: () => { void process(c.value) } }))
    }
    if (res.status === 'NEEDS_CAPABILITY' && res.capability === 'calling') {
      const phone = typeof data.phone === 'string' ? data.phone : typeof data.phoneNumber === 'string' ? data.phoneNumber : null
      const url = phone ? telUrl(phone) : null
      if (url && phone) next.push({ key: 'tel', label: r('rexi.call.phone'), icon: 'call', primary: true, onPress: () => { placePhoneCall(phone).then(() => finish(false)).catch(() => {}) } })
    }
    const handoff = (res.action === 'youtube.handoff' || res.action === 'spotify.handoff') && typeof data.url === 'string'
    const picture = res.action === EXI_IMAGE_ACTION && typeof data.imageUri === 'string'
    next.push({ key: 'exi', label: r('rexi.panel.openExi'), icon: picture ? 'image' : 'sparkles', primary: picture, onPress: () => { router.push('/exi'); finish(false) } })
    // DONE = the action ran; anything else waits for you.
    const settled: PanelPhase = res.status === 'DONE' ? 'done' : 'answer'
    setAnswer(shown); setChips(next); setPh(settled)
    // A reminder from Hey Exi rings like a call (row 41, 23 Nov). If this phone would only show a plain
    // notification (exact alarms / full-screen alerts / notifications off, or an old build), say so here
    // with one button to the right switch.
    if (remindersIn(res).length > 0) {
      void currentRingIssue().then((issue) => {
        if (!issue || my !== seq.current) return
        setAnswer(`${shown}\n\n${r23(RING_ISSUE_TEXT[issue])}`)
        if (issue !== 'old') setChips((c) => [{ key: 'ring', label: r23('r23m.ring.allow'), icon: 'alarm', primary: true, onPress: () => { void fixRingIssue(issue) } }, ...c.filter((x) => x.key !== 'ring')])
      })
    }
    if (handoff && res.status === 'DONE') {
      const kind = res.action === 'youtube.handoff' ? 'youtube' : 'spotify'
      const q = queueFromHandoff(res.action, data)
      setTimeout(() => {
        // The same embedded player as the Exi chat, full screen (the floating panel is too small for it).
        router.push({ pathname: '/player', params: { kind, query: String(data.query ?? ''), url: String(data.url), videoId: typeof data.videoId === 'string' ? data.videoId : '', title: typeof data.title === 'string' ? data.title : '', list: q ? queueParam(q) : '' } })
        finish(false)
      }, 450)
      return
    }
    await say(shown, my, settled)
    // A voice conversation continues: after Exi asks something, listen for the answer.
    if (res.status === 'NEEDS_CLARIFICATION' && my === seq.current && !minimisedNow()) void startListening()
  }

  function sideEffects(res: AssistantResult) {
    const actions = Array.isArray(res.actions) ? res.actions : []
    let reminders = res.action === 'reminder.create', dates = false, memory = false, lists = res.action === 'shopping.add'
    for (const a of actions) {
      if (!a.ok) continue
      if (a.tool.endsWith('_reminder')) {
        reminders = true
        const rec = a.record as ReminderView | null | undefined
        if (rec?.id) void syncLocalAlarm(a.tool === 'cancel_reminder' ? { ...rec, state: 'CANCELLED' } : rec)
      }
      if (a.tool.endsWith('_important_date')) { dates = true; reminders = true }
      if (a.tool === 'save_memory') memory = true
      if (a.tool.includes('shopping')) lists = true
    }
    // Older server shape (reminder.create without actions[]): still schedule the ringing alarm.
    if (actions.length === 0) for (const rec of remindersIn(res)) void syncLocalAlarm(rec as unknown as ReminderView)
    if (reminders) qc.invalidateQueries({ queryKey: ['reminders'] })
    if (dates) qc.invalidateQueries({ queryKey: ['exi', 'dates'] })
    if (memory) qc.invalidateQueries({ queryKey: ['memory'] })
    if (lists) qc.invalidateQueries({ queryKey: ['lists'] })
  }

  // ---------------------------------------------------------------- controls
  const minimisedNow = () => useExiPanel.getState().minimised
  /** Cancel: stop listening / speaking / a counting-down call; nothing else runs. */
  function onCancel() {
    seq.current++
    clearCountdown()
    stopSpeaking()
    if (session.current) endListen(true); else clearTimers()
    acting.current = false
    carry.current = ''
    setPeople(null); setChips([]); setAnswer(x('x37.cancelled')); setPh('idle')
  }
  /** Retry: listen again from the start (the recognition was wrong, or something failed). */
  function onRetry() {
    stopSpeaking()
    void startListening()
  }
  function onMic() {
    const c = panelControls(phaseRef.current, heardRef.current)
    if (c.mic === 'allow') { void onAllowMic(); return }
    if (c.mic === 'finish' && session.current) { stopListening(); return }
    void startListening(0, phaseRef.current === 'paused')
  }
  function onLeft(kind: PanelControls['left']) {
    if (kind === 'pause') pauseListening()
    else if (kind === 'resume') void startListening(0, true)
    else if (kind === 'cancel') onCancel()
    else if (kind === 'retry') onRetry()
  }
  /** Close everything. `toBackground`: the wake word brought the app forward — send it back. */
  function finish(toBackground: boolean) {
    seq.current++
    clearCountdown()
    stopSpeaking()
    if (session.current) endListen(true); else clearTimers()
    const req = reqRef.current
    closeExiPanel()
    if (req?.wake) { try { if (toBackground && req.fromBackground) ExiWake.finishWakeSession(); else ExiWake.consumeWake() } catch { /* ignore */ } }
  }

  // ---------------------------------------------------------------- a new request
  useEffect(() => {
    const req = request
    if (!req) return
    reqRef.current = req
    Keyboard.dismiss()
    history.current = []
    if (req.wake) { try { ExiWake.consumeWake() } catch { /* ignore */ } }
    const id = setTimeout(() => {
      if (req.text) { void process(req.text); return }
      if (req.native && (() => { try { return ExiWake.wakeSpeech().state !== 'idle' } catch { return false } })()) { followWakeSpeech(); return }
      void startListening()
    }, 60)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.t])

  // Leaving: stop everything, give the microphone back.
  useEffect(() => () => {
    seq.current++
    clearTimers()
    if (countTimer.current) { clearInterval(countTimer.current); countTimer.current = null }
    if (session.current) { session.current = null; try { ExpoSpeechRecognitionModule.abort() } catch { /* ignore */ } }
    releaseSpeech('exiPanel')
    stopSpeaking()
    resumeWake()
  }, [])

  // ---------------------------------------------------------------- view
  const mood: OrbMood = phase === 'listening' ? 'listening' : phase === 'speaking' ? 'speaking' : phase === 'thinking' || phase === 'recognized' ? 'thinking' : 'idle'
  const [slide] = useState(() => new Animated.Value(0))
  useEffect(() => {
    Animated.timing(slide, { toValue: minimised ? 0 : 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
  }, [minimised, slide])

  if (minimised) {
    return (
      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        <Pressable onPress={expandExiPanel} accessibilityRole="button" accessibilityLabel={r('rexi.a11y.expand')}
          style={{ position: 'absolute', right: 16, bottom: insets.bottom + 84, borderRadius: 32, elevation: 8, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } }}>
          <Orb size={56} mood={mood} />
          {phase === 'listening' && <View style={{ position: 'absolute', right: 2, top: 2, width: 14, height: 14, borderRadius: 7, backgroundColor: STATE_COLOR.listening, borderWidth: 2, borderColor: t.colors.surface }} />}
        </Pressable>
      </View>
    )
  }

  const st = panelState(phase)
  const ctl = panelControls(phase, heard)
  const waveMode = phase === 'listening' ? 'listening' as const : phase === 'speaking' ? 'speaking' as const : 'idle' as const
  const leftIcon: IconName = ctl.left === 'pause' ? 'pause' : ctl.left === 'resume' ? 'play' : ctl.left === 'cancel' ? 'stop' : 'refresh'
  const leftLabel = ctl.left === 'pause' ? x('x37.pause') : ctl.left === 'resume' ? x('x37.resume') : ctl.left === 'cancel' ? x('x37.cancel') : x('x37.retry')
  const isError = phase === 'error' || phase === 'permission'
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)' }]} onPress={minimiseExiPanel} accessibilityLabel={r('rexi.a11y.minimise')} />
      <Animated.View accessibilityViewIsModal
        style={{
          position: 'absolute', left: 8, right: 8, bottom: insets.bottom + 8, maxHeight: '78%',
          borderRadius: 28, backgroundColor: t.colors.surface, borderWidth: 0.5, borderColor: t.colors.border,
          paddingHorizontal: 18, paddingTop: 14, paddingBottom: 14, gap: 12,
          elevation: 16, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 18, shadowOffset: { width: 0, height: 6 },
          opacity: slide, transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }]
        }}>
        {/* header: Hey Exi + state, minimise, close */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Orb size={30} mood={mood} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt weight="800">{x('x37.brand')}</Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} accessibilityLiveRegion="polite">
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: STATE_COLOR[st] }} />
              <Txt size="sm" muted numberOfLines={1} style={{ flexShrink: 1, color: isError ? STATE_COLOR.error : undefined }}>{x(`x37.st.${st}` as X37Key)}</Txt>
              {/* 28 Dec: today's questions, e.g. "8/20 today" (amber when the limit is reached). */}
              {!!exiUsage.label && <Txt size="sm" numberOfLines={1} style={{ flexShrink: 1, color: exiUsage.usage.kind === 'reached' ? '#F59E0B' : t.colors.textMuted }}>{`· ${exiUsage.label}`}</Txt>}
            </View>
          </View>
          <RoundBtn icon="chevron-down" label={r('rexi.a11y.minimise')} onPress={minimiseExiPanel} />
          <RoundBtn icon="close" label={r('rexi.a11y.close')} onPress={() => finish(true)} />
        </View>

        {/* what you said: live while listening, "You said" once recognised, with Cancel / Try again */}
        {phase === 'listening' || (!heard && phase !== 'permission') ? (
          <Txt size="xl" weight="600" style={{ color: heard ? t.colors.text : t.colors.textMuted }} numberOfLines={3}>
            {heard ? `“${heard}”` : phase === 'listening' ? r('rexi.panel.hint') : ''}
          </Txt>
        ) : ctl.youSaid ? (
          <View style={{ gap: 4 }}>
            <Txt size="xs" weight="700" muted style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>{x('x37.youSaid')}</Txt>
            <Txt size="lg" weight="600" numberOfLines={3}>{`“${heard}”`}</Txt>
            <View style={{ flexDirection: 'row', gap: 16, marginTop: 2 }}>
              {phase !== 'paused' && <TextBtn label={x('x37.cancel')} onPress={onCancel} />}
              <TextBtn label={x('x37.retry')} onPress={onRetry} />
            </View>
          </View>
        ) : null}

        {/* Exi's answer, matching contacts, action chips */}
        {(!!answer || !!people || chips.length > 0 || !!countdown) && (
          <ScrollView style={{ maxHeight: 280, flexGrow: 0 }} contentContainerStyle={{ gap: 10 }} keyboardShouldPersistTaps="handled">
            {!!answer && <Txt style={isError ? { color: STATE_COLOR.error } : undefined}>{answer}</Txt>}
            {!!countdown && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Txt weight="700" style={{ flexShrink: 1 }}>{x('x37.callIn', { name: countdown.plan.target.name, n: countdown.left })}</Txt>
                <ChipBtn chip={{ key: 'now', label: x('x37.callNow'), icon: 'call', primary: true, onPress: () => { void placeCall(countdown.plan, seq.current, true) } }} />
                <ChipBtn chip={{ key: 'cancel', label: x('x37.cancel'), icon: 'close', onPress: onCancel }} />
              </View>
            )}
            {people?.list.map((p, i) => <PersonRow key={`${p.name}${p.phone ?? ''}${i}`} p={p} mode={people.mode} dup={people.list.filter((o) => o.name === p.name).length > 1} onAction={(k) => onPersonAction(p, k)} />)}
            {chips.length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {chips.map((c) => <ChipBtn key={c.key} chip={c} />)}
              </View>
            )}
          </ScrollView>
        )}

        {/* controls: pause/resume · cancel · retry  —  waveform + mic  —  open Exi */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <RoundBtn icon={leftIcon} label={leftLabel} onPress={() => onLeft(ctl.left)} disabled={!ctl.left} size={44} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Waveform level={level} mode={waveMode} flip />
            <Pressable onPress={onMic} accessibilityRole="button"
              accessibilityLabel={ctl.mic === 'allow' ? x('x37.allowMic') : phase === 'listening' ? r('rexi.a11y.stop') : r('rexi.a11y.mic')}
              style={({ pressed }) => [{ width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: phase === 'listening' ? FEATURE.exi : isError ? tint(STATE_COLOR.error, t.dark) : tint(FEATURE.exi, t.dark) }, pressed && { opacity: 0.8 }]}>
              <Ionicons name={ctl.mic === 'allow' ? 'mic-off' : phase === 'listening' ? 'mic' : 'mic-outline'} size={28} color={phase === 'listening' ? '#fff' : isError ? STATE_COLOR.error : FEATURE.exi} />
            </Pressable>
            <Waveform level={level} mode={waveMode} />
          </View>
          <RoundBtn icon="sparkles" label={r('rexi.panel.openExi')} onPress={() => { router.push('/exi'); finish(false) }} size={44} />
        </View>
        {phase === 'permission' && (
          <Pressable onPress={() => { void onAllowMic() }} accessibilityRole="button" style={{ alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 8 }}>
            <Txt weight="700" color={FEATURE.exi}>{x('x37.allowMic')}</Txt>
          </Pressable>
        )}
      </Animated.View>
    </View>
  )
}

/** A colour per visible state (dot in the header). */
const STATE_COLOR: Record<PanelState, string> = {
  idle: '#9AA0A6', listening: '#1A73E8', paused: '#F9AB00', recognized: '#7C4DFF', processing: '#7C4DFF',
  responding: '#00ACC1', completed: '#1E8E3E', error: '#D93025', permission: '#D93025',
}

function TextBtn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}>
      <Txt size="sm" weight="700" color={FEATURE.exi}>{label}</Txt>
    </Pressable>
  )
}

/** Contact names help the recogniser hear "Neetha" right (Android 13+ / iOS biasing). */
function contactBias(qc: ReturnType<typeof useQueryClient>): string[] {
  const names = (qc.getQueryData<{ alias: string | null; displayName: string }[]>(['contacts']) ?? [])
    .map((c) => c.alias || c.displayName || '').filter((n) => n && n.length <= 40)
  return [...EXI_BIAS, ...names].slice(0, 100)
}

/** Five bars that follow the voice level (mirrored on the other side of the mic). */
function Waveform({ level, mode, flip }: { level: number; mode: 'listening' | 'speaking' | 'idle'; flip?: boolean }) {
  const [vals] = useState(() => Array.from({ length: BARS }, () => new Animated.Value(0.1)))
  const levelRef = useRef(level)
  useEffect(() => { levelRef.current = level }, [level])
  useEffect(() => {
    let frame = 0
    const step = () => {
      frame++
      // While Exi speaks there is no mic level: ripple gently. Idle: flat.
      const lv = mode === 'speaking' ? 3 + 3 * Math.abs(Math.sin(frame * 0.7)) : mode === 'listening' ? levelRef.current : -2
      const bars = levelToBars(lv, frame, BARS)
      const ordered = flip ? [...bars].reverse() : bars
      Animated.parallel(ordered.map((b, i) => Animated.timing(vals[i], { toValue: b, duration: 110, useNativeDriver: true }))).start()
    }
    step()
    if (mode === 'idle') return
    const id = setInterval(step, 120)
    return () => clearInterval(id)
  }, [mode, flip, vals])
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 40 }} accessible={false} importantForAccessibility="no-hide-descendants">
      {vals.map((v, i) => (
        <Animated.View key={i} style={{ width: 5, height: 36, borderRadius: 3, backgroundColor: i % 2 ? BRAND.cyan : BRAND.violet, transform: [{ scaleY: v }] }} />
      ))}
    </View>
  )
}

function RoundBtn({ icon, label, onPress, disabled, size = 36 }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; size?: number }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} hitSlop={6}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.surfaceAlt, opacity: disabled ? 0.4 : 1 }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={Math.round(size * 0.5)} color={t.colors.text} />
    </Pressable>
  )
}

function ChipBtn({ chip }: { chip: Chip }) {
  const t = useTheme()
  const fg = chip.primary ? '#fff' : FEATURE.exi
  return (
    <Pressable onPress={chip.onPress} accessibilityRole="button" accessibilityLabel={chip.label}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: chip.primary ? FEATURE.exi : tint(FEATURE.exi, t.dark), maxWidth: '100%' }, pressed && { opacity: 0.8 }]}>
      {chip.icon && <Ionicons name={chip.icon} size={15} color={fg} />}
      <Txt size="sm" weight="700" color={fg} numberOfLines={1} style={{ flexShrink: 1 }}>{chip.label}</Txt>
    </Pressable>
  )
}

/**
 * A matching contact with their photo (ExiWave) or initials (phone book), the number when names repeat,
 * and the ways to reach them. `chat` mode ("open chat with …", "message …") puts Open chat first.
 */
function PersonRow({ p, dup, mode, onAction }: { p: CallMatch; dup: boolean; mode: 'call' | 'chat'; onAction: (k: 'phone' | 'exiwave' | 'video' | 'message' | 'sms') => void }) {
  const t = useTheme()
  const r = useRExiT()
  const x = useX37T()
  const chat = mode === 'chat'
  return (
    <View style={{ borderRadius: 16, backgroundColor: t.colors.surfaceAlt, padding: 10, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {p.userId ? <PeerAvatar name={p.name} id={p.userId} size={40} /> : <Avatar name={p.name} id={p.phone || p.name} size={40} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="700" numberOfLines={1}>{p.name}</Txt>
          {!!p.phone && (dup || !p.userId) && <Txt size="xs" muted numberOfLines={1}>{p.phone}</Txt>}
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {chat && !!p.userId && <ChipBtn chip={{ key: 'c', label: x('x37.openChat'), icon: 'chatbubbles', primary: true, onPress: () => onAction('message') }} />}
        {chat && !p.userId && !!p.phone && <ChipBtn chip={{ key: 's', label: x('x37.sms'), icon: 'chatbox-ellipses', primary: true, onPress: () => onAction('sms') }} />}
        {!!p.phone && <ChipBtn chip={{ key: 'p', label: r('rexi.call.phone'), icon: 'call', primary: !chat, onPress: () => onAction('phone') }} />}
        {!!p.userId && <ChipBtn chip={{ key: 'e', label: r('rexi.call.exiwave'), icon: 'call-outline', primary: !chat && !p.phone, onPress: () => onAction('exiwave') }} />}
        {!!p.userId && <ChipBtn chip={{ key: 'v', label: r('rexi.call.video'), icon: 'videocam', onPress: () => onAction('video') }} />}
        {!chat && !!p.userId && <ChipBtn chip={{ key: 'm', label: r('rexi.call.message'), icon: 'chatbubble', onPress: () => onAction('message') }} />}
        {!chat && !p.userId && !!p.phone && <ChipBtn chip={{ key: 's', label: x('x37.sms'), icon: 'chatbox-ellipses', onPress: () => onAction('sms') }} />}
      </View>
    </View>
  )
}
