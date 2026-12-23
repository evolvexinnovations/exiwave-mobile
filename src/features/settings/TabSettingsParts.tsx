import { Children, type ReactNode } from 'react'
import { View } from 'react-native'
import { Card } from '../../ui/components'
import { InsetDivider } from '../notifications/NotifParts'

/** A card of rows with the indented dividers used across Settings (22 Dec: Status / Groups / Circle settings). */
export function RowCard({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children)
  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      {rows.map((r, i) => <View key={i}>{i > 0 && <InsetDivider />}{r}</View>)}
    </Card>
  )
}
