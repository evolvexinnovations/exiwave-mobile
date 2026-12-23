import { View, Text } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { Orb } from './Orb'
import { EXI } from './exiTheme'

/** 12 Dec (owner): the compact "Get more done with Exi" banner at the top of an empty conversation. */
export function ExiHero({ title, body, greeting }: { title: string; body: string; greeting?: string }) {
  return (
    <View style={{ borderRadius: EXI.radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: EXI.border }}>
      <LinearGradient colors={EXI.heroGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingLeft: 16, paddingRight: 10, gap: 10 }}>
        <View style={{ flex: 1, gap: 4 }}>
          {!!greeting && <Text numberOfLines={1} style={{ color: EXI.electric, fontSize: 12, fontWeight: '700', letterSpacing: 0.3 }}>{greeting}</Text>}
          <Text style={{ color: EXI.text, fontSize: 19, fontWeight: '800', letterSpacing: -0.3 }}>{title}</Text>
          <Text style={{ color: EXI.muted, fontSize: 13, lineHeight: 18 }}>{body}</Text>
        </View>
        <View importantForAccessibility="no-hide-descendants" style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }}>
          <Orb size={58} />
        </View>
      </LinearGradient>
    </View>
  )
}
