#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build
xcrun swiftc -swift-version 5 -parse-as-library CalendarBridgeCore.swift BridgeTests.swift -o build/bridge-tests
build/bridge-tests
APP="build/Team Duck Calendar Bridge.app"
mkdir -p "$APP/Contents/MacOS"
cp Info.plist "$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Contents/Info.plist"
SDK="$(xcrun --sdk macosx --show-sdk-path)"
for ARCH in arm64 x86_64; do
  xcrun swiftc -swift-version 5 -sdk "$SDK" -target "$ARCH-apple-macos13.0" -parse-as-library CalendarBridgeCore.swift CalendarBridgeApp.swift -o "build/TeamDuckCalendarBridge-$ARCH"
done
lipo -create build/TeamDuckCalendarBridge-arm64 build/TeamDuckCalendarBridge-x86_64 -output "$APP/Contents/MacOS/TeamDuckCalendarBridge"
codesign --force --sign - --timestamp=none "$APP"
codesign --verify --deep --strict --verbose=2 "$APP"
ditto -c -k --sequesterRsrc --keepParent "$APP" "build/Team-Duck-Calendar-Bridge-0.2-macOS-beta.zip"
