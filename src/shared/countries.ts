/**
 * Country dial codes for the phone-number picker. ISO-3166 alpha-2 → name, calling code, flag,
 * typical national-number length (for light validation). Covers every country/territory with its
 * own code; NANP members share +1.
 */
export type Country = { iso: string; name: string; dial: string; len?: number[] }

export const COUNTRIES: Country[] = [
  { iso: 'IN', name: 'India', dial: '91', len: [10] },
  { iso: 'US', name: 'United States', dial: '1', len: [10] },
  { iso: 'GB', name: 'United Kingdom', dial: '44', len: [10] },
  { iso: 'AE', name: 'United Arab Emirates', dial: '971', len: [9] },
  { iso: 'SA', name: 'Saudi Arabia', dial: '966', len: [9] },
  { iso: 'SG', name: 'Singapore', dial: '65', len: [8] },
  { iso: 'MY', name: 'Malaysia', dial: '60', len: [9, 10] },
  { iso: 'AU', name: 'Australia', dial: '61', len: [9] },
  { iso: 'CA', name: 'Canada', dial: '1', len: [10] },
  { iso: 'QA', name: 'Qatar', dial: '974', len: [8] },
  { iso: 'KW', name: 'Kuwait', dial: '965', len: [8] },
  { iso: 'OM', name: 'Oman', dial: '968', len: [8] },
  { iso: 'BH', name: 'Bahrain', dial: '973', len: [8] },
  { iso: 'LK', name: 'Sri Lanka', dial: '94', len: [9] },
  { iso: 'NP', name: 'Nepal', dial: '977', len: [10] },
  { iso: 'BD', name: 'Bangladesh', dial: '880', len: [10] },
  { iso: 'PK', name: 'Pakistan', dial: '92', len: [10] },
  { iso: 'DE', name: 'Germany', dial: '49' },
  { iso: 'FR', name: 'France', dial: '33', len: [9] },
  { iso: 'IT', name: 'Italy', dial: '39' },
  { iso: 'ES', name: 'Spain', dial: '34', len: [9] },
  { iso: 'NL', name: 'Netherlands', dial: '31', len: [9] },
  { iso: 'IE', name: 'Ireland', dial: '353', len: [9] },
  { iso: 'CH', name: 'Switzerland', dial: '41', len: [9] },
  { iso: 'SE', name: 'Sweden', dial: '46' },
  { iso: 'NO', name: 'Norway', dial: '47', len: [8] },
  { iso: 'DK', name: 'Denmark', dial: '45', len: [8] },
  { iso: 'FI', name: 'Finland', dial: '358' },
  { iso: 'PL', name: 'Poland', dial: '48', len: [9] },
  { iso: 'PT', name: 'Portugal', dial: '351', len: [9] },
  { iso: 'BE', name: 'Belgium', dial: '32', len: [9] },
  { iso: 'AT', name: 'Austria', dial: '43' },
  { iso: 'GR', name: 'Greece', dial: '30', len: [10] },
  { iso: 'TR', name: 'Türkiye', dial: '90', len: [10] },
  { iso: 'RU', name: 'Russia', dial: '7', len: [10] },
  { iso: 'UA', name: 'Ukraine', dial: '380', len: [9] },
  { iso: 'JP', name: 'Japan', dial: '81', len: [10] },
  { iso: 'KR', name: 'South Korea', dial: '82', len: [9, 10] },
  { iso: 'CN', name: 'China', dial: '86', len: [11] },
  { iso: 'HK', name: 'Hong Kong', dial: '852', len: [8] },
  { iso: 'TW', name: 'Taiwan', dial: '886', len: [9] },
  { iso: 'TH', name: 'Thailand', dial: '66', len: [9] },
  { iso: 'VN', name: 'Vietnam', dial: '84', len: [9] },
  { iso: 'ID', name: 'Indonesia', dial: '62' },
  { iso: 'PH', name: 'Philippines', dial: '63', len: [10] },
  { iso: 'NZ', name: 'New Zealand', dial: '64' },
  { iso: 'ZA', name: 'South Africa', dial: '27', len: [9] },
  { iso: 'NG', name: 'Nigeria', dial: '234', len: [10] },
  { iso: 'KE', name: 'Kenya', dial: '254', len: [9] },
  { iso: 'EG', name: 'Egypt', dial: '20', len: [10] },
  { iso: 'MA', name: 'Morocco', dial: '212', len: [9] },
  { iso: 'GH', name: 'Ghana', dial: '233', len: [9] },
  { iso: 'TZ', name: 'Tanzania', dial: '255', len: [9] },
  { iso: 'ET', name: 'Ethiopia', dial: '251', len: [9] },
  { iso: 'UG', name: 'Uganda', dial: '256', len: [9] },
  { iso: 'BR', name: 'Brazil', dial: '55', len: [10, 11] },
  { iso: 'MX', name: 'Mexico', dial: '52', len: [10] },
  { iso: 'AR', name: 'Argentina', dial: '54' },
  { iso: 'CL', name: 'Chile', dial: '56', len: [9] },
  { iso: 'CO', name: 'Colombia', dial: '57', len: [10] },
  { iso: 'PE', name: 'Peru', dial: '51', len: [9] },
  { iso: 'IL', name: 'Israel', dial: '972', len: [9] },
  { iso: 'JO', name: 'Jordan', dial: '962', len: [9] },
  { iso: 'LB', name: 'Lebanon', dial: '961' },
  { iso: 'IQ', name: 'Iraq', dial: '964', len: [10] },
  { iso: 'IR', name: 'Iran', dial: '98', len: [10] },
  { iso: 'AF', name: 'Afghanistan', dial: '93', len: [9] },
  { iso: 'MV', name: 'Maldives', dial: '960', len: [7] },
  { iso: 'BT', name: 'Bhutan', dial: '975', len: [8] },
  { iso: 'MM', name: 'Myanmar', dial: '95' },
  { iso: 'KH', name: 'Cambodia', dial: '855' },
  { iso: 'LA', name: 'Laos', dial: '856' },
  { iso: 'MN', name: 'Mongolia', dial: '976', len: [8] },
  { iso: 'KZ', name: 'Kazakhstan', dial: '7', len: [10] },
  { iso: 'UZ', name: 'Uzbekistan', dial: '998', len: [9] },
  { iso: 'CZ', name: 'Czechia', dial: '420', len: [9] },
  { iso: 'HU', name: 'Hungary', dial: '36', len: [9] },
  { iso: 'RO', name: 'Romania', dial: '40', len: [9] },
  { iso: 'BG', name: 'Bulgaria', dial: '359' },
  { iso: 'RS', name: 'Serbia', dial: '381' },
  { iso: 'HR', name: 'Croatia', dial: '385' },
  { iso: 'SK', name: 'Slovakia', dial: '421', len: [9] },
  { iso: 'SI', name: 'Slovenia', dial: '386', len: [8] },
  { iso: 'LT', name: 'Lithuania', dial: '370', len: [8] },
  { iso: 'LV', name: 'Latvia', dial: '371', len: [8] },
  { iso: 'EE', name: 'Estonia', dial: '372' },
  { iso: 'IS', name: 'Iceland', dial: '354', len: [7] },
  { iso: 'LU', name: 'Luxembourg', dial: '352' },
  { iso: 'MT', name: 'Malta', dial: '356', len: [8] },
  { iso: 'CY', name: 'Cyprus', dial: '357', len: [8] },
  { iso: 'GE', name: 'Georgia', dial: '995', len: [9] },
  { iso: 'AM', name: 'Armenia', dial: '374', len: [8] },
  { iso: 'AZ', name: 'Azerbaijan', dial: '994', len: [9] },
  { iso: 'DZ', name: 'Algeria', dial: '213', len: [9] },
  { iso: 'TN', name: 'Tunisia', dial: '216', len: [8] },
  { iso: 'SN', name: 'Senegal', dial: '221', len: [9] },
  { iso: 'CI', name: "Côte d'Ivoire", dial: '225', len: [10] },
  { iso: 'CM', name: 'Cameroon', dial: '237', len: [9] },
  { iso: 'ZW', name: 'Zimbabwe', dial: '263', len: [9] },
  { iso: 'ZM', name: 'Zambia', dial: '260', len: [9] },
  { iso: 'MZ', name: 'Mozambique', dial: '258', len: [9] },
  { iso: 'RW', name: 'Rwanda', dial: '250', len: [9] },
  { iso: 'MU', name: 'Mauritius', dial: '230', len: [8] },
  { iso: 'FJ', name: 'Fiji', dial: '679', len: [7] },
  { iso: 'PG', name: 'Papua New Guinea', dial: '675' },
  { iso: 'JM', name: 'Jamaica', dial: '1', len: [10] },
  { iso: 'TT', name: 'Trinidad and Tobago', dial: '1', len: [10] },
  { iso: 'VE', name: 'Venezuela', dial: '58', len: [10] },
  { iso: 'EC', name: 'Ecuador', dial: '593', len: [9] },
  { iso: 'BO', name: 'Bolivia', dial: '591', len: [8] },
  { iso: 'UY', name: 'Uruguay', dial: '598', len: [8] },
  { iso: 'PY', name: 'Paraguay', dial: '595', len: [9] },
  { iso: 'CR', name: 'Costa Rica', dial: '506', len: [8] },
  { iso: 'PA', name: 'Panama', dial: '507', len: [8] },
  { iso: 'GT', name: 'Guatemala', dial: '502', len: [8] },
  { iso: 'DO', name: 'Dominican Republic', dial: '1', len: [10] },
  { iso: 'CU', name: 'Cuba', dial: '53', len: [8] }
]

