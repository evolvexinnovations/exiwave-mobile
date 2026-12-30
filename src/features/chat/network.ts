import * as Network from 'expo-network'

let cached: { at: number; v: 'wifi' | 'cellular' | 'unknown' } | null = null

/** Current connection kind, cached for 10 s (asked for every bubble that appears). */
export async function currentNetwork(): Promise<'wifi' | 'cellular' | 'unknown'> {
  if (cached && Date.now() - cached.at < 10_000) return cached.v
  let v: 'wifi' | 'cellular' | 'unknown' = 'unknown'
  try {
    const s = await Network.getNetworkStateAsync()
    v = s.type === Network.NetworkStateType.WIFI || s.type === Network.NetworkStateType.ETHERNET ? 'wifi'
      : s.type === Network.NetworkStateType.CELLULAR ? 'cellular' : 'unknown'
  } catch { v = 'unknown' }
  cached = { at: Date.now(), v }
  return v
}
