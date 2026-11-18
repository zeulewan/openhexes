# openhexes themes

Open **Appearance** from the main menu or game settings. The preview shows the selected theme’s actual board art, ports, and pieces. Choose **Use theme** to apply it. **Follow system** switches between Classic Tabletop and Moonlit Harbor as your device changes appearance. Each player’s selection applies to their browser.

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
  }
}
```

- `version` must be `1`. `name` is a display label up to 48 characters.
- `base` defaults to `classic-tabletop`. Other bases are `clean-competitive`, `captains-atlas`, `modern-hybrid`, `mediterranean-paint`, and `moonlit-harbor`.
- `colors` is optional. Supply six-digit hex colors for the values you want to override.
- `texture` is optional. Choose `tabletop`, `competitive`, `atlas`, `hybrid`, `gouache`, or `moonlit`. It controls the board art treatment, grain, and material styling.
- `typography` is optional. Choose `classic`, `modern`, or `atlas`.

The palette accepts these fields.

| Area | Color keys |
| --- | --- |
| Interface | `background`, `panel`, `raised`, `border`, `text`, `muted`, `accent`, `accentInk`, `action`, `actionInk`, `danger` |
| Coast and numbers | `sea`, `seaDeep`, `shore`, `edge`, `token`, `tokenInk`, `hot` |
| Terrain | `wood`, `brick`, `sheep`, `wheat`, `ore`, `desert`, `gold` |

Files are limited to 16 KiB. A browser can save up to 24 custom themes. Imports are palette data, using the artwork and fonts already included in the game. Theme settings are saved separately from names, flags, matches, and game rules.
