import { AppState } from 'react-native'
import { create } from 'zustand'
import type { PanelRequest } from '../panelModel'

/**
 * The floating "Hey Exi" panel (tester rows 88/89): open / minimised state, and the request that opened
 * it. The panel itself is <ExiPanelHost/>, mounted once at the app root; anything can open it.
 */
interface PanelState {
  open: boolean
  minimised: boolean
  request: PanelRequest | null
  hostMounted: number
}
export const useExiPanel = create<PanelState>(() => ({ open: false, minimised: false, request: null, hostMounted: 0 }))

/** Is the panel host mounted (so the panel can show)? Otherwise callers keep their old behaviour. */
export function exiPanelAvailable(): boolean { return useExiPanel.getState().hostMounted > 0 }

let lastActiveAt = 0
let lastState = AppState.currentState
try {
  AppState.addEventListener('change', (st) => { if (st === 'active' && lastState !== 'active') lastActiveAt = Date.now(); lastState = st })
} catch { /* tests / no RN */ }
/** Did the app come forward just now (the wake word brought it from the background)? */
export function cameFromBackground(withinMs = 2500): boolean {
  return lastState !== 'active' || Date.now() - lastActiveAt < withinMs
}

export function openExiPanel(req: Omit<PanelRequest, 't'> & { t?: number }): boolean {
  if (!exiPanelAvailable()) return false
  useExiPanel.setState({ open: true, minimised: false, request: { ...req, t: req.t || Date.now() + Math.random() } })
  return true
}
export function minimiseExiPanel(): void { useExiPanel.setState({ minimised: true }) }
export function expandExiPanel(): void { useExiPanel.setState({ minimised: false }) }
export function closeExiPanel(): void { useExiPanel.setState({ open: false, minimised: false, request: null }) }
