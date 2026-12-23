/**
 * 5 Dec: "Your keys on the server (this device)". The key-bundle lookup for my own account leaves out the calling
 * device by design (it lists my OTHER devices), so this device's state comes from the device list instead:
 * keyVersion goes up by one on every publish, so > 0 means this device's public keys are on the server.
 */
export function selfPublished(list: { id: string; current: boolean; keyVersion: number }[] | null, deviceId: string | null | undefined): boolean | null {
  if (!list) return null
  const me = list.find((d) => d.current) ?? list.find((d) => d.id === deviceId)
  return me ? me.keyVersion > 0 : null
}

