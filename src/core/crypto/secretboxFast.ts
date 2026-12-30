import { ExiCalls } from '../../../modules/exi-calls'
import { setSecretboxNative } from './secretboxCore'

/** Wires the app's native secretbox (NaclSecretbox.kt) into secretboxCore; see there. */
setSecretboxNative(() => ({ seal: ExiCalls.secretboxSeal, open: ExiCalls.secretboxOpen, sealFile: ExiCalls.secretboxSealFile, openFile: ExiCalls.secretboxOpenFile }))
export { secretboxAsync, secretboxOpenAsync, NATIVE_MIN_BYTES } from './secretboxCore'
