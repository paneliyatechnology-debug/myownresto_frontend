#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
src=$PWD/packaging/desktop
cache=${ELECTRON_CACHE_DIR:-$HOME/.cache/myownresto}
mkdir -p "$cache" public/downloads
node "$src/check-routes.cjs"
VITE_API_URL="" npm run build
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -R "$src/app" "$work/"
node "$src/configure.mjs" "$work/app/server.json"
mkdir "$work/app/ui"
tar -C dist --exclude=downloads -cf - . | tar -C "$work/app/ui" -xf -
cd "$work"
node "$src/brand.mjs"
cp icon-512.png app/
runtime(){
  name=electron-v45.8.2-$1.zip
  if [[ ! -f "$cache/$name" ]];then
    curl -fLsS "https://github.com/electron/electron/releases/download/v45.8.2/$name" -o "$cache/$name.part"
    mv "$cache/$name.part" "$cache/$name"
  fi
  (cd "$cache";grep -F "*$name" "$src/checksums"|sha256sum -c -)
  unzip -q "$cache/$name" -d "$2"
}
install_ui(){
  rm "$1/default_app.asar"
  cp -R "$work/app" "$1/"
}
linux(){
  dir=deb/opt/myownresto
  mkdir -p deb/DEBIAN deb/usr/share/applications deb/usr/share/icons/hicolor/512x512/apps deb/opt
  runtime linux-x64 "$dir"
  install_ui "$dir/resources"
  mv "$dir/electron" "$dir/myownresto"
  chmod 4755 "$dir/chrome-sandbox"
  for size in 16 24 32 48 64 128 256 512; do
    install -Dm644 "icon-$size.png" "deb/usr/share/icons/hicolor/${size}x${size}/apps/myownresto.png"
  done
  cat > deb/DEBIAN/control <<CTRL
Package: myownresto
Version: 1.0.2
Architecture: amd64
Maintainer: MyOwnResto
Depends: libgtk-3-0, libnss3, libxss1, libxtst6, libgbm1, libasound2, libx11-xcb1, libatk-bridge2.0-0, libdrm2, libnotify4
Description: MyOwnResto desktop POS with offline billing
CTRL
  cat > deb/usr/share/applications/myownresto.desktop <<DESKTOP
[Desktop Entry]
Type=Application
Name=MyOwnResto
GenericName=Restaurant POS
Comment=Restaurant billing, orders and kitchen tickets
StartupWMClass=MyOwnResto
Keywords=POS;Billing;Restaurant;Kitchen;
Exec=/opt/myownresto/myownresto
Icon=myownresto
Terminal=false
Categories=Office;Finance;
DESKTOP
  dpkg-deb --root-owner-group -Zxz -z3 --build deb myownresto-amd64.deb
  cp myownresto-amd64.deb "$root/public/downloads/"
}
windows(){
  runtime win32-x64 win
  install_ui win/resources
  mv win/electron.exe win/MyOwnResto.exe
  node "$src/brand.mjs" win/MyOwnResto.exe
  cp "$src/install.nsi" .
  python3 - <<'PY' >delete-files.nsh
from pathlib import Path
for p in sorted(Path('win').rglob('*'),reverse=True):
    print(('RMDir' if p.is_dir() else 'Delete')+' "$INSTDIR\\'+str(p.relative_to('win')).replace('/','\\')+'"')
PY
  makensis -V2 install.nsi
  cp MyOwnResto-Setup.exe "$root/public/downloads/"
  node "$root/scripts/windows-checksum.mjs"
}
mac(){
  runtime "darwin-$1" "$2"
  cd "$2"
  mv Electron.app MyOwnResto.app
  dir=MyOwnResto.app/Contents
  install_ui "$dir/Resources"
  mv "$dir/MacOS/Electron" "$dir/MacOS/MyOwnResto"
  cp ../MyOwnResto.icns "$dir/Resources/MyOwnResto.icns"
  cp LICENSE LICENSES.chromium.html "$dir/Resources/"
  python3 - <<'PY'
import plistlib,pathlib
app=pathlib.Path('MyOwnResto.app/Contents')
for helper in app.glob('Frameworks/*.app'):
    plist=helper/'Contents/Info.plist'
    data=plistlib.loads(plist.read_bytes())
    data['CFBundleExecutable']=helper.stem
    data['CFBundleIdentifier']='com.myownresto.desktop.helper.'+helper.stem.split()[-1].strip('()').lower()
    plist.write_bytes(plistlib.dumps(data))
p=app/'Info.plist'
info=plistlib.loads(p.read_bytes())
info.update(CFBundleExecutable="MyOwnResto", CFBundleIconFile="MyOwnResto.icns",CFBundleIdentifier='com.myownresto.desktop', CFBundleDisplayName='MyOwnResto', CFBundleName='MyOwnResto',CFBundleShortVersionString="1.0.2",CFBundleVersion="3")
p.write_bytes(plistlib.dumps(info))
PY
  if command -v codesign >/dev/null; then codesign --deep --force --sign - MyOwnResto.app; else rcodesign sign MyOwnResto.app; fi
  zip -qry -3 "MyOwnResto-mac-$2.zip" MyOwnResto.app
  cp "MyOwnResto-mac-$2.zip" "$root/public/downloads/"
}
linux & l=$!
windows & w=$!
mac arm64 apple & a=$!
mac x64 intel & i=$!
failed=0
for pid in "$l" "$w" "$a" "$i";do wait "$pid" || failed=1;done
if [[ $failed == 0 ]]; then cp "$root"/public/downloads/* "$root/dist/downloads/"; fi
exit "$failed"
