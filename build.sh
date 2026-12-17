#!/bin/bash
set -e

# ---- web assets ----
[ -f package.json ] || npm init -y >/dev/null
npm i @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6 >/dev/null
mkdir -p www
cp index.html www/
[ -f three.min.js ] && cp three.min.js www/
[ -d assets ] && cp -r assets www/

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

# ---- app icon: dramatic obsidian knight in shadow (adaptive, Android 8+) ----
R=android/app/src/main/res
mkdir -p $R/drawable-nodpi $R/values $R/mipmap-anydpi-v26
printf '%s' '<resources><color name="chess_bg">#0D0F12</color></resources>' > $R/values/chess_icon.xml
cp icons/ic_foreground.png $R/drawable-nodpi/chess_fg.png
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
