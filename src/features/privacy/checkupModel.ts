import type { R8Key } from '../../core/i18n/extra/round8more'

/**
 * Privacy checkup (WhatsApp): four guided cards, each with one-tap links to the screen that changes
 * the setting. Pure data (unit-tested: every link goes to a real route).
 */
export type CheckupLink = { label: R8Key; route: string; icon: string; /** what the row shows as its value */ value?: 'silence' | 'appLock' | 'twoStep' | 'addMe' | 'about' }
export type CheckupCard = { key: 'contact' | 'profile' | 'messages' | 'extra'; title: R8Key; hint: R8Key; icon: string; links: CheckupLink[]; note?: { title: R8Key; body: R8Key } }

export const CHECKUP_CARDS: CheckupCard[] = [
  {
    key: 'contact', title: 'r8.pc.contact', hint: 'r8.pc.contactHint', icon: 'people',
    links: [
      { label: 'r8.pc.addMe', route: '/privacy/visibility?kind=groups', icon: 'people-circle', value: 'addMe' },
      { label: 'r8.sil.silence', route: '/privacy/calls', icon: 'call', value: 'silence' }
    ]
  },
  {
    key: 'profile', title: 'r8.pc.profile', hint: 'r8.pc.profileHint', icon: 'person-circle',
    links: [
      { label: 'r8.pc.lastSeen', route: '/privacy/presence', icon: 'eye-outline' },
      { label: 'r8.pc.photo', route: '/privacy/profile-photo', icon: 'image' },
      { label: 'r8.pc.about', route: '/privacy/visibility?kind=about', icon: 'information-circle', value: 'about' }
    ]
  },
  {
    key: 'messages', title: 'r8.pc.messages', hint: 'r8.pc.messagesHint', icon: 'chatbubbles',
    links: [
      { label: 'r8.pc.timer', route: '/privacy/default-timer', icon: 'timer-outline' }
    ],
    note: { title: 'r8.pc.acp', body: 'r8.pc.acpBody' }
  },
  {
    key: 'extra', title: 'r8.pc.extra', hint: 'r8.pc.extraHint', icon: 'shield-checkmark',
    links: [
      { label: 'r8.al.title', route: '/privacy/app-lock', icon: 'finger-print', value: 'appLock' },
      { label: 'r8.pc.twoStep', route: '/settings/two-step', icon: 'key', value: 'twoStep' },
      { label: 'r8.pc.passkeys', route: '/settings/passkeys', icon: 'finger-print-outline' }
    ]
  }
]
