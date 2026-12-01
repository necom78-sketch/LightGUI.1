# Publishing to Google Play (release signing)

The sideload APK uses the committed debug key on purpose. Play needs a separate release key.

## 1. Generate a release keystore (locally, JDK keytool)
    keytool -genkeypair -v -keystore release.keystore -alias chess -keyalg RSA -keysize 2048 -validity 10000
Keep this file and passwords secret and backed up; losing it means you can never update the app on Play.

## 2. GitHub repository secrets (Settings -> Secrets and variables -> Actions)
- RELEASE_KEYSTORE = base64 of release.keystore (base64 -w0 release.keystore)
- RELEASE_STORE_PASSWORD
- RELEASE_KEY_ALIAS (e.g. chess)
- RELEASE_KEY_PASSWORD

## 3. Sign a release build in build.sh (before the release step)
    if [ -n "$RELEASE_KEYSTORE" ]; then
      echo "$RELEASE_KEYSTORE" | base64 -d > android/release.keystore
      (cd android && ./gradlew assembleRelease --no-daemon \
        -Pandroid.injected.signing.store.file=release.keystore \
        -Pandroid.injected.signing.store.password="$RELEASE_STORE_PASSWORD" \
        -Pandroid.injected.signing.key.alias="$RELEASE_KEY_ALIAS" \
        -Pandroid.injected.signing.key.password="$RELEASE_KEY_PASSWORD")
      cp android/app/build/outputs/apk/release/app-release.apk Chess-release.apk
    fi
For Play you usually upload an AAB (bundleRelease) instead of an APK.
