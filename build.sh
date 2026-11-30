#!/bin/bash
set -e

# ---- web assets ----
[ -f package.json ] || npm init -y >/dev/null
npm i @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6 >/dev/null
mkdir -p www
cp index.html www/

# ---- capacitor project ----
[ -f capacitor.config.json ] || npx cap init Chess just.chess.com --web-dir www
[ -d android ] || npx cap add android
grep -q 'android:screenOrientation' android/app/src/main/AndroidManifest.xml || sed -i 's/<activity /<activity android:screenOrientation="portrait" /' android/app/src/main/AndroidManifest.xml

# firebase config (optional: place google-services.json in repo root)
if [ -f google-services.json ]; then
  cp google-services.json android/app/google-services.json
fi

# ---- stable debug signing: APK updates install over previous versions ----
# debug.keystore is committed to the repo on purpose (debug-only key, password "android").
if [ -f debug.keystore ]; then
  cp debug.keystore android/debug.keystore
  grep -q 'storeFile rootProject.file' android/app/build.gradle || cat >> android/app/build.gradle <<'X'

android { signingConfigs { debug { storeFile rootProject.file('debug.keystore'); storePassword 'android'; keyAlias 'androiddebugkey'; keyPassword 'android' } } }
X
fi

# ---- versionCode/versionName from CI run number ----
N="${GITHUB_RUN_NUMBER:-1}"
sed -i -E "s/versionCode [0-9]+/versionCode $N/" android/app/build.gradle
sed -i -E "s/versionName \"[^\"]*\"/versionName \"1.0.$N\"/" android/app/build.gradle

# ---- app icon: gold Staunton knight on dark green (adaptive, Android 8+) ----
R=android/app/src/main/res
mkdir -p $R/drawable $R/values $R/mipmap-anydpi-v26
printf '%s' '<resources><color name="chess_bg">#1B201B</color></resources>' > $R/values/chess_icon.xml
cat > $R/drawable/chess_fg.xml <<'X'
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
<group android:scaleX="0.72" android:scaleY="0.72" android:translateX="17.4" android:translateY="14.8">
<path android:pathData="M36 74 C36 60 40 50 47 45 C41.5 47 34.5 45.5 31.5 40.5 C29.8 37.5 31.5 34.2 35.2 33.2 L33.2 25.8 L40.8 28.8 L43.8 20.8 L49.8 26.8 C58.8 21 68.8 26 70.8 35.5 C73.6 47 71 60 68 74 Z" android:fillColor="#FFF2C14E"/>
<path android:pathData="M28 88 C28 79 37 73.5 50 73.5 C63 73.5 72 79 72 88 Z" android:fillColor="#FFD9A82B"/>
<path android:pathData="M56.5 44 C58 41 59.5 38 60 34.5" android:strokeColor="#FF8A6411" android:strokeWidth="3.2" android:strokeLineCap="round"/>
<path android:pathData="M57.5 30 C61.5 32.5 64 37 64.5 42" android:strokeColor="#FF8A6411" android:strokeWidth="3.2" android:strokeLineCap="round"/>
<path android:pathData="M39.5 34.6 a2.2 2.2 0 1 0 4.4 0 a2.2 2.2 0 1 0 -4.4 0 Z" android:fillColor="#FF1B201B"/>
</group>
</vector>
X
for n in ic_launcher ic_launcher_round; do
  printf '%s' '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/chess_bg"/><foreground android:drawable="@drawable/chess_fg"/></adaptive-icon>' > $R/mipmap-anydpi-v26/$n.xml
done

# ---- legacy launcher PNGs for Android < 8 (API 22-25) ----
for den in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  if [ -f "icons/ic_launcher_$den.png" ]; then
    mkdir -p "$R/mipmap-$den"
    cp "icons/ic_launcher_$den.png" "$R/mipmap-$den/ic_launcher.png"
    cp "icons/ic_launcher_round_$den.png" "$R/mipmap-$den/ic_launcher_round.png"
  fi
done

# ---- build ----
npx cap sync android
chmod +x android/gradlew
(cd android && ./gradlew assembleDebug --no-daemon)
cp android/app/build/outputs/apk/debug/app-debug.apk Chess.apk

# ---- release: only on version tags (v*) or manual runs; plain pushes -> artifact only ----
if [[ "$GITHUB_REF" == refs/tags/* ]]; then
  TAG="${GITHUB_REF#refs/tags/}"
elif [ "$GITHUB_EVENT_NAME" = "workflow_dispatch" ]; then
  TAG="v$GITHUB_RUN_NUMBER"
else
  TAG=""
fi
if [ -n "$TAG" ]; then
  gh release delete "$TAG" --yes 2>/dev/null || true
  gh release create "$TAG" Chess.apk --repo "$GITHUB_REPOSITORY" --title "Chess APK $TAG" --notes "Download Chess.apk and install it."
fi