/** Regional-indicator flag emoji from an ISO code. */
export function flagOf(iso: string): string {
  return iso.toUpperCase().replace(/./g, (c) => String.fromCodePoint(0x1f1e6 - 65 + c.charCodeAt(0)))
}

export function countryByIso(iso: string | null | undefined): Country | undefined {
  if (!iso) return undefined
  return COUNTRIES.find((c) => c.iso === iso.toUpperCase())
}

/** Longest-prefix match of a +E.164 number to a country (e.g. +919… → IN, +1… → US). */
export function countryOfE164(e164: string): Country | undefined {
  const digits = e164.replace(/\D/g, '')
  let best: Country | undefined
  for (const c of COUNTRIES) if (digits.startsWith(c.dial) && (!best || c.dial.length > best.dial.length)) best = c
  return best
}

/** A few time zones that name one country (the phone's clock zone is set by the network, so it's where you are). */
const ZONE_COUNTRY: Record<string, string> = {
  'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Dubai': 'AE', 'Asia/Riyadh': 'SA', 'Asia/Qatar': 'QA', 'Asia/Kuwait': 'KW',
  'Asia/Muscat': 'OM', 'Asia/Bahrain': 'BH', 'Asia/Singapore': 'SG', 'Asia/Kuala_Lumpur': 'MY', 'Asia/Dhaka': 'BD', 'Asia/Karachi': 'PK',
  'Asia/Colombo': 'LK', 'Asia/Kathmandu': 'NP', 'Asia/Katmandu': 'NP', 'Europe/London': 'GB', 'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU',
  'Pacific/Auckland': 'NZ', 'Africa/Nairobi': 'KE', 'Africa/Lagos': 'NG', 'Africa/Johannesburg': 'ZA', 'Asia/Tokyo': 'JP', 'Asia/Shanghai': 'CN'
}

