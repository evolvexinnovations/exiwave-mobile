import type { SpKey } from '../../core/i18n/extra/space1223'
import type { AutoDl, SpaceTone, GroupPrefs, CirclePrefs, ChannelPrefs } from './spaceModel'

/** 23 Dec: the label shown as a row's current value on the settings pages. */
export const DL_LABEL: Record<AutoDl, SpKey> = { wifi: 'sp.dl.wifi', wifiMobile: 'sp.dl.wifiMobile', never: 'sp.dl.never' }
export const TONE_LABEL: Record<SpaceTone, SpKey> = { default: 'sp.tone.default', personal: 'sp.tone.personal', group: 'sp.tone.group', community: 'sp.tone.community', soft: 'sp.tone.soft', none: 'sp.tone.none' }
export const CIRCLE_VIEW: Record<CirclePrefs['view'], SpKey> = { mine: 'sp.ci.view.mine', all: 'sp.ci.view.all' }
export const CIRCLE_SORT: Record<CirclePrefs['sort'], SpKey> = { recent: 'sp.ci.sort.recent', az: 'sp.ci.sort.az' }
export const GROUP_VIEW: Record<GroupPrefs['view'], SpKey> = { all: 'sp.gr.view.all', unread: 'sp.gr.view.unread', favorites: 'sp.gr.view.favorites' }
export const GROUP_SORT: Record<GroupPrefs['sort'], SpKey> = { recent: 'sp.gr.sort.recent', newest: 'sp.gr.sort.newest', az: 'sp.gr.sort.az' }
export const CHANNEL_VIEW: Record<ChannelPrefs['view'], SpKey> = { following: 'sp.ch.view.following', find: 'sp.ch.view.find' }
export const CHANNEL_SORT: Record<ChannelPrefs['sort'], SpKey> = { updated: 'sp.ch.sort.updated', followers: 'sp.ch.sort.followers', az: 'sp.ch.sort.az' }
