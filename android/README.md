# OpenHexes for Android

The portrait app bundles the game, fonts and multiplayer library in Android System WebView. Local games, bots and editing maps work offline. Accounts and online rooms use the same services as the website. Keep WebView up to date. Use the Android document picker to import a flag. Android Back dismisses dialogs and opens settings during a match. Invitations open from the menu and leave a running game intact.

## Build

Install JDK 17 or 21, Node.js 24, Git, tar, zip, Android SDK Platform 36 and Build Tools 36.0.0. Set `ANDROID_HOME` to the SDK directory and put the JDK tools on your path. Run these commands from the repository root.

```sh
npm ci
npm run build:android
adb install -r android/build/OpenHexes.apk
```

The build uses the current Android sources and the **committed** game at HEAD. This keeps the client and the versioned room links in sync. For multiplayer, use a commit published at openhexes.com. The default debug build uses the local Android debug key and enables WebView inspection.

### F-Droid and other source builds

Run these commands from a clean Git checkout with the Android SDK and JDK above. The unsigned build uses only the locked runtime dependencies, has debugging disabled and never loads or generates a signing key.

```sh
npm ci --omit=dev --ignore-scripts --no-fund --no-audit
node tools/build-android.mjs --unsigned
```

The output is `android/build/OpenHexes-unsigned.apk`. Distributors sign it before installation. Android updates must use the same signing certificate as the installed app. The [store listing](../fastlane/metadata/android/en-US) includes the app icon, screenshots and release notes.

When packaging changes follow a game release, append the full game commit after `--unsigned` or `--release`. The build checks ancestry and game files, reads the version from the shared project and uses that commit's Unix timestamp for the Android version code. This keeps shared links on the corresponding web release.

### Signing for direct downloads

For a signed release, set `OPENHEXES_KEYSTORE` to a private keystore outside the checkout and supply `OPENHEXES_STORE_PASSWORD` through the environment. Use alias `openhexes` and the same key and store password. Run `npm run build:android -- --release`. The signed package is `android/build/OpenHexes-release.apk`. Keep the key for future updates. Debug and release signatures differ, so use a separate device or emulator for testing.

For the website, run `node tools/stage-preview.mjs "$(git rev-parse HEAD)" /path/to/staging --with-android` against a copy of the last deployment that retains the previous release directories. The tool checks the package name, signing certificate, debug flag and game revision. It stages the APK and SHA-256 file under `/downloads/` and provides the Pages `_headers` file. Upload that file as deployment configuration.

## Emulator checks

The Android workflow installs the APK on a fresh emulator and checks offline fonts, settings, room invitations, local placement, Android Back and save recovery after a restart. It retains screenshots and diagnostics for seven days. To run the same test locally, start a fresh Android 15 emulator, build the debug APK, set `ANDROID_SERIAL` to that emulator and run `python3 android/smoke.py`. The test leaves airplane mode enabled on the emulator.

Before publishing the website, run `node tools/stage-site.mjs /path/to/staging` to add the public pages and search metadata. Deploy the resulting `_headers` with the site. Run this step only for the website, outside the APK build.
