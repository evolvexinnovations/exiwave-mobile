import React from 'react'
import { BRAND } from '../ui/theme'
import { View, Pressable, Share } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Txt } from '../ui/components'
import { APP_CONFIG } from './config'

/**
 * Crash safety net. (1) A root ErrorBoundary turns a render crash into a friendly "Something went
 * wrong — Restart" screen instead of the app closing; (2) every fatal JS error (render or not) is
 * saved on the phone with its stack, so Settings can show "Share crash report" next launch — the
 * fastest way to get the exact error to the developers without any logging service.
 */
const KEY = 'exiwave.lastCrash'
export type CrashReport = { at: string; message: string; stack?: string; version: string; where: string }

export async function saveCrash(e: unknown, where: string) {
  try {
    const err = e instanceof Error ? e : new Error(String(e))
    const report: CrashReport = { at: new Date().toISOString(), message: err.message, stack: (err.stack ?? '').slice(0, 4000), version: APP_CONFIG.appVersion, where }
    await AsyncStorage.setItem(KEY, JSON.stringify(report))
  } catch { /* ignore */ }
}
export async function lastCrash(): Promise<CrashReport | null> {
  try { const raw = await AsyncStorage.getItem(KEY); return raw ? (JSON.parse(raw) as CrashReport) : null } catch { return null }
}
export async function clearCrash() { try { await AsyncStorage.removeItem(KEY) } catch { /* ignore */ } }
export function crashText(r: CrashReport): string {
  return `ExiWave crash report\nversion ${r.version} · ${r.at} · ${r.where}\n${r.message}\n\n${r.stack ?? ''}`
}
export async function shareCrash(r: CrashReport) { try { await Share.share({ message: crashText(r) }) } catch { /* ignore */ } }

/**
 * Hook the global handler once (non-render errors: event handlers, timers, listeners).
 * Once the app is on screen, an error that React Native would treat as fatal no longer closes the app:
 * the root shows the "Something went wrong" screen instead (with Restart), and the report is kept.
 * Before the first screen there is nothing to fall back to, so it keeps React Native's behaviour; the
 * native crash recorder saves that report for the next launch.
 */
let installed = false
let onScreen = false
let fatalListener: ((e: Error) => void) | null = null
export function markAppOnScreen() { onScreen = true }
export function setFatalListener(fn: ((e: Error) => void) | null) { fatalListener = fn }
export function installCrashHandler() {
  if (installed) return
  installed = true
  const g = globalThis as unknown as { ErrorUtils?: { getGlobalHandler: () => (e: Error, fatal?: boolean) => void; setGlobalHandler: (h: (e: Error, fatal?: boolean) => void) => void } }
  const prev = g.ErrorUtils?.getGlobalHandler?.()
  g.ErrorUtils?.setGlobalHandler?.((e, fatal) => {
    // 17 Dec (tester TC26): only a real crash is kept for "ExiWave closed unexpectedly" on the next launch. A
    // non-fatal error (e.g. a request that failed while the app carried on) used to be saved too, so reopening the
    // app showed a crash report although nothing had crashed.
    if (fatal) void saveCrash(e, 'fatal')
    if (fatal && onScreen && fatalListener) {
      try { fatalListener(e instanceof Error ? e : new Error(String(e))); return } catch { /* fall through */ }
    }
    prev?.(e, fatal)
  })
}

/** A crash saved on an earlier run (native, or JavaScript), as shareable text. Read once. */
export async function takePendingCrash(): Promise<string | null> {
  let native: string | null = null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ExiCalls } = require('../../modules/exi-calls') as typeof import('../../modules/exi-calls')
    native = ExiCalls.takeNativeCrash()
  } catch { native = null }
  const js = await lastCrash()
  if (js) await clearCrash()
  if (!native && !js) return null
  return [native, js ? crashText(js) : null].filter(Boolean).join('\n\n----\n\n')
}

type State = { error: Error | null }
export class CrashBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null }
  componentDidMount() { setFatalListener((error) => this.setState({ error })) }
  componentWillUnmount() { setFatalListener(null) }
  static getDerivedStateFromError(error: Error): State { return { error } }
  componentDidCatch(error: Error) { void saveCrash(error, 'render') }
  render() {
    if (!this.state.error) return this.props.children
    const err = this.state.error
    return (
      <View style={{ flex: 1, backgroundColor: '#0B0F1F', alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 }}>
        <Txt size="xxl" weight="800" color="#F4F6FF">Something went wrong</Txt>
        <Txt color="#9AA3C7" style={{ textAlign: 'center' }}>ExiWave hit an unexpected error. Your chats are safe on this phone.</Txt>
        <Txt size="xs" color="#6B7399" style={{ textAlign: 'center' }} numberOfLines={3}>{err.message}</Txt>
        <Pressable onPress={() => this.setState({ error: null })} style={{ marginTop: 10, backgroundColor: BRAND.violet, paddingHorizontal: 28, paddingVertical: 12, borderRadius: 14 }}>
          <Txt color="#fff" weight="700">Restart</Txt>
        </Pressable>
        <Pressable onPress={() => void shareCrash({ at: new Date().toISOString(), message: err.message, stack: err.stack, version: APP_CONFIG.appVersion, where: 'render' })} style={{ paddingVertical: 10 }}>
          <Txt color="#9AA3C7" weight="600">Share crash report</Txt>
        </Pressable>
      </View>
    )
  }
}
