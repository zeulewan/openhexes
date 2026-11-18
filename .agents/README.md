# OpenHexes project guidance

The web game runs directly from static files. From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1` for local play.

Use Node.js 24 or newer for development checks. Run `npm ci`, `npm run lint`, and `npm test`. On macOS, run `npm run lint:swift` with SwiftLint installed. Run `npm run build:ios` after shared JavaScript changes and include the generated runtime in the commit.

Write message templates in English and keep translations in `js/i18n/`. Engine messages carry their templates and parameters so each player can see them in their selected language.

When publishing the web game, keep older release directories available so active rooms can continue on their original version.
