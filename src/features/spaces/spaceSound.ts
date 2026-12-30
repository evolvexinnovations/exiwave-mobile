import { notificationsApi } from '../../modules/notifications'
import { channelSpec } from '../contacts/contactNotifyModel'
import { ensureChannel } from '../contacts/contactNotify'
import { useSpacePrefs } from './spacePrefs'
import { spaceNotify, type Space } from './spaceModel'

const BASE_IDS = { direct: 'messages-v2', group: 'groups-v2' } as const
const LABEL: Record<Space, string> = { groups: 'Groups', circles: 'Circles', channels: 'Channels' }

/** The Android channel a space's notifications use (custom = made for the picked tone / vibration). */
export function spaceChannel(space: Space) {
  const n = spaceNotify(useSpacePrefs.getState()[space], space)
  return n ? channelSpec(n, 'group', BASE_IDS) : null
}

/**
 * 23 Dec: after Notification Sound / Vibration change — make the channel on this phone, then tell the server so
 * closed-app pushes for the space use it too. Returns false when the server couldn't be told (the phone's own
 * notifications still follow the setting).
 */
export async function applySpaceSound(space: Space): Promise<boolean> {
  const spec = spaceChannel(space)
  if (spec) await ensureChannel(spec, `${LABEL[space]} (custom)`)
  const key = space === 'groups' ? 'groupChannel' : space === 'circles' ? 'circleChannel' : 'channelChannel'
  try { await notificationsApi.update({ [key]: spec?.id ?? '' } as never); return true } catch { return false }
}

/** At start-up: a reinstalled / new phone makes the channels the saved settings need. */
export async function ensureSpaceChannels(): Promise<void> {
  for (const s of ['groups', 'circles', 'channels'] as const) {
    const spec = spaceChannel(s)
    if (spec) await ensureChannel(spec, `${LABEL[s]} (custom)`)
  }
}
