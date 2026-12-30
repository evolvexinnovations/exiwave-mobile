import { useEffect, useRef } from 'react'
import { AppState, Platform } from 'react-native'
import { usePathname, useRouter } from 'expo-router'
import { normalizeShare, setPendingShare, type IncomingShare } from './shareModel'
import { businessesOnNow } from '../appFeatures/appFeatures'

/**
 * Files / text another app shares to ExiWave (Android share sheet). The native getter lives in modules/exi-calls
 * (ShareIntent.kt, `takeSharedItems`); older installed builds without it simply never report a share.
 */
type ShareNative = { takeSharedItems?: () => Promise<unknown> }
let native: ShareNative | null = null
if (Platform.OS === 'android') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    native = (require('expo-modules-core') as typeof import('expo-modules-core')).requireNativeModule<ShareNative>('ExiCalls')
  } catch { native = null }
}

export async function takeIncomingShare(): Promise<IncomingShare | null> {
  if (!native || typeof native.takeSharedItems !== 'function') return null
  try { return normalizeShare(await native.takeSharedItems()) } catch { return null }
}

/**
 * While signed in: check for a share at start and every time the app comes back to the front (a share from
 * another app resumes ExiWave), then open the "Share to…" screen (pick chats).
 */
export function useIncomingShare() {
  const router = useRouter()
  const pathname = usePathname()
  const where = useRef(pathname)
  useEffect(() => { where.current = pathname }, [pathname])
  useEffect(() => {
    let alive = true
    const check = () => {
      void takeIncomingShare().then((s) => {
        if (!alive || !s) return
        setPendingShare(s)
        // "ExiConnect" in the share sheet: pick the business to send it to (tester row 58).
        // 13 Dec: while businesses are switched off, "ExiConnect" shares go to the normal "Share to…" screen.
        if (s.target === 'connect' && businessesOnNow()) {
          if (!(where.current ?? '').startsWith('/businesses')) router.push({ pathname: '/businesses', params: { share: '1' } })
          return
        }
        // Already on "Share to…": it shows the new share itself (it listens to the pending share).
        if (!(where.current ?? '').startsWith('/share')) router.push('/share' as never)
      })
    }
    check()
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') check() })
    return () => { alive = false; sub.remove() }
  }, [router])
}
