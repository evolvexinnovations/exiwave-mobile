// 23 Dec: pure helpers for channel Status (tested without react-native).

/** Pure: "2,346 views". */
export function viewsLabel(n: number, one: string, many: string): string {
  return n === 1 ? one : many.replace('{n}', n.toLocaleString('en-IN'))
}
