# OpenHexes project guidance

The web game runs directly from static files. From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1` for local play and `npm test` to check the rules and simulated matches.

Verify current behavior against the code and tests.

When publishing the web game, keep older release directories available so active rooms can continue on their original version.
