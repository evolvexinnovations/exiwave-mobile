import React from 'react'
import { Modal as RNModal, Platform, View, type ModalProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from './theme'

/**
 * 23 Dec (phone test: "New circle" title under the status bar). On Android 15+ every app is edge-to-edge, and a
 * full-screen sheet (presentationStyle "pageSheet", which Android shows full screen) drew its header under the
 * clock and icons. Drop-in for react-native's Modal: full-screen sheets on Android get the status-bar space on top;
 * every other modal (transparent pop-ups, iOS sheets) is passed through untouched.
 */
export function Modal(props: ModalProps) {
  const insets = useSafeAreaInsets()
  const t = useTheme()
  const sheet = Platform.OS === 'android' && props.presentationStyle === 'pageSheet' && !props.transparent
  if (!sheet) return <RNModal {...props} />
  return (
    <RNModal {...props} statusBarTranslucent>
      <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: t.colors.bg }}>{props.children}</View>
    </RNModal>
  )
}
