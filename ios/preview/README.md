# OpenHexes Preview

This independent iPhone app uses the bundle ID `com.openhexes.ios.preview` and an internal TestFlight profile. Keep its app entry point, bundle ID, and fixtures on the preview branch. Port selected design changes individually.

Pick a scene and a layout. Use the arrows to compare layouts and tap the layout name to return. Waiting includes a 24-character username. The turn alert is a visual sample.

The gallery uses the bundled engine and disposable in-memory matches. It skips the network bindings, account screens, and the regular app’s saves.

From the repository root, regenerate sample matches with `node ios/preview/sample-matches.mjs > ios/OpenHexes/PreviewMatches.json`. Run `xcrun swift ios/preview/PreviewIcon.swift` to render the separate icon next to its source.
