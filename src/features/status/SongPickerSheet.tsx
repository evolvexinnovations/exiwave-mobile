import { useState } from 'react'
import { View, Modal, Pressable, Alert } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as DocumentPicker from 'expo-document-picker'
import * as FS from 'expo-file-system/legacy'
import { Txt } from '../../ui/components'
import { useREditorT } from '../../core/i18n/extra/r1123Editor'
import { useStatusVoice1215T } from '../../core/i18n/extra/statusVoice1215'
import { musicApi, type MusicTrack } from '../../modules/music'
import { SongLibrary } from './SongLibrary'

/** Download a library song to the cache once (re-used after that). */
export async function downloadTrack(track: MusicTrack): Promise<string> {
  const ext = (/\.([a-z0-9]{2,4})(?:\?|$)/i.exec(track.audioUrl)?.[1] ?? 'mp3').toLowerCase()
  const dest = `${FS.cacheDirectory}song-${track.id}.${ext}`
  const info = await FS.getInfoAsync(dest)
  const uri = info.exists ? dest : (await FS.downloadAsync(track.audioUrl, dest)).uri
  void musicApi.used(track.id).catch(() => {})
  return uri
}

/**
 * 23 Dec (owner: "music was navigating to local folder but it should play songs like WhatsApp"): the photo / video
 * editor's Music button opens the in-app song library — search, categories, ▶ preview on each song — instead of the
 * phone's files. "From phone" is still there at the bottom of the library for your own songs.
 */
export function SongPickerSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (song: { uri: string; name: string }) => void }) {
  const tr = useREditorT()
  const sv = useStatusVoice1215T()
  const insets = useSafeAreaInsets()
  const [busy, setBusy] = useState<string | null>(null)
  async function fromLibrary(t: MusicTrack) {
    if (busy) return
    setBusy(t.id)
    try { onPick({ uri: await downloadTrack(t), name: `${t.title} · ${t.artist}` }) } catch { Alert.alert(tr('red.music.failed')) } finally { setBusy(null) }
  }
  async function fromPhone() {
    try {
      const r = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true })
      if (r.canceled || !r.assets?.[0]) return
      const a = r.assets[0]
      onPick({ uri: a.uri, name: (a.name ?? '').replace(/\.[a-z0-9]+$/i, '') || tr('red.music') })
    } catch { /* closed */ }
  }
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('red.cancel')} />
      <View style={{ height: '82%', backgroundColor: '#14161F', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, paddingBottom: insets.bottom + 16, gap: 14 }}>
        <Txt weight="800" size="lg" color="#fff">{sv('sl15.title')}</Txt>
        {visible && <SongLibrary onPick={(t) => { void fromLibrary(t) }} onFromPhone={() => { void fromPhone() }} busyId={busy} />}
      </View>
    </Modal>
  )
}