/**
 * Pure: the country to preselect. 18 Dec (owner: after a reinstall it showed 🇺🇸 +1 in India): the language
 * setting's region came first, and many phones in India use "English (United States)". Now: the SIM / mobile
 * network's country, then the time zone, then the language region, then India.
 */
export function pickCountryIso(s: { sim?: string | null; timeZone?: string | null; localeRegion?: string | null }): string {
  const ok = (iso?: string | null) => (iso && countryByIso(iso) ? iso.toUpperCase() : null)
  return ok(s.sim) ?? ok(s.timeZone ? ZONE_COUNTRY[s.timeZone] : null) ?? ok(s.localeRegion) ?? 'IN'
}

/** Device country (SIM → time zone → language region), falling back to India. */
export function detectCountry(): Country {
  let sim: string | null = null, timeZone: string | null = null, localeRegion: string | null = null
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const calls = require('../../modules/exi-calls') as { ExiCalls: { simCountry?: () => string } }
    sim = calls.ExiCalls.simCountry?.() || null
  } catch { /* older build / not Android */ }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loc = require('expo-localization') as { getLocales?: () => { regionCode?: string | null }[]; getCalendars?: () => { timeZone?: string | null }[] }
    localeRegion = loc.getLocales?.()[0]?.regionCode ?? null
    timeZone = loc.getCalendars?.()[0]?.timeZone ?? null
  } catch { /* module absent */ }
  try { timeZone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? null } catch { /* ignore */ }
  if (!localeRegion) { try { localeRegion = Intl.DateTimeFormat().resolvedOptions().locale.split('-')[1] ?? null } catch { /* ignore */ } }
  return countryByIso(pickCountryIso({ sim, timeZone, localeRegion })) ?? COUNTRIES[0]
}

/** Compose +<dial><national>, stripping trunk zeros and a repeated country code typed by the user. */
export function composeE164(country: Country, national: string): string {
  let d = national.replace(/\D/g, '')
  if (national.trim().startsWith('+')) return `+${d}`
  d = d.replace(/^0+/, '')
  // Strip a repeated country code only when the digits are too long to be a national number —
  // otherwise a real number that merely starts with the dial digits (India 91xxxxxxxx) would be mangled.
  const maxNational = country.len?.length ? Math.max(...country.len) : 12
  if (d.startsWith(country.dial) && d.length > maxNational && d.length - country.dial.length >= 6) d = d.slice(country.dial.length)
  return d ? `+${country.dial}${d}` : ''
}

/** Light validity check: digit count fits the country (or 7–15 when unknown). */
export function plausible(country: Country, e164: string): boolean {
  const n = e164.replace(/\D/g, '').slice(country.dial.length)
  if (country.len?.length) return country.len.includes(n.length)
  return n.length >= 7 && n.length <= 12
}
