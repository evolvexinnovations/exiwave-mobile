import { useUiT } from '../../core/i18n/extra/ui'
import { voiceProblem } from '../../features/exi/voiceErrors'
import { voiceProblemNow } from '../../core/i18n/extra/exi1130'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useKeyboardInset } from '../../ui/keyboard'
import { View, ScrollView, KeyboardAvoidingView, Platform, Alert, Pressable, Text, type TextInput } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { LinearGradient } from 'expo-linear-gradient'
import * as Crypto from 'expo-crypto'
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { claimSpeech, releaseSpeech, speechOwner } from '../../features/exi/speechOwner'
import { useCallStore } from '../../core/calls/callStore'
import { useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Row, Loader } from '../../ui/components'
import { useExiAvailable } from '../../features/exi/useExiAvailable'
import { Image } from 'react-native'
import { useTheme, FEATURE } from '../../ui/theme'
import { assistantApi, type ExiRequest } from '../../modules/assistant'
import * as ImagePicker from 'expo-image-picker'
import { Buffer } from 'buffer'
import { preparePhoto } from '../../features/chat/preparePhoto'
import { withSystemDialog } from '../../features/security/systemDialogs'
import { useAppPrefs } from '../../core/prefs/appPrefs'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useRouter, useLocalSearchParams, useFocusEffect, Redirect } from 'expo-router'
import { useHomeTab } from '../../features/home/homeTab'
import { useExiHandoff } from '../../features/exi/exiHandoff'
import { ExiWake } from '../../../modules/exi-wake'
import { useMe, useContacts } from '../../hooks/useMe'
import { buildChatSnapshot } from '../../features/exi/chatContext'
import type { GroupView, AssistantResult, ReminderView } from '../../modules/types'
import { errorMessage, ApiError } from '../../shared/errors'
import { useT, type StringKey } from '../../core/i18n'
import { useExiT, type ExiKey } from '../../core/i18n/extra/exi'
import { speak, stopSpeaking, SPEECH_LANG } from '../../features/exi/voice'
import { stripWakePhrase, EXI_BIAS } from '../../features/exi/transcript'
import { ListenSession, type ListenAction } from '../../features/exi/listenSession'
import { syncLocalAlarm } from '../../features/exi/alarms'
import { useCapabilities, type CapId } from '../../features/exi/capabilities'
import { SetupSheet } from '../../features/exi/SetupPanel'
import { useExiUsage, useRefreshExiAllowance } from '../../features/exi/useExiAllowance'
import { ResultExtras, PrimaryBtn } from '../../features/exi/ActionCards'
import { hasNewImage } from '../../features/exi/exiImageModel'
import { keepExiImage } from '../../features/exi/exiImageFile'
import { onExiInbox, EXI_TURNS_KEY } from '../../features/exi/exiInbox'
import { useExiImageT } from '../../core/i18n/extra/exiImageUi'
import { markAutoplay } from '../../features/exi/media/activePlayer'
import { remindersIn } from '../../features/reminders/ringReadiness'
import { parseCallCommand } from '../../features/exi/voiceCall'
import { exiPanelAvailable, openExiPanel } from '../../features/exi/panel/panelStore'
import { ExiTopBar, type TopBarState } from '../../features/exi/ui/ExiTopBar'
import { ExiHero } from '../../features/exi/ui/ExiHero'
import { ExiConfirm } from '../../features/exi/ui/ExiConfirm'
import { MoreOptions } from '../../features/exi/ui/MoreOptions'
import { EXI } from '../../features/exi/ui/exiTheme'
import { useExi1212T } from '../../core/i18n/extra/exi1212'
import { exchangesOf, exchangeOfTurn, clearTarget, withoutExchange, serverIdsOf, promptPreview, type Exchange } from '../../features/exi/conversationModel'
import { forgetOnServer, flushForgetQueue } from '../../features/exi/historyForget'
import { StatusPill, type PillKind, type PillAction } from '../../features/exi/ui/StatusPill'
import { InputBar } from '../../features/exi/ui/InputBar'
import { UserBubble, ExiBubble, type Turn } from '../../features/exi/ui/TurnBubble'

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone
// Long answers and pictures (up to a minute at the provider) need more than quick commands did.
const ASK_TIMEOUT_MS = 90_000
// When you've finished speaking is decided by ListenSession (features/exi/listenSession.ts), not by the engine.
/** Older Android (no continuous mode): the engine's own end-of-speech pause. 0.9 s cut people off mid-sentence. */
const ENGINE_SILENCE_MS = 2000
// Impure reads live outside the component (React Compiler purity rule).
const nowMs = () => Date.now()
/** Requests where a mis-heard word matters (time, person, money, deletion): confirm before acting on a low-confidence transcript. */
const CONSEQUENTIAL = /\b(call|ring|dial|remind|alarm|wake|delete|remove|cancel|forget|send|message|text|pay|transfer|birthday|anniversary|\d)\b|కాల్|రిమైండ్|అలారం|పంపు|அழை|நினைவூட்ட|அலாரம்|अनुस्मारक|कॉल|अलार्म|भेज/i

/** Prompts the backend really handles. A prompt ending in a space is a starter: it fills the field instead of sending. */
const SUGGESTIONS: { icon: keyof typeof Ionicons.glyphMap; label: StringKey | ExiKey | 'xi.sugg'; extra?: boolean; img?: boolean; prompt: string }[] = [
  { icon: 'notifications', label: 'exi.sugg.reminder', prompt: 'remind me at 6pm to ' },
  { icon: 'bulb', label: 'exi.sugg.remember', extra: true, prompt: 'remember that ' },
  { icon: 'chatbubbles', label: 'exi.sugg.chatsNew', extra: true, prompt: "what's new in my chats?" },
  { icon: 'alarm', label: 'exi.sugg.alarm', extra: true, prompt: 'set an alarm for 6:30 tomorrow morning' },
  { icon: 'time', label: 'exi.sugg.discussed', extra: true, prompt: 'what did we discuss last time?' },
  { icon: 'call', label: 'exi.sugg.callMom', prompt: 'call Mom' },
  // 2 Dec: pictures (a few per account).
  { icon: 'image', label: 'xi.sugg', img: true, prompt: 'draw a picture of ' }
]

