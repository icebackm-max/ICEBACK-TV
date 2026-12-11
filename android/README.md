# ICEBACK TV Android shell

This native Android wrapper loads the ICEBACK TV web experience and supports Android phones/tablets and Android TV launcher discovery.

## Build
Install JDK 17 and Gradle 8.9+ with Android SDK 35, then run:

```bash
gradle assembleDebug -PwebAppUrl=https://YOUR-DEPLOYED-DOMAIN
```

The debug APK is at `app/build/outputs/apk/debug/app-debug.apk`.

Set the GitHub repository variable `ICEBACK_WEB_URL` to your deployed HTTPS website URL for CI builds. The default URL is a placeholder until Render is deployed.

## Release signing
The CI tag workflow currently produces an unsigned release APK. Before public distribution, configure a private Android signing keystore in GitHub Actions secrets, sign the release APK, verify it, and publish the signed artifact. Never commit keystores or passwords.

This is an Android application shell, not a native Samsung Tizen or LG webOS application. Those platforms require separate clients and store submission.
