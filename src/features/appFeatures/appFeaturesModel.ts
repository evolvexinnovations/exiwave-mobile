/**
 * Businesses show in the app only when the server says the "Businesses in the app" switch is on (13 Dec, owner:
 * not launched yet, so it's off and nothing about businesses shows - not even in the search bar). Unknown (still
 * loading, offline, an older server) counts as off.
 */
export function businessesOn(features: Record<string, boolean> | undefined | null): boolean {
  return features?.BUSINESSES === true
}
