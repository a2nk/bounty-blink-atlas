# Blink Atlas: Parallel Postcards

![make.fun bounty](https://make.fun/badge/best-spot-the-difference-game-20261216-0400.svg)
![rank](https://make.fun/badge/best-spot-the-difference-game-20261216-0400/a2nk/bounty-blink-atlas/rank.svg)
![reward](https://make.fun/badge/best-spot-the-difference-game-20261216-0400/a2nk/bounty-blink-atlas/reward.svg)

A quiet, hand-illustrated journey through eight places: Kyoto, Santorini, Marrakech, Reykjavik, Venice, the Sahara, the Alps, and Bali. Each postcard is drawn in code, then redrawn with eight carefully placed details changed. Look closely, trust your compass, and blink only when you need to.

## How to play

Find all eight differences between the two panels before the two-minute field timer runs out. Click a detail in either postcard, or move the atlas cursor with the keyboard and press Enter. Each correct find earns points; consecutive finds build a streak, and correct finds made without the comparator earn a small bonus. A wrong mark costs six seconds.

Use three compass hints per postcard for a direction and a near, mid-range, or far distance band. Hints guide your search without giving away the detail. Finish a postcard to earn stars and unlock the next stop. Your best score, stars, and unlocked postcards are saved locally in the browser.

## Features

- Eight original procedural Canvas scenes with layered scenery, architecture, people, tiny props, lights, and print-like grain.
- Exactly eight differences in every scene, including missing and extra objects, color, position, lettering, light, pattern, and size changes.
- Hold-to-use Blink Comparator, with a replenishing energy meter and a paired-panel overlay.
- Directional compass hints, time pressure, combo scoring, wrong-mark feedback, found rings, and an always-visible remaining count.
- Daily seeded journey and free play.
- Keyboard and mouse play, high-contrast mode, reduced-motion support, and colorblind-safe found markers.
- Ambient tones and discovery chimes generated with Web Audio; sound can be muted.
- Offline static files only: no libraries, remote assets, CDN, or network requests.

## Controls

| Action | Control |
| --- | --- |
| Move the cursor | Arrow keys or WASD |
| Mark a difference | Enter, or click either panel |
| Blink-compare | Hold Space, right mouse button, or the on-screen button |
| Ask for a compass hint | Hint button or H |
| Open the atlas map | Atlas Map button or Escape |
| Toggle high contrast / sound | Buttons in the upper-right |

## Tech

Plain HTML, CSS, and JavaScript modules with the Canvas 2D API and Web Audio API. The game runs locally in desktop Chrome and needs no build step or external connection. Scene data lives in `game/src/scenes.js`; rendering and game logic are in `game/src/main.js`.

## License

MIT. See [LICENSE](./LICENSE).

Made with care by Aanx Code.

---

[Make.fun](https://make.fun)
