# openhexes themes

Open **Appearance** from the main menu or game settings. Select a visual theme and a color mode to preview the board, then choose **Apply appearance**. **Follow system** changes the selected theme’s palette when your device switches between light and dark. Each player’s selection applies to their browser.

To share a theme, select it and choose **Export theme**. To make your own, edit that JSON file and import it under a new name. Importing adds it to the list so you can preview it before applying it.

## Theme file

```json
{
  "version": 1,
  "name": "Coast at Dusk",
  "base": "moonlit-harbor",
  "colors": {
    "sea": "#204968",
    "seaDeep": "#142b52",
    "shore": "#9aafc7"
  },
  "modes": {
    "dark": {
      "panel": "#202733",
      "text": "#f7f1e7"
    }
  }
}
```

- `version` must be `1`. `name` is a display label up to 48 characters.
- `base` defaults to `classic-tabletop`. Other bases are `clean-competitive`, `captains-atlas`, `modern-hybrid`, `mediterranean-paint`, and `moonlit-harbor`.
- `colors` is optional. Supply six-digit hex colors for your original palette. When the opposite color mode is selected, the base theme supplies its interface palette and the custom board colors carry over.
- `modes` is optional. Its `light` and `dark` objects can override any palette field for that mode. Each override uses the same six-digit hex colors.
- `texture` is optional. Choose `tabletop`, `competitive`, `atlas`, `hybrid`, `gouache`, or `moonlit`. It controls the board art treatment, grain, and material styling.
- `typography` is optional. Choose `classic`, `modern`, or `atlas`.

The palette accepts these fields.

| Area | Color keys |
| --- | --- |
| Interface | `background`, `panel`, `raised`, `border`, `text`, `muted`, `accent`, `accentInk`, `action`, `actionInk`, `danger` |
| Coast and numbers | `sea`, `seaDeep`, `shore`, `edge`, `token`, `tokenInk`, `hot` |
| Terrain | `wood`, `brick`, `sheep`, `wheat`, `ore`, `desert`, `gold` |

Files are limited to 16 KiB. A browser can save up to 24 custom themes. Imports are palette data, using the artwork and fonts already included in the game. Theme settings are saved separately from names, flags, matches, and game rules.
