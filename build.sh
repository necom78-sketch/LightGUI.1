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

# ---- app icon: gold Staunton knight on deep green (adaptive, Android 8+) ----
R=android/app/src/main/res
mkdir -p $R/drawable $R/values $R/mipmap-anydpi-v26
printf '%s' '<resources><color name="chess_bg">#16281C</color></resources>' > $R/values/chess_icon.xml
cat > $R/drawable/chess_fg.xml <<'X'
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
<group android:scaleX="1.45" android:scaleY="1.45" android:translateX="20.6" android:translateY="17.3">
<path android:pathData="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" android:fillColor="#FFF2C14E" android:strokeColor="#FF6C4908" android:strokeWidth="1.05" android:strokeLineJoin="round"/>
<path android:pathData="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.04-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-1-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-2 2.5-3c1 0 1 3 1 3" android:fillColor="#FFF2C14E" android:strokeColor="#FF6C4908" android:strokeWidth="1.05" android:strokeLineJoin="round"/>
<path android:pathData="M24.6 10.6c3.2 1.2 5.6 3 7.8 6.8c2.2 4.1 3.3 10.4 3 19.6" android:strokeColor="#FF855B0B" android:strokeWidth="1.25" android:strokeLineCap="round"/>
<path android:pathData="M13 38.2h26.5v2.4h-26.5z" android:fillColor="#FFD9A82B" android:strokeColor="#FF6C4908" android:strokeWidth="0.95"/>
<path android:pathData="M9.6 25.4m-0.7 0a0.7 0.7 0 1 0 1.4 0a0.7 0.7 0 1 0 -1.4 0" android:fillColor="#FF16281C"/>
<path android:pathData="M15.1 15m-1.0 0a1.0 1.5 30 1 0 2.0 0a1.0 1.5 30 1 0 -2.0 0" android:fillColor="#FF16281C"/>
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
