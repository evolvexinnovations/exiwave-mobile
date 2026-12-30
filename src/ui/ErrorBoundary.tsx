import React from 'react'
import { ScrollView, View, Text } from 'react-native'

type Props = { children: React.ReactNode }
type State = { error: Error | null; stack: string | null }

/** Catches JS render/lifecycle errors anywhere below and shows them on screen instead of
 * letting the app hard-close. Uses raw RN primitives so the fallback can't itself fail. */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, stack: null }
  static getDerivedStateFromError(error: Error): Partial<State> { return { error } }
  componentDidCatch(error: Error, info: { componentStack?: string }) {
    this.setState({ stack: `${error?.stack || ''}\n\n--- component stack ---${info?.componentStack || ''}` })
  }
  render() {
    if (this.state.error) {
      return (
        <View style={{ flex: 1, backgroundColor: '#0b1220', paddingTop: 56, paddingHorizontal: 16 }}>
          <Text style={{ color: '#ff6b6b', fontSize: 18, fontWeight: '800' }}>ExiWave hit an error</Text>
          <Text selectable style={{ color: '#ffd0d0', fontSize: 14, marginTop: 8 }}>
            {String(this.state.error?.message || this.state.error)}
          </Text>
          <ScrollView style={{ marginTop: 12, flex: 1 }}>
            <Text selectable style={{ color: '#9fb0c0', fontSize: 11 }}>{this.state.stack}</Text>
          </ScrollView>
        </View>
      )
    }
    return this.props.children as React.ReactElement
  }
}
