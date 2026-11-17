# Katanittes

A browser board game about building settlements, rolling dice, and trading resources. Play locally with friends or bots, or share an online room code for up to eight seats. [Español](README.es.md)

This fork uses a 2D SVG board. **Classic Tabletop** is the default look. **Clean Competitive**, **Captain’s Atlas**, **Modern Hybrid**, **Mediterranean Paint**, and **Moonlit Harbor** are available under **Appearance**. Each player can preview, apply, import, and export themes on their own device. See [the theme format](docs/themes.md).

Set a player name, draw a flag, and choose a piece color in **Your kingdom**. These settings are saved in the browser and used in local and online lobbies.

- The board editor, shareable maps, Blindfold, fog of war, events, and the upstream house rules are available.
- The optional **Turn timer** is Off by default. Enable it in the lobby or in match **Settings**. The host controls online timing. When time expires, the game uses legal actions to resolve required steps and move play forward.
- Online play uses WebRTC through PeerJS. The host’s browser runs the game, so the host should keep the tab open. The existing reconnection and local save flows are available.

## Run locally

```sh
python3 -m http.server 8000 --bind 127.0.0.1
# Open http://127.0.0.1:8000/
npm test
```

The client runs directly from static files. Serve it over HTTPS for remote play. Audio can be toggled in match **Settings**.

Based on [Katanittes by Sowtank](https://github.com/KurusuDes/CatanTestFriendos). See [the MIT license](LICENSE).
