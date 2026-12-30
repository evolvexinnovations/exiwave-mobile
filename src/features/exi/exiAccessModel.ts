/**
 * 30 Dec (owner: "Exi is showing for all users — it is only for the random 200 … only for that 200 we have to display
 * Exi, not for all"): the server says in /assistant/allowances whether this person has Exi ("available": picked in the
 * beta draw, or one of the owner's numbers). Pure rules; tested.
 */
export type ExiAllowanceLike = { available?: boolean } | null | undefined

/** Show Exi (button, screen, "Hey Exi" panel): only once the server said yes. An older server without the field: yes. */
export function exiShown(data: ExiAllowanceLike): boolean {
  return !!data && data.available !== false
}

/** The server has said no: stop "Hey Exi" listening too. Unknown yet (still loading, offline): leave things as they are. */
export function exiDenied(data: ExiAllowanceLike): boolean {
  return !!data && data.available === false
}
