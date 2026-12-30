/** Pure: mime + bytes of a `data:` URI (null when it isn't one). */
export function parseDataUri(uri: string | null | undefined): { mime: string; base64: string } | null {
  const m = /^data:([^;,]+);base64,(.+)$/.exec(uri ?? '')
  return m ? { mime: m[1], base64: m[2] } : null
}

