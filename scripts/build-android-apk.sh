#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_DIR="$APP_DIR/android-pwa"
BUILD_DIR="$ANDROID_DIR/build"
DIST_DIR="$APP_DIR/dist"

SDK_DIR="${ANDROID_LOCAL_SDK:-$HOME/Android/Sdk}"
BUILD_TOOLS="$SDK_DIR/build-tools/35.0.0"
ANDROID_JAR="$SDK_DIR/platforms/android-35/android.jar"

if [[ ! -x "$BUILD_TOOLS/aapt2" ]]; then
  echo "ERROR: Android build-tools 35.0.0 not found at $BUILD_TOOLS" >&2
  exit 1
fi
if [[ ! -f "$ANDROID_JAR" ]]; then
  echo "ERROR: android.jar not found at $ANDROID_JAR" >&2
  exit 1
fi

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/gen" "$BUILD_DIR/classes" "$BUILD_DIR/compiled" "$BUILD_DIR/dex" "$DIST_DIR"

# 1. Generate crisp Android mipmap launcher icons from public/icons/icon-512.png
python3 - "$APP_DIR/public/icons/icon-512.png" "$ANDROID_DIR/res" <<'PY'
import os, sys
from PIL import Image, ImageDraw

src_path, res_dir = sys.argv[1], sys.argv[2]
src = Image.open(src_path).convert("RGBA")

densities = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

for folder, size in densities.items():
    out_dir = os.path.join(res_dir, folder)
    os.makedirs(out_dir, exist_ok=True)
    resized = src.resize((size, size), Image.Resampling.LANCZOS)
    resized.save(os.path.join(out_dir, "ic_launcher.png"), format="PNG", optimize=True)

    # Round icon mask
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
    round_img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    round_img.paste(resized, (0, 0), mask)
    round_img.save(os.path.join(out_dir, "ic_launcher_round.png"), format="PNG", optimize=True)
print("Generated launcher icons for all 5 Android densities.")
PY

# 2. Compile & link Android resources
"$BUILD_TOOLS/aapt2" compile --dir "$ANDROID_DIR/res" -o "$BUILD_DIR/compiled/res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$BUILD_DIR/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$ANDROID_DIR/AndroidManifest.xml" \
  --java "$BUILD_DIR/gen" \
  --auto-add-overlay \
  "$BUILD_DIR/compiled/res.zip"

# 3. Compile Java source + generated R.java
javac --release 11 \
  -classpath "$ANDROID_JAR" \
  -d "$BUILD_DIR/classes" \
  "$BUILD_DIR/gen/id/kriyaekspor/app/R.java" \
  "$ANDROID_DIR/src/id/kriyaekspor/app/LocalBridgeProxy.java" \
  "$ANDROID_DIR/src/id/kriyaekspor/app/MainActivity.java"

# 4. Convert JVM bytecode to Android DEX
CLASS_FILES=()
while IFS= read -r -d '' f; do
  CLASS_FILES+=("$f")
done < <(find "$BUILD_DIR/classes" -name "*.class" -print0)

"$BUILD_TOOLS/d8" \
  --min-api 26 \
  --lib "$ANDROID_JAR" \
  --output "$BUILD_DIR/dex" \
  "${CLASS_FILES[@]}"

# 5. Add classes.dex into APK
python3 - "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/dex/classes.dex" <<'PY'
import sys, zipfile
apk_path, dex_path = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk_path, "a", compression=zipfile.ZIP_DEFLATED) as zf:
    zf.write(dex_path, "classes.dex")
PY

# 6. Align APK
"$BUILD_TOOLS/zipalign" -p -f 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

# 7. Generate local debug keystore if missing & sign with v2 + v3 signatures
KEYSTORE="$ANDROID_DIR/kriyaekspor-debug.jks"
if [[ ! -f "$KEYSTORE" ]]; then
  keytool -genkeypair \
    -keystore "$KEYSTORE" \
    -storepass kriyaekspor2027 \
    -keypass kriyaekspor2027 \
    -alias kriyaekspor \
    -keyalg RSA \
    -keysize 2048 \
    -validity 3650 \
    -dname "CN=KriyaEkspor Indonesia, OU=MPPL, O=KriyaEkspor, L=Jepara, ST=Jawa Tengah, C=ID"
fi

OUT_APK="$DIST_DIR/KriyaEkspor.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias kriyaekspor \
  --ks-pass pass:kriyaekspor2027 \
  --key-pass pass:kriyaekspor2027 \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --out "$OUT_APK" \
  "$BUILD_DIR/aligned.apk"

"$BUILD_TOOLS/apksigner" verify --print-certs "$OUT_APK"
ls -lh "$OUT_APK"
echo "APK BUILT & SIGNED SUCCESSFULLY: $OUT_APK"
