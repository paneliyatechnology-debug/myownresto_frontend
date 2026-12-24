#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export ANDROID_HOME=${ANDROID_HOME:-$HOME/Android/Sdk}
tools=$ANDROID_HOME/build-tools/36.0.0
keys=${POS_SIGNING_DIR:-$HOME/.config/myownresto/android}
gradle=${GRADLE_BIN:-$(command -v gradle || find "$HOME/.gradle/wrapper/dists/gradle-9.5.0-all" -name gradle -type f | head -1)}
node configure.mjs "${POS_FIREBASE_CONFIG:-$keys/google-services.json}"
if [[ ${1:-} != --reuse-ui ]];then
  (cd ../..;VITE_API_URL='' npm run build)
fi
mkdir -p generated/assets/ui ../../public/downloads
node -e "const fs=require('fs');fs.rmSync('generated/assets/ui',{recursive:true});fs.cpSync('../../dist','generated/assets/ui',{recursive:true,filter:p=>!p.split('/').includes('downloads')})"
"$gradle" assembleRelease --console=plain
out=${APK_OUTPUT:-../../public/downloads/MyOwnResto.apk}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
"$tools/zipalign" -f -p 4 build/outputs/apk/release/*-unsigned.apk "$tmp/aligned.apk"
"$tools/apksigner" sign --v4-signing-enabled false --ks "$keys/pos.p12" --ks-pass "file:$keys/password" --out "$tmp/release.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose "$tmp/release.apk"
install -m644 "$tmp/release.apk" "$out"
if [[ -z ${APK_OUTPUT:-} ]]; then cp "$out" ../../dist/downloads/; fi
