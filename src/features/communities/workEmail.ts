/** Quick on-phone pre-check (the server has the full rules): personal mailboxes can't verify an organization. */
const FREE = new Set(['gmail.com', 'googlemail.com', 'ymail.com', 'rocketmail.com', 'icloud.com', 'me.com', 'mac.com', 'msn.com', 'aol.com', 'proton.me', 'protonmail.com',
  'pm.me', 'zoho.com', 'zohomail.com', 'zohomail.in', 'gmx.com', 'mail.com', 'yandex.com', 'rediffmail.com', 'rediff.com', 'mailinator.com', 'yopmail.com'])
export function isPersonalEmail(email: string): boolean {
  const d = (email.trim().toLowerCase().split('@')[1] ?? '')
  return FREE.has(d) || /^(yahoo|hotmail|outlook|live|aol|gmx|yandex)\.[a-z.]{2,8}$/.test(d)
}