type Phase = 'ready' | 'listening' | 'understanding' | 'thinking' | 'speaking' | 'clarify' | 'failed'

const uid = () => Math.random().toString(36).slice(2)
/** 12 Dec: one id per question + its answers, also sent to the server (UUID). */
const newExchangeId = (): string => { try { return Crypto.randomUUID() } catch { return '' } }

/** 30 Dec (owner): Exi only for the people picked in the beta and the owner's numbers — everyone else goes Home. */
export default function ExiRoute() {
  const { shown, denied } = useExiAvailable()
  if (denied) return <Redirect href="/(tabs)" />
  if (!shown) return <Screen><Loader /></Screen>
  return <ExiScreen />
}

function ExiScreen() {
  const kbRef = useRef<View>(null)
  const kb = useKeyboardInset(kbRef)
  const t = useTheme()
  const tr = useT()
  const x = useExiT()
  const ui = useUiT()
  const xi = useExiImageT()
  const me = useMe()
  const qc = useQueryClient()
  const router = useRouter()
  const language = useAppPrefs((st) => st.language)
  const exiSpeak = useAppPrefs((st) => st.exiSpeak)
  const hydrated = useAppPrefs((st) => st.hydrated)
  const s12 = useExi1212T()
  const { byId: contactsById } = useContacts()
  const { enable } = useCapabilities()

  const [turns, setTurns] = useState<Turn[]>([])
  const [text, setText] = useState('')
  const inputRef = useRef<TextInput>(null)
  // 8 Dec (owner): "no upload option in exi assistant" - a photo picked for the NEXT question, cleared once sent.
  const [pendingImage, setPendingImage] = useState<{ uri: string; base64: string; mime: string } | null>(null)
  const [phase, setPhase] = useState<Phase>('ready')
  const [heard, setHeard] = useState('')
  const [setupOpen, setSetupOpen] = useState(false)
  // 12 Dec (owner): Clear this prompt / Clear chat. A long-pressed prompt is "selected"; the ⋯ menu acts on it.
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [confirmKind, setConfirmKind] = useState<'prompt' | 'chat' | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [ideasOpen, setIdeasOpen] = useState(false)
  /** The exchange the question in flight belongs to (its answer joins it). */
  const exchangeRef = useRef<string | undefined>(undefined)
  const [wakeSession, setWakeSession] = useState(false)
  const scroll = useRef<ScrollView>(null)
  /** Turns added after this moment animate in; restored history appears at once. */
  const [openedAt] = useState(() => Date.now())
  const phaseRef = useRef<Phase>('ready')
  const setPh = useCallback((p: Phase) => { phaseRef.current = p; setPhase(p) }, [])
  const busy = phase === 'thinking' || phase === 'understanding'
  const name = me.data?.displayName?.split(' ')[0] || tr('exi.there')

  // ---- conversation persistence (this phone only; last 40 turns)
  const restored = useRef(false)
  useEffect(() => {
    AsyncStorage.getItem(EXI_TURNS_KEY).then((raw) => {
      if (raw) { try { const saved = JSON.parse(raw) as Turn[]; if (Array.isArray(saved) && saved.length) setTurns((p) => (p.length <= 1 ? saved : p)) } catch { /* ignore */ } }
      restored.current = true
    }).catch(() => { restored.current = true })
  }, [])
  useEffect(() => {
    if (!restored.current) return
    const slim = turns.slice(-40).map((tn) => ({ id: tn.id, from: tn.from, text: tn.text, at: tn.at, exchangeId: tn.exchangeId, result: tn.result ? { ...tn.result, confirmationId: null } : undefined }))
    AsyncStorage.setItem(EXI_TURNS_KEY, JSON.stringify(slim)).catch(() => {})
  }, [turns])
  // Clears that couldn't reach the server last time (offline) are sent again.
  useEffect(() => { void flushForgetQueue() }, [])
  // Pictures made from the Hey Exi panel join this conversation.
  useEffect(() => onExiInbox((more) => { setTurns((p) => [...p, ...more]); setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80) }), [])
  const scrollDown = () => setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80)
  const push = useCallback((tn: Turn) => { setTurns((p) => [...p, { ...tn, at: tn.at ?? Date.now() }]); scrollDown() }, [])

  const nameResolver = {
    user: (id: string) => {
      const c = contactsById.get(id)
      if (c?.alias) return c.alias
      const p = qc.getQueryData<{ phoneNumber?: string | null }>(['profile', id])
      return p?.phoneNumber || c?.displayName || 'someone'
    },
    group: (id: string) => qc.getQueryData<GroupView[]>(['groups'])?.find((g) => g.id === id)?.name || tr('common.aGroup')
  }

  // ---- speaking -------------------------------------------------------------------------------
  const sayRef = useRef(0)
  /** Speak a FINAL message (never tool / intermediate states). Resolves when speech ends or is cut. */
  const say = useCallback(async (msg: string): Promise<void> => {
    const token = ++sayRef.current
    setPh('speaking')
    await speak(msg, language)
    if (sayRef.current === token && phaseRef.current === 'speaking') setPh('ready')
  }, [language, setPh])
  const hush = useCallback(() => { sayRef.current++; stopSpeaking(); if (phaseRef.current === 'speaking') setPh('ready') }, [setPh])
  useEffect(() => () => { stopSpeaking() }, [])

  // ---- asking ---------------------------------------------------------------------------------
  const reqSeq = useRef(0)
  const exiUsage = useExiUsage()
  const refreshAllowance = useRefreshExiAllowance()
  const lastUserText = useRef('')
  function withTimeout<T>(p: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = setTimeout(() => reject(new Error('timeout')), ASK_TIMEOUT_MS)
      p.then((v) => { clearTimeout(id); resolve(v) }, (e) => { clearTimeout(id); reject(e) })
    })
  }
  const voicePending = useRef(false)

  async function afterResult(r0: AssistantResult, voice: boolean) {
    // A created picture is written to this phone at once; the conversation keeps only the file path.
    const r = hasNewImage(r0) ? await keepExiImage(r0) : r0
    // "Play … on YouTube/Spotify": the song starts playing right inside this chat bubble (23 Nov rows 60/61)
    // — the card's embedded player, not a separate screen.
    const playsHere = r.status === 'DONE' && (r.action === 'youtube.handoff' || r.action === 'spotify.handoff') && !!r.data && typeof r.data.url === 'string'
    if (playsHere) markAutoplay(r)
    push({ id: uid(), from: 'exi', text: (typeof r.message === 'string' && r.message.trim()) ? r.message : tr('exi.fallback'), result: r, exchangeId: exchangeRef.current })
    if (playsHere) setTimeout(scrollDown, 600) // the player opens just after the bubble appears
    // Side effects of what REALLY happened (actions[] is the source of truth).
    const actions = Array.isArray(r.actions) ? r.actions : []
    let touchedReminders = r.action === 'reminder.create', touchedDates = false, touchedMemory = false, touchedLists = r.action === 'shopping.add'
    for (const a of actions) {
      if (!a.ok) continue
      if (a.tool.endsWith('_reminder')) {
        touchedReminders = true
        const rec = a.record as ReminderView | null | undefined
        if (rec?.id) { if (a.tool === 'cancel_reminder') void syncLocalAlarm({ ...rec, state: 'CANCELLED' }); else void syncLocalAlarm(rec) }
      }
      if (a.tool.endsWith('_important_date')) { touchedDates = true; touchedReminders = true }
      if (a.tool === 'save_memory') touchedMemory = true
      if (a.tool.includes('shopping')) touchedLists = true
    }
    // Older server shape (reminder.create without actions[]): still ring like a call (row 41).
    if (actions.length === 0) for (const rec of remindersIn(r)) void syncLocalAlarm(rec as unknown as ReminderView)
    if (touchedReminders) qc.invalidateQueries({ queryKey: ['reminders'] })
    if (touchedDates) qc.invalidateQueries({ queryKey: ['exi', 'dates'] })
    if (touchedMemory) qc.invalidateQueries({ queryKey: ['memory'] })
    if (touchedLists) qc.invalidateQueries({ queryKey: ['lists'] })
    const needsReply = r.status === 'NEEDS_CLARIFICATION'
    if (needsReply) setPh('clarify')
    if (voice || exiSpeak) {
      await say(r.message || '')
      // A voice conversation continues naturally: after Exi asks a question, listen for the answer.
      if (voice && needsReply && phaseRef.current !== 'listening') { void startListening() }
      else if (needsReply) setPh('clarify')
    } else if (!needsReply) setPh('ready')
  }

  async function failWith(e: unknown, retry: NonNullable<Extract<Turn['local'], { kind: 'failed' }>>['retry'], voice: boolean) {
    const msg = e instanceof Error && e.message === 'timeout' ? x('exi.err.timeout') : e instanceof ApiError ? (errorMessage(e) || x('exi.err.generic')) : x('exi.err.offline')
    push({ id: uid(), from: 'exi', text: msg, local: { kind: 'failed', retry }, exchangeId: exchangeRef.current })
    setPh('failed')
    if (voice || exiSpeak) { await say(msg); setPh('failed') }
  }

  async function useExiPhoto(r: ImagePicker.ImagePickerResult) {
    if (r.canceled || !r.assets?.[0]) return
    const p = await preparePhoto(r.assets[0], 'standard')
    setPendingImage({ uri: p.uri, base64: Buffer.from(p.bytes).toString('base64'), mime: p.mime })
  }

  // 15 Dec: "Ask Exi" from a photo in a chat (viewer ⋮ menu) - the photo arrives attached, ready for a question.
  useFocusEffect(useCallback(() => {
    const img = useExiHandoff.getState().take()
    if (!img) return
    void (async () => {
      try {
        const p = await preparePhoto(img, 'standard')
        setPendingImage({ uri: p.uri, base64: Buffer.from(p.bytes).toString('base64'), mime: p.mime })
      } catch (e) { Alert.alert(x('exi.err.generic'), errorMessage(e)) }
    })()
  }, [])) // eslint-disable-line react-hooks/exhaustive-deps

  async function pickExiImageFromLibrary() {
    try { await useExiPhoto(await withSystemDialog(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 }))) }
    catch (e) { Alert.alert(x('exi.err.generic'), errorMessage(e)) }
  }

  async function captureExiImage() {
    try { await useExiPhoto(await withSystemDialog(() => ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 }))) }
    catch (e) { Alert.alert(x('exi.err.generic'), errorMessage(e)) }
  }

  // 10 Dec (owner): "exi assistant should support attachments as well as camera to capture images" -
  // the attach button now offers a camera option alongside the gallery, same as chat's media picker.
  function chooseExiAttachment() {
    Alert.alert(x('exi.attach.title'), undefined, [
      { text: x('exi.attach.camera'), onPress: () => { void captureExiImage() } },
      { text: x('exi.attach.gallery'), onPress: () => { void pickExiImageFromLibrary() } },
      { text: tr('common.cancel'), style: 'cancel' }
    ])
  }

  async function ask(q: string, opts?: { voice?: boolean; req?: ExiRequest }) {
    const image = opts?.voice ? null : pendingImage // a picture makes no sense mid-voice-conversation
    // An attached photo with no typed question still needs SOME text to send (backend requires it).
    const query = q.trim() || (image ? x('exi.img.whatIsThis') : '')
    if (!query || busy) return
    hush()
    setText('')
    setPendingImage(null)
    lastUserText.current = query
    const voice = !!opts?.voice
    const seq = ++reqSeq.current
    const exchangeId = newExchangeId() || undefined
    exchangeRef.current = exchangeId
    setSelectedKey(null)
    setIdeasOpen(false)
    push({ id: uid(), from: 'me', text: query, imageUri: image?.uri, exchangeId })
    setPh('thinking')
    try {
      const history = turns.filter((tn) => tn.text && !tn.local).slice(-10).map((tn) => ({ role: tn.from === 'me' ? 'user' as const : 'assistant' as const, content: tn.text }))
      // Chats are E2E — only this phone can read them. Build the excerpt Exi needs for THIS question here.
      let chats: string | undefined
      try { chats = buildChatSnapshot(query, nameResolver) } catch { chats = undefined }
      const r = await withTimeout(assistantApi.ask(query, opts?.req?.timezone || TZ, opts?.req?.language || language, history, chats, image ? { base64: image.base64, mime: image.mime } : undefined, exchangeId))
      refreshAllowance() // 28 Dec: "8/20 today" follows every answer (and the daily-limit answer)
      if (seq !== reqSeq.current) return // cancelled by the user
      await afterResult(r, voice)
    } catch (e) {
      if (seq !== reqSeq.current) return
      await failWith(e, { text: query, voice }, voice)
    }
  }

  async function confirm(id: string) {
    if (busy) return
    hush()
    const seq = ++reqSeq.current
    setPh('thinking')
    try {
      const r = await withTimeout(assistantApi.confirm(id))
      if (seq !== reqSeq.current) return
      await afterResult(r, voicePending.current)
    } catch (e) {
      if (seq !== reqSeq.current) return
      await failWith(e, { confirm: id }, false)
    }
  }

  function cancelRequest() {
    reqSeq.current++
    push({ id: uid(), from: 'exi', text: x('exi.cancelled') })
    setPh('ready')
  }

  /** NEEDS_CAPABILITY → [Enable …] → real action → resend the original request. */
  async function enableAndResume(cap: CapId, resend: ExiRequest | null) {
    const ok = await enable(cap)
    if (!ok) return
    const req = resend?.text ? resend : { text: lastUserText.current }
    if (req.text) void ask(req.text, { req })
  }

  // ---- listening ------------------------------------------------------------------------------
  // One ListenSession per turn decides when you've finished (see features/exi/listenSession.ts — tester bug 45).
  const sessionRef = useRef<ListenSession | null>(null)
  const tickTimer = useRef<ReturnType<typeof setInterval> | null>(null)
  const wakeRelisten = useRef(false)
  const { contacts } = useContacts()
  const contactNames = useRef<string[]>([])
  useEffect(() => { contactNames.current = contacts.map((c) => c.alias || c.displayName || '').filter((n) => n && n.length <= 40).slice(0, 80) }, [contacts])
  function clearTimers() {
    if (tickTimer.current) { clearInterval(tickTimer.current); tickTimer.current = null }
  }
  /** This turn is over: stop ticking, give the microphone back. `abortEngine` when the recogniser may still run. */
  function endSession(abortEngine: boolean) {
    sessionRef.current = null
    clearTimers()
    if (abortEngine) { try { ExpoSpeechRecognitionModule.abort() } catch { /* ignore */ } }
    releaseSpeech('exi')
    resumeWake()
  }
  /** Do what the session decided. */
  function act(a: ListenAction, engineEnded: boolean) {
    switch (a.kind) {
      case 'none': return
      case 'stop': try { ExpoSpeechRecognitionModule.stop() } catch { /* ignore */ } return
      case 'deliver': endSession(!engineEnded); setHeard(''); handleTranscript(a.text, a.confidence); return
      case 'didntCatch': endSession(!engineEnded); setHeard(''); didntCatch(); return
      case 'restart': {
        endSession(!engineEnded); setPh('ready')
        const n = restartsRef.current + 1
        setTimeout(() => void startListening(n), 350)
        return
      }
      case 'fail': {
        endSession(!engineEnded); setHeard('')
        const e = a.error
        // Plain words for every engine failure (TC-87 D): permission / microphone busy / interrupted / couldn't start.
        const kind = voiceProblem(e)
        const msg = kind === 'network' ? x('exi.err.voiceNetwork') : kind === 'language' ? x('exi.err.voiceLang') : voiceProblemNow(kind)
        push({ id: uid(), from: 'exi', text: msg, local: { kind: 'failed', retry: { text: '', voice: true } } })
        setPh('failed')
      }
    }
  }
  const restartsRef = useRef(0)
  const turnStartRef = useRef(0)

  async function startListening(restarts = 0) {
    if (busy) return
    // The microphone belongs to the call while one is up.
    if (useCallStore.getState().phase !== 'idle') return
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync()
      if (!perm.granted) { Alert.alert(voiceProblemNow('permission'), tr('exi.perm.body')); return }
      hush()
      // A turn already running (double tap, wake + tap): drop it quietly before starting a new one.
      if (sessionRef.current) { sessionRef.current = null; clearTimers(); try { ExpoSpeechRecognitionModule.abort() } catch { /* ignore */ } }
      // One microphone: hand it from the "Hey Exi" service to the recogniser, and give it a moment to let go —
      // starting at once often failed straight away with no-speech / audio-capture.
      const wakeHeld = (() => { try { return ExiWake.isRunning() } catch { return false } })()
      try { ExiWake.pause() } catch { /* the wake service is optional */ }
      setHeard(''); setPh('listening')
      if (wakeHeld) await new Promise((r) => setTimeout(r, 300))
      if (useCallStore.getState().phase !== 'idle') { setPh('ready'); resumeWake(); return }
      restartsRef.current = restarts
      // TC-254: a silent restart keeps the turn's start, so the 8 s wait for the first word isn't cut short.
      if (restarts === 0) turnStartRef.current = nowMs()
      const session = new ListenSession(nowMs(), restarts, undefined, turnStartRef.current)
      sessionRef.current = session
      claimSpeech('exi')
      const continuous = Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) >= 33)
      ExpoSpeechRecognitionModule.start({
        lang: SPEECH_LANG[language] ?? 'en-IN',
        interimResults: true,
        // Keep listening through pauses; ListenSession ends the turn when you've really finished.
        continuous,
        maxAlternatives: 3,
        // Teach the recogniser "Exi" and the user's contact names (Android 13+), so "Hey Exi" isn't heard as "sexy".
        contextualStrings: [...EXI_BIAS, ...contactNames.current].slice(0, 100),
        androidIntentOptions: continuous ? undefined : {
          EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: ENGINE_SILENCE_MS,
          EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: ENGINE_SILENCE_MS,
          EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS: 1500
        }
      })
      clearTimers()
      tickTimer.current = setInterval(() => {
        const s = sessionRef.current
        if (!s) { clearTimers(); return }
        act(s.tick(nowMs()), false)
      }, 200)
    } catch {
      sessionRef.current = null; clearTimers()
      releaseSpeech('exi'); setPh('ready'); resumeWake()
      Alert.alert(tr('exi.voice.unavailable'), voiceProblemNow('init'))
    }
  }
  // A call starting while Exi listens: let go of the microphone at once.
  useEffect(() => useCallStore.subscribe((st, prev) => {
    if (prev.phase === 'idle' && st.phase !== 'idle' && speechOwner() === 'exi') {
      sessionRef.current = null
      releaseSpeech('exi'); clearTimers()
      try { ExpoSpeechRecognitionModule.abort() } catch { /* ignore */ }
      if (phaseRef.current === 'listening') setPh('ready')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])
  /** Mic tapped while listening: finish now with what was heard. */
  function stopListening() {
    sessionRef.current?.requestStop(nowMs())
    try { ExpoSpeechRecognitionModule.stop() } catch { /* ignore */ }
  }
  function didntCatch() {
    const msg = x('exi.didntCatch')
    push({ id: uid(), from: 'exi', text: msg, local: { kind: 'didntCatch' } })
    setPh('clarify')
    void say(msg).then(() => { if (phaseRef.current === 'speaking' || phaseRef.current === 'ready') setPh('clarify') })
  }
  /** A final transcript arrived (or the engine ended with text): understand → ask, or confirm first. */
  function handleTranscript(transcript: string, confidence: number) {
    const raw = transcript.trim()
    const q = stripWakePhrase(raw)
    // Only the wake phrase ("Hey Exi") was heard: keep listening for the actual request.
    if (raw && !q && !wakeRelisten.current) { wakeRelisten.current = true; setPh('ready'); setTimeout(() => void startListening(), 250); return }
    wakeRelisten.current = false
    if (!q) { didntCatch(); return }
    // "Call Neetha": matched against this phone's contacts and dialled from the floating panel (row 101).
    if (parseCallCommand(q) && exiPanelAvailable()) { setPh('ready'); openExiPanel({ wake: false, native: false, text: q }); return }
    setPh('understanding')
    if (confidence >= 0 && confidence < 0.5 && CONSEQUENTIAL.test(q)) {
      const msg = x('exi.heardConfirm').replace('{text}', q)
      push({ id: uid(), from: 'exi', text: msg, local: { kind: 'confirmHeard', heard: q } })
      setPh('clarify')
      void say(msg).then(() => setPh('clarify'))
      return
    }
    voicePending.current = true
    void ask(q, { voice: true })
  }

  const resumeWake = () => { if (useCallStore.getState().phase === 'idle') { try { ExiWake.resume() } catch { /* optional */ } } }
  useSpeechRecognitionEvent('start', () => {
    if (speechOwner() !== 'exi') return
    sessionRef.current?.started()
  })
  useSpeechRecognitionEvent('speechstart', () => {
    if (speechOwner() !== 'exi') return
    sessionRef.current?.speechStart(nowMs())
  })
  useSpeechRecognitionEvent('result', (e) => {
    const s = sessionRef.current
    if (speechOwner() !== 'exi' || !s) return
    const best = e.results?.[0]
    const a = s.result(best?.transcript ?? '', !!e.isFinal, best?.confidence, nowMs())
    const now = s.heard()
    setHeard(stripWakePhrase(now) || now)
    act(a, false)
  })
  useSpeechRecognitionEvent('end', () => {
    const s = sessionRef.current
    if (speechOwner() !== 'exi' || !s) return
    act(s.end(nowMs()), true)
  })
  useSpeechRecognitionEvent('error', (e) => {
    const s = sessionRef.current
    if (speechOwner() !== 'exi' || !s) return
    act(s.error(e.error, nowMs()), true)
  })

  // "Hey Exi" brought us here (exiwave://exi?listen=1&wake=1&t=…): start listening at once. `t` changes
  // on every wake so the effect re-runs; `wake` means we may be over the lock screen → show Done.
  const params = useLocalSearchParams<{ listen?: string; wake?: string; native?: string; t?: string }>()
  /** Builds without the panel host: listen on this screen, as before. Returns the cleanup. */
  function listenHere(wake: boolean, native: boolean): () => void {
    ExiWake.consumeWake()
    if (wake) setWakeSession(true)
    // The wake service is already listening to what you say after "Hey Exi" (it started the moment it
    // heard you, with a tone): show the words as they come and answer as soon as you stop.
    if (native && ExiWake.wakeSpeech().state !== 'idle') {
      const started = Date.now()
      let first = true
      const poll = setInterval(() => {
        if (first) { first = false; setHeard(''); setPh('listening') }
        const w = ExiWake.wakeSpeech()
        if (w.state === 'listening' && Date.now() - started < 13_000) { if (w.partial) setHeard(stripWakePhrase(w.partial) || w.partial); return }
        clearInterval(poll)
        ExiWake.ackWakeSpeech()
        setHeard('')
        resumeWake()
        const said = (w.text || w.partial || '').trim()
        if (w.state === 'done' && stripWakePhrase(said)) { handleTranscript(said, -1); return }
        // Nothing usable (you paused after "Hey Exi", or the phone's recogniser wasn't available): listen here.
        setPh('ready'); setTimeout(() => void startListening(), 150)
      }, 120)
      return () => { clearInterval(poll) }
    }
    const id = setTimeout(() => { void startListening() }, 350)
    return () => { clearTimeout(id) }
  }
  useEffect(() => {
    if (params.listen !== '1') return
    const wake = params.wake === '1'
    const native = params.native === '1'
    let cancelled = false
    let legacyCleanup: (() => void) | undefined
    // 16 Nov (rows 88/89): "Hey Exi" shows the floating assistant panel (features/exi/panel) — over this
    // tab on a cold start; while the app is open, wakeIntent.ts shows it over the current screen instead.
    // Checked a tick later: on a cold start the root's panel host mounts after this screen's effects run.
    const id = setTimeout(() => {
      if (cancelled) return
      if (openExiPanel({ wake, native, fromBackground: wake })) return
      legacyCleanup = listenHere(wake, native)
    }, 0)
    return () => { cancelled = true; clearTimeout(id); legacyCleanup?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.listen, params.t])
  function endWakeSession() { setWakeSession(false); hush(); ExiWake.finishWakeSession() }

  function onMicPress() {
    if (phase === 'listening') { stopListening(); return }
    if (phase === 'speaking') hush()
    // TC-337 (1 Dec): the mic opens the floating Hey Exi panel (waveform, "You said", contacts, controls),
    // the same one the wake word shows. Answering Exi's own question in this chat still listens here.
    if (phase !== 'clarify' && exiPanelAvailable() && openExiPanel({ wake: false, native: false })) return
    void startListening()
  }

  // ---- clearing (12 Dec, owner) ------------------------------------------------------------------
  // Clear this prompt: ONE question + Exi's answer to it (the selected one, else your latest). Clear chat: this whole
  // conversation. Both ask first, update the screen at once, and remove exactly those exchanges from the server's
  // history copy (retried later when offline). Memory entries, reminders and dates are never touched.
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2600)
  }, [])
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current) }, [])

  const lastExiId = [...turns].reverse().find((tn) => tn.from === 'exi')?.id
  const exchanges = exchangesOf(turns)
  const selected = selectedKey ? exchanges.find((e) => e.key === selectedKey) ?? null : null
  const promptTarget = clearTarget(turns, selected?.key ?? null)
  const selectedIds = new Set(selected?.turnIds ?? [])

  /** Stop whatever Exi is doing (answering, speaking, listening) - used when the turns it works on are cleared. */
  function stopEverything() {
    reqSeq.current++
    hush()
    if (sessionRef.current || phaseRef.current === 'listening') {
      sessionRef.current = null; clearTimers()
      try { ExpoSpeechRecognitionModule.abort() } catch { /* ignore */ }
      releaseSpeech('exi'); resumeWake(); setHeard('')
    }
    exchangeRef.current = undefined
    setPh('ready')
  }

  async function finishClear(removed: Exchange[], done: string) {
    const r = await forgetOnServer(serverIdsOf(removed))
    showToast(r === 'queued' ? s12('x12.queued') : done)
  }

  function clearPromptNow() {
    setConfirmKind(null)
    const target = clearTarget(turns, selectedKey)
    if (!target) return
    // The question still being answered (or the answer being read out) is in it: stop that first.
    const last = exchanges[exchanges.length - 1]
    if (last && last.key === target.key && phaseRef.current !== 'ready' && phaseRef.current !== 'clarify') stopEverything()
    else if (phaseRef.current === 'speaking' && lastExiId && target.turnIds.includes(lastExiId)) hush()
    if (last && last.key === target.key) exchangeRef.current = undefined
    setTurns((p) => withoutExchange(p, target))
    setSelectedKey(null)
    if (phaseRef.current === 'failed' || phaseRef.current === 'clarify') setPh('ready')
    void finishClear([target], s12('x12.clearedPrompt'))
  }

  function clearChatNow() {
    setConfirmKind(null)
    const all = exchangesOf(turns)
    stopEverything()
    setTurns([])
    setSelectedKey(null)
    AsyncStorage.setItem(EXI_TURNS_KEY, '[]').catch(() => {})
    void finishClear(all, s12('x12.clearedChat'))
  }

  const selectTurn = (turnId: string) => {
    const ex = exchangeOfTurn(turns, turnId)
    if (!ex) return
    setSelectedKey((k) => (k === ex.key ? null : ex.key))
  }
  const tapTurn = selected ? () => setSelectedKey(null) : undefined

  // ---- render ---------------------------------------------------------------------------------
  const lastFailed = [...turns].reverse().find((tn) => tn.local?.kind === 'failed')?.local as Extract<Turn['local'], { kind: 'failed' }> | undefined
  const retryLast = () => {
    if (!lastFailed) return
    if ('confirm' in lastFailed.retry) void confirm(lastFailed.retry.confirm)
    else if (lastFailed.retry.text) void ask(lastFailed.retry.text, { voice: lastFailed.retry.voice })
    else void startListening()
  }

  const headerState: Record<Phase, TopBarState> = { ready: 'ready', listening: 'listening', understanding: 'thinking', thinking: 'thinking', speaking: 'speaking', clarify: 'waiting', failed: 'failed' }
  const stateKey: Record<Phase, ExiKey> = { ready: 'exi.state.ready', listening: 'exi.state.listening', understanding: 'exi.state.understanding', thinking: 'exi.state.thinking', speaking: 'exi.state.speaking', clarify: 'exi.state.clarify', failed: 'exi.state.failed' }
  // 3 Dec (owner): working / speaking / listening are shown by the button beside the typing bar (running stop
  // button, or the waveform + stop while listening), not by a pill over the conversation. The pill stays only
  // where it carries a choice: Exi asked you something (tap to answer) or a request failed (Retry).
  const pillKind: PillKind | null = phase === 'clarify' || phase === 'failed' ? phase : null
  const running = phase === 'thinking' || phase === 'understanding' || phase === 'speaking'
  const stopRunning = () => { if (phaseRef.current === 'speaking') hush(); else cancelRequest() }
  const pillLabels: Record<PillKind, string> = {
    listening: heard || x('exi.state.listening'), understanding: x('exi.state.understanding'), thinking: x('exi.state.thinking'),
    speaking: x('exi.state.speaking'), clarify: x('exi.state.clarify'), failed: x('exi.state.failed')
  }
  const pillActions: Partial<Record<PillKind, PillAction>> = {
    clarify: { label: x('exi.tapToAnswer'), icon: 'mic', onPress: () => { void startListening() }, color: FEATURE.exi },
    ...(lastFailed ? { failed: { label: x('exi.retry'), icon: 'refresh' as const, onPress: retryLast, color: FEATURE.exi } } : {})
  }

  const ideas = SUGGESTIONS.map((sg) => ({ key: sg.label, icon: sg.icon, label: sg.img ? xi('xi.sugg') : sg.extra ? x(sg.label as ExiKey) : tr(sg.label as StringKey), onPress: () => { setIdeasOpen(false); if (sg.prompt.endsWith(' ')) setText(sg.prompt); else void ask(sg.prompt) } }))
  const confirmPromptBody = s12('x12.confirmPrompt.body').replace('{q}', promptPreview(promptTarget?.promptText ?? promptTarget?.turnIds.map((id) => turns.find((tn) => tn.id === id)?.text ?? '').join(' ') ?? ''))

  return (
    <Screen glow edges={['top', 'bottom']} style={{ backgroundColor: EXI.bgTop }}>
      <LinearGradient pointerEvents="none" colors={[EXI.bgTop, EXI.bgMid, EXI.bgBottom]} locations={[0, 0.45, 1]} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      <ExiTopBar state={headerState[phase]} stateLabel={x(stateKey[phase])}
        usage={exiUsage.label ? { label: exiUsage.label, reached: exiUsage.usage.kind === 'reached' } : null}
        onBack={() => { useHomeTab.getState().setTab('home'); router.navigate('/' as never) }}
        selection={selected ? { label: s12('x12.selected'), onClear: () => setSelectedKey(null) } : null}
        menu={{
          prompt: promptTarget ? { sub: s12(selected ? 'x12.clearPrompt.sub' : 'x12.clearPrompt.subLatest') } : null,
          chat: turns.length > 0,
          onClearPrompt: () => { if (promptTarget) setConfirmKind('prompt') },
          onClearChat: () => { if (turns.length) setConfirmKind('chat') }
        }}
        extra={wakeSession ? (
          <Pressable onPress={endWakeSession} accessibilityRole="button" accessibilityLabel={tr('common.done')}
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, borderRadius: 16, paddingHorizontal: 11, backgroundColor: 'rgba(139,92,246,0.2)', borderWidth: 1, borderColor: EXI.border }, pressed && { opacity: 0.7 }]}>
            <Ionicons name="checkmark" size={14} color={EXI.text} />
            <Text style={{ color: EXI.text, fontSize: 13, fontWeight: '700' }}>{tr('common.done')}</Text>
          </Pressable>
        ) : undefined} />

      {/* Same keyboard handling as chats: KAV on iOS, measured inset on Android (edge-to-edge). */}
      <View ref={kbRef} onLayout={kb.onLayout} style={{ flex: 1, paddingBottom: kb.inset }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} enabled={Platform.OS === 'ios'} style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
          <ScrollView ref={scroll} contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 4, paddingBottom: 56, gap: 12, flexGrow: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
            {!hydrated && turns.length === 0 ? null : turns.length === 0 ? (
              <View style={{ gap: 16 }}>
                <ExiHero greeting={`${tr('exi.hi')} ${name}`} title={s12('x12.hero.title')} body={s12('x12.hero.body')} />
                <MoreOptions onAllSettings={() => setSetupOpen(true)} />
                <View style={{ gap: 8 }}>
                  <Text style={{ color: EXI.muted, fontSize: 13, fontWeight: '700', paddingHorizontal: 2 }}>{tr('exi.howHelp')}</Text>
                  <PromptIdeas ideas={ideas} />
                </View>
              </View>
            ) : (
              <>
                <MoreOptions collapsible onAllSettings={() => setSetupOpen(true)} />
                {turns.map((turn) => (
                  <TurnView key={turn.id} turn={turn} animate={(turn.at ?? 0) > openedAt} speaking={phase === 'speaking' && turn.id === lastExiId}
                    selected={selectedIds.has(turn.id)} onSelect={() => selectTurn(turn.id)} onTap={tapTurn}
                    onAsk={(q) => ask(q)} onConfirm={confirm} onEnable={enableAndResume}
                    onRetryListen={() => { void startListening() }}
                    onRetry={(retry) => ('confirm' in retry ? confirm(retry.confirm) : retry.text ? ask(retry.text, { voice: retry.voice }) : startListening())}
                    onConfirmHeard={(q) => { voicePending.current = true; void ask(q, { voice: true }) }}
                    onPlay={(kind, query, url) => router.push({ pathname: '/player', params: { kind, query, url } })}
                    onCopy={(s) => { void Clipboard.setStringAsync(s).then(() => showToast(x('exi.copied'))).catch(() => {}) }}
                    onEdit={(s) => { setSelectedKey(null); setText(s); setTimeout(() => inputRef.current?.focus(), 50) }}
                    labels={{ copy: x('exi.copy'), edit: x('exi.editPrompt') }} />
                ))}
              </>
            )}
          </ScrollView>
          {/* Floats over the list, so showing or hiding it never moves the conversation. */}
          <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 10, alignItems: 'center', gap: 8 }}>
            {!!toast && (
              <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '90%', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: EXI.surfaceRaised, borderWidth: 1, borderColor: EXI.border }}>
                <Ionicons name="checkmark-circle" size={15} color={EXI.success} />
                <Text style={{ color: EXI.text, fontSize: 13, flexShrink: 1 }}>{toast}</Text>
              </View>
            )}
            <StatusPill kind={pillKind} labels={pillLabels} actions={pillActions} />
          </View>
        </View>

        <View collapsable={false}>
          {ideasOpen && turns.length > 0 && <View style={{ paddingHorizontal: 12, paddingBottom: 4 }}><PromptIdeas ideas={ideas} /></View>}
          {!!pendingImage && (
            <Row style={{ paddingHorizontal: 14, paddingBottom: 4, gap: 8 }}>
              <View style={{ width: 52, height: 52, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: EXI.border }}>
                <Image source={{ uri: pendingImage.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                <Pressable onPress={() => setPendingImage(null)} accessibilityRole="button" accessibilityLabel={tr('common.remove')} hitSlop={6}
                  style={{ position: 'absolute', top: 2, right: 2, width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="close" size={12} color="#fff" />
                </Pressable>
              </View>
            </Row>
          )}
          <InputBar inputRef={inputRef} value={text} onChangeText={setText} onSend={() => { void ask(text) }} onMic={onMicPress} onStopListening={stopListening} onFocus={hush}
            running={running} onStopRunning={stopRunning}
            onAttach={chooseExiAttachment} attachDisabled={busy}
            onIdeas={turns.length > 0 ? () => setIdeasOpen((o) => !o) : undefined} ideasOpen={ideasOpen}
            listening={phase === 'listening'} heard={heard} busy={busy} placeholder={s12('x12.placeholder')} listeningHint={tr('exi.listening')}
            labels={{ speak: x('exi.a11y.speak'), send: x('exi.a11y.send'), stop: x('exi.a11y.stopListening'), stopRunning: phase === 'speaking' ? x('exi.stopSpeaking') : x('exi.cancel'), attach: x('exi.a11y.attach'), ideas: s12('x12.ideas'), ideasHide: s12('x12.ideasHide') }} />
        </View>
      </KeyboardAvoidingView>
      </View>
      <SetupSheet visible={setupOpen} onClose={() => setSetupOpen(false)} />
      <ExiConfirm visible={confirmKind === 'prompt'} icon="trash-outline" title={s12('x12.confirmPrompt.title')} body={confirmPromptBody}
        confirmLabel={s12('x12.confirmPrompt.do')} cancelLabel={s12('x12.cancel')} onConfirm={clearPromptNow} onCancel={() => setConfirmKind(null)} />
      <ExiConfirm visible={confirmKind === 'chat'} icon="chatbubbles-outline" title={s12('x12.confirmChat.title')} body={s12('x12.confirmChat.body')}
        confirmLabel={s12('x12.confirmChat.do')} cancelLabel={s12('x12.cancel')} onConfirm={clearChatNow} onCancel={() => setConfirmKind(null)} />
    </Screen>
  )
}

/** One row of tappable prompts that really work (a prompt ending in a space fills the field instead of sending). */
function PromptIdeas({ ideas }: { ideas: { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }[] }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
      {ideas.map((i) => (
        <Pressable key={i.key} onPress={i.onPress} accessibilityRole="button" accessibilityLabel={i.label}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 7, height: 36, paddingLeft: 8, paddingRight: 13, borderRadius: 18, backgroundColor: pressed ? EXI.surfaceRaised : EXI.surface, borderWidth: 1, borderColor: EXI.border, maxWidth: 260 }]}>
          <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(139,92,246,0.22)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={i.icon} size={12} color={EXI.violet} />
          </View>
          <Text numberOfLines={1} style={{ color: EXI.text, fontSize: 13, fontWeight: '600', flexShrink: 1 }}>{i.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  )
}

function TurnView({ turn, animate, speaking, selected, onSelect, onTap, onAsk, onConfirm, onEnable, onPlay, onRetry, onRetryListen, onConfirmHeard, onCopy, onEdit, labels }: {
  /** 18 Dec: Copy (my prompts and Exi's answers) and Edit (my prompts). */
  onCopy: (text: string) => void
  onEdit: (text: string) => void
  labels: { copy: string; edit: string }
  turn: Turn
  animate: boolean
  speaking: boolean
  selected: boolean
  onSelect: () => void
  onTap?: () => void
  onAsk: (q: string) => void
  onConfirm: (id: string) => void
  onEnable: (cap: CapId, resend: ExiRequest | null) => void
  onPlay: (kind: 'youtube' | 'spotify', query: string, url: string) => void
  onRetry: (retry: NonNullable<Extract<Turn['local'], { kind: 'failed' }>>['retry']) => void
  onRetryListen: () => void
  onConfirmHeard: (q: string) => void
}) {
  const x = useExiT()
  if (turn.from === 'me') return <UserBubble turn={turn} animate={animate} selected={selected} onSelect={onSelect} onTap={onTap} onCopy={() => onCopy(turn.text)} onEdit={() => onEdit(turn.text)} labels={labels} />
  return (
    <ExiBubble turn={turn} animate={animate} speaking={speaking} selected={selected} onSelect={onSelect} onTap={onTap} onCopy={() => onCopy(turn.text)} copyLabel={labels.copy}>
      {turn.local?.kind === 'didntCatch' && <PrimaryBtn label={x('exi.tapToRetry')} icon="mic" onPress={onRetryListen} />}
      {turn.local?.kind === 'confirmHeard' && (
        <Row gap={8} style={{ flexWrap: 'wrap' }}>
          <PrimaryBtn label={x('exi.yesGo')} icon="checkmark" color={FEATURE.calls} onPress={() => onConfirmHeard((turn.local as { heard: string }).heard)} />
          <PrimaryBtn label={x('exi.sayAgain')} icon="mic" onPress={onRetryListen} />
        </Row>
      )}
      {turn.local?.kind === 'failed' && <PrimaryBtn label={x('exi.retry')} icon="refresh" onPress={() => onRetry((turn.local as Extract<Turn['local'], { kind: 'failed' }>).retry)} />}
      {turn.result && <ResultExtras result={turn.result} h={{ onAsk, onConfirm, onEnable, onPlay }} />}
    </ExiBubble>
  )
}
