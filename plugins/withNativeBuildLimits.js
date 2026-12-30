// 4 Dec: the release build ran out of memory compiling C++ ("LLVM ERROR: out of memory"), because ninja starts
// one clang per CPU core and each needs 1–2 GB. Cap the app module's native compile at 2 parallel jobs (slower,
// but it finishes on an 8–16 GB PC). Only the build is affected; the APK is the same.
const { withAppBuildGradle } = require('expo/config-plugins')

const MARK = '// exiwave: native build limits'
const BLOCK = `
${MARK}
android {
    defaultConfig {
        externalNativeBuild {
            cmake {
                arguments "-DCMAKE_JOB_POOLS:STRING=compile=2;link=1", "-DCMAKE_JOB_POOL_COMPILE:STRING=compile", "-DCMAKE_JOB_POOL_LINK:STRING=link"
            }
        }
    }
}
`

/** Appends the limits once (pure, for tests). */
function addNativeBuildLimits(gradle) {
  if (gradle.includes(MARK)) return gradle
  return gradle.replace(/\s*$/, '\n') + BLOCK
}

module.exports = function withNativeBuildLimits(config) {
  return withAppBuildGradle(config, (c) => {
    if (c.modResults.language === 'groovy') c.modResults.contents = addNativeBuildLimits(c.modResults.contents)
    return c
  })
}
module.exports.addNativeBuildLimits = addNativeBuildLimits
