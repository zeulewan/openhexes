# OpenHexes for iPhone

Open `OpenHexes.xcodeproj`, select the OpenHexes scheme and run on an iPhone simulator or a signed iPhone. The deployment target is iOS 17. Xcode resolves the pinned WebRTC package on the first build.

SwiftUI renders the interface and board. The bundled `GameRuntime.js` runs the shared rules, bots, translations and room protocol in JavaScriptCore. Local games run from the app bundle. New six-character rooms run on the server through a native Swift WebSocket. Five-character invites and earlier saved rooms still use PeerJS signaling and WebRTC data channels. Xcode bundles the shared artwork directly from `assets/`. The appearance picker offers the web game’s six theme palettes and any custom themes previously saved on the device.

After changing the shared logic or the iOS adapter, run `npm ci` and `npm run build:ios` from the checkout root. Include the regenerated `ios/OpenHexes/GameRuntime.js`. Xcode uses that file directly and requires no Node installation.
