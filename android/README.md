# ICEBACK TV Android app

The Android client loads the ICEBACK TV web experience and declares both the Android launcher and Android TV Leanback launcher entry points.

## Android TV improvements
- D-pad arrows, OK/Enter and media play/pause keys are forwarded to the web experience.
- Android TV uses immersive full-screen mode and keeps the display awake while the app is open.
- A dedicated Android TV launcher banner is included.
- WebView allows JavaScript and local web storage for the existing access-key session.
- Mixed-content and local-file access are disabled; only the configured HTTPS app host stays inside the app.

## Build
Install JDK 17 and Android SDK 35, then run from this folder:

```bash
gradle assembleDebug -PwebAppUrl=https://iceback-tv.onrender.com
```

The debug APK is at `app/build/outputs/apk/debug/app-debug.apk`.

GitHub Actions builds the debug APK on pushes and pull requests. Set the repository variable `ICEBACK_WEB_URL` to the deployed HTTPS website URL if you need a different host.

## Important
This is the first Android / Android TV client milestone. It reuses the web player and API, so an active internet connection and working licensed HTTPS streams are required. It is not a native Samsung Tizen or LG webOS app; those platforms need separate clients.

Before public distribution, configure a private Android signing keystore in GitHub Actions secrets, sign the release APK, verify it, and publish the signed artifact. Never commit keystores or passwords.


## Publishing a public signed APK

The public download page at `/download.html` reads the latest GitHub Release and only displays a non-debug APK asset. To publish one:

1. Create and safely back up a private Android release keystore. Do not commit the keystore or share its passwords in chat.
2. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret** and add:
   - `ANDROID_KEYSTORE_BASE64` — the keystore file encoded as Base64.
   - `ANDROID_KEYSTORE_PASSWORD` — the keystore password.
   - `ANDROID_KEY_ALIAS` — the alias inside the keystore (the configured example is `iceback-media`).
   - `ANDROID_KEY_PASSWORD` — the key password.
3. Create and push a version tag beginning with `v` (for example, `v2.1.0`). The **ICEBACK Android signed release** workflow builds and verifies the signed APK and Android App Bundle, then publishes the APK to a GitHub Release.
4. Open the public download page. It detects the latest release APK automatically.

The workflow also supports manual runs, which upload build artifacts. A version tag is required for the workflow to publish a public GitHub Release asset.

Never reuse or replace the signing key for app updates. Keep at least two secure backups. If the key is lost, Android updates signed with a different key cannot update the existing installation.
