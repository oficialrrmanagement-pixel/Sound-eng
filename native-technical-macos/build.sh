#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build
xcrun swiftc -swift-version 5 -parse-as-library CalendarBridgeCore.swift BridgeTests.swift -o build/bridge-tests
build/bridge-tests
node test-native-calendar.cjs
APP="build/Team Duck Technical.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp Info.plist "$APP/Contents/Info.plist"
cp native-calendar.js "$APP/Contents/Resources/native-calendar.js"
plutil -lint "$APP/Contents/Info.plist"
ICON=build/TeamDuckTechnical.iconset
mkdir -p "$ICON"
for SIZE in 16 32 128 256 512; do
  sips -z "$SIZE" "$SIZE" ../technical-icon-512.png --out "$ICON/icon_${SIZE}x${SIZE}.png" >/dev/null
  S2=$((SIZE*2))
  sips -z "$S2" "$S2" ../technical-icon-512.png --out "$ICON/icon_${SIZE}x${SIZE}@2x.png" >/dev/null
done
iconutil -c icns "$ICON" -o "$APP/Contents/Resources/TeamDuckTechnical.icns"
SDK="$(xcrun --sdk macosx --show-sdk-path)"
for ARCH in arm64 x86_64; do
  xcrun swiftc -swift-version 5 -sdk "$SDK" -target "$ARCH-apple-macos13.0" -parse-as-library CalendarBridgeCore.swift CalendarBridgeApp.swift TeamDuckTechnicalApp.swift -o "build/TeamDuckTechnical-$ARCH"
done
lipo -create build/TeamDuckTechnical-arm64 build/TeamDuckTechnical-x86_64 -output "$APP/Contents/MacOS/TeamDuckTechnical"
codesign --force --sign - --timestamp=none "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"
lipo -info "$APP/Contents/MacOS/TeamDuckTechnical"
# Launch the real executable briefly on the macOS CI runner. No account is
# signed in and EventKit permissions are not requested before user action.
"$APP/Contents/MacOS/TeamDuckTechnical" >build/launch.log 2>&1 &
APP_PID=$!
sleep 8
if ! kill -0 "$APP_PID" 2>/dev/null; then
  cat build/launch.log
  echo "App exited during launch smoke test" >&2
  exit 1
fi
kill "$APP_PID" 2>/dev/null || true
wait "$APP_PID" 2>/dev/null || true
echo "PASS: native application remained running on macOS"
DMG_ROOT="build/dmg-root"
mkdir -p "$DMG_ROOT"
ditto "$APP" "$DMG_ROOT/Team Duck Technical.app"
ln -sfn /Applications "$DMG_ROOT/Applications"
hdiutil create -volname "Team Duck Technical" -srcfolder "$DMG_ROOT" -ov -format UDZO "build/Team-Duck-Technical-1.0.0-macOS-beta.dmg"
hdiutil verify "build/Team-Duck-Technical-1.0.0-macOS-beta.dmg"
ditto -c -k --sequesterRsrc --keepParent "$APP" "build/Team-Duck-Technical-1.0.0-macOS-beta.zip"
