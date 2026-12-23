// The background push task must be defined before the app starts, so Android can run it when
// ExiWave is closed (delivered ticks, catch-up sync). Then the normal expo-router entry.
import './src/core/push/backgroundSync'
import 'expo-router/entry'
