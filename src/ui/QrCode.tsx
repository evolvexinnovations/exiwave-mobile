import { useMemo, type Ref } from 'react'
import Svg, { Path, Rect } from 'react-native-svg'
import makeQr from 'qrcode-generator'

/** A QR code drawn with SVG (pure JS encoder, no native module). */
/** `svgRef`: the drawn Svg, e.g. to turn the code into a PNG with `toDataURL` (Invite a friend → Send QR code). */
export function QrCode({ value, size = 200, color = '#000', background = '#fff', svgRef }: { value: string; size?: number; color?: string; background?: string; svgRef?: Ref<Svg> }) {
  const { path, n } = useMemo(() => {
    const qr = makeQr(0, 'M')
    qr.addData(value)
    qr.make()
    const count = qr.getModuleCount()
    let d = ''
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`
    return { path: d, n: count + 4 }
  }, [value])
  return (
    <Svg ref={svgRef} width={size} height={size} viewBox={`0 0 ${n} ${n}`} accessibilityRole="image">
      <Rect x={0} y={0} width={n} height={n} fill={background} />
      <Path d={path} fill={color} />
    </Svg>
  )
}
