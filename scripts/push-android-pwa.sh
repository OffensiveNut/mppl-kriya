#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APK_PATH="$APP_DIR/dist/KriyaEkspor.apk"
DEMO_DIR="$APP_DIR/demo-files"

if [[ ! -f "$APK_PATH" ]]; then
  echo "APK not found; building first..."
  bash "$APP_DIR/scripts/build-android-apk.sh"
fi

echo "=== Checking ADB device ==="
adb devices -l

echo "=== Configuring USB port reverse (3001 -> prod PWA, 3000 -> dev) ==="
adb reverse tcp:3001 tcp:3001
adb reverse tcp:3000 tcp:3000
adb reverse --list

echo "=== Installing KriyaEkspor.apk ==="
adb install -r "$APK_PATH"

if [[ -d "$DEMO_DIR" ]]; then
  echo "=== Pushing demo files to /sdcard/Download/KriyaEkspor-Demo/ ==="
  adb shell mkdir -p /sdcard/Download/KriyaEkspor-Demo
  for f in "$DEMO_DIR"/*; do
    [[ -f "$f" ]] || continue
    base="$(basename "$f")"
    [[ "$base" == "README.md" ]] && continue
    adb push "$f" "/sdcard/Download/KriyaEkspor-Demo/$base" >/dev/null
    adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file:///sdcard/Download/KriyaEkspor-Demo/$base" >/dev/null 2>&1 || true
  done
  adb shell ls -lh /sdcard/Download/KriyaEkspor-Demo/
fi

echo "=== Launching KriyaEkspor on phone ==="
adb shell am force-stop id.kriyaekspor.app || true
adb shell am start -n id.kriyaekspor.app/.MainActivity
echo "DONE! KriyaEkspor PWA is installed and launched on your phone."
