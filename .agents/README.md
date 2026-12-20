# OpenHexes project guidance

The web game runs directly from static files. From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1` for local play.

Use Node.js 24 or newer for development checks. Run `npm ci`, `npm run lint`, and `npm test`. On macOS, run `npm run lint:swift` with SwiftLint installed. Run `npm run build:ios` after shared JavaScript changes and include the generated runtime in the commit.

Write message templates in English and keep translations in `js/i18n/`. Engine messages carry their templates and parameters so each player can see them in their selected language.

When publishing the web game, keep older release directories available so active rooms can continue on their original version.

For website releases, run `node tools/stage-site.mjs /path/to/staging` **after** staging the versioned game and downloads. This adds the playable homepage, guide, sitemap, robots policy and a real 404. Include the final `_headers` as Pages configuration. Keep the public root on the current game revision and verify that sharing from the lobby still produces a versioned link. This step is website-only and stays out of the signed Android build.
