import { View } from 'react-native'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'

/** 28 Dec (owner's picture): "Clear chat" is a broom with sparkles, not a bin. */
export function BroomIcon({ size = 20, color }: { size?: number; color: string }) {
  return (
    <View style={{ width: size + 4, height: size + 2 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <MaterialCommunityIcons name="broom" size={size} color={color} style={{ position: 'absolute', left: 0, bottom: 0 }} />
      <Ionicons name="sparkles" size={Math.round(size * 0.5)} color={color} style={{ position: 'absolute', right: 0, top: 0 }} />
    </View>
  )
}
