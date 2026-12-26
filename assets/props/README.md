# Battlefield props

Every picture on the battle scene (weather clouds, terrain patches, room symbols, reflect/spikes/etc.) is a **prop**.
The code that decides *when* each prop shows is `js/sim/props.js`; the CSS that animates the weather / terrain / room effects is in `css/simulator.css` (section "Battlefield layers").

## Placeholders
`node scripts/gen-prop-placeholders.js` writes one dashed, labelled `.svg` per prop into this folder. It never overwrites a file that exists (add `--force` to regenerate). If an image is missing or fails to load, the scene draws a dashed box with the prop's label instead, so the battle never breaks.

## Use your own art
1. Put the image here (png, webp, gif, jpg or svg; transparent PNG works best).
2. **Easiest:** name it after the prop, e.g. `weather-rain.png`. The game tries `<key>.png`, `.webp`, `.gif`, `.jpg` and only then the `<key>.svg` placeholder, so a PNG replaces the placeholder with no config (you can leave the svg in place). Or point the prop at any file in `props.json`:
   `"overrides": { "weather-rain": { "file": "my-rain-cloud.png" } }`
3. Reload the simulator page.

## Layers (back to front)
`sky` (behind the hills) · `back` (behind the platforms) · `floor` (on the ground, behind the Pokemon) · `front` (in front of the Pokemon, behind the name plates).
Weather, terrain and rooms are separate layers, so they overlap like the games: rain + grassy terrain + Trick Room all show at once.

## Prop keys that exist
| Group | Keys | Shows when |
|---|---|---|
| weather | `weather-sun`, `-rain`, `-sand`, `-snow`, `-hail`, `-strongwinds` | that weather is active (Cloud Nine / Air Lock hide it) |
| terrain | `terrain-electric`, `-grassy`, `-misty`, `-psychic` (+ `-own` copies for your platform) | that terrain is active |
| rooms | `room-trickRoom`, `-gravity`, `-wonderRoom`, `-magicRoom` | that room is active (several at once is fine) |
| side conditions | `side-tailwind`, `-reflect`, `-lightScreen`, `-auroraVeil`, `-safeguard`, `-stealthRock`, `-spikes`, `-toxicSpikes`, `-stickyWeb` | on a side; one copy per side, the foe copy is mirrored |

## Prop fields (props.json)
`key`, `file`, `layer`, `x` `y` `w` `h` (all % of the scene; `h` defaults to `w * hRatio`), `anim` (`none float pulse spin sway drift flash`), `opacity`, `label`, `when`.
Side props also take `sides: true`, `flip`, and `pos: { own: {x,y,w,hRatio}, foe: {...} }`.

`when` examples: `{ "weather": "rain" }` · `{ "terrain": "grassy" }` · `{ "room": "trickRoom" }` · `{ "cond": "reflect" }` (side props) · `{ "turnAtLeast": 5 }` · `{ "all": [ {"weather":"rain"}, {"terrain":"electric"} ] }` · `{ "any": [...] }` · `{ "not": {...} }`.

`disable: ["side-safeguard"]` hides a prop; `enable` brings it back. `"enabled": false` turns all props off (the CSS effects stay).

## Custom FX & PX_SPRITES overrides
You can replace individual pixel-art stamp sprites (`PX_SPRITES` in `js/sim/ui/movefx.js`) or whole move animations using files inside `assets/props/`:

1. **Replace a `PX_SPRITES` stamp** (e.g. `fist`, `flame`, `crystal`, `leaf`, `bolt`, `skull`, `star4`, `sword`, `fang`, etc.):
   - Drop `fx-<key>.png` (or `.webp`, `.gif`, `.jpg`, `.svg`) into `assets/props/`, **or**
   - Map it in `props.json`:
     `"fxSprites": { "fist": "my-fist.png", "flame": "my-flame.webp" }`
2. **Replace a full move animation**:
   - Configure it in `props.json` (recommended so it knows duration/placement):
     `"fxMoves": { "thunderbolt": { "file": "my-tbolt.gif", "dur": 1200, "target": "target", "size": 160, "hitAt": 0.5 } }`
     - `target`: `"target"` (default), `"user"`, or `"center"`.
     - Or shorthand string: `"fxMoves": { "thunderbolt": "my-tbolt.gif" }`.
   - Default fallback lookup checks `fx-move-<movekey>.gif`, `.webp`, `.png`, `.svg`, `.jpg` inside `assets/props/`.
3. Reload the simulator page. Missing files automatically fall back to the built-in pixel FX.

## Custom Stadium Background
You can replace the battle arena stadium background with your own image in `assets/props/`:

1. **Drop an image** into `assets/props/`:
   - All arenas: `stadium.webp`, `stadium.png`, `stadium.jpg`, `stadium.jpeg`, `stadium.gif`, or `stadium.svg`
   - Per-scene override: `stadium-day.png`, `stadium-meadow.png` (ARENA), `stadium-dusk.png`, `stadium-cave.png`, `stadium-desert.png`, `stadium-snow.png`, or `stadium-storm.png`
   - Or set it explicitly in `props.json`:
     `"stadium": "my-stadium.webp"`
     or per scene:
     `"stadium": { "default": "stadium.webp", "snow": "ice-arena.png", "dusk": "sunset-coliseum.jpg" }`
2. **Required size & framing**:
   - **Aspect ratio:** **`16:10`** (matches the arena viewport `.bx-scene { aspect-ratio: 16 / 10; }`).
   - **Recommended size:** **`1280 × 800 px`** (standard HD) or **`1600 × 1000 px`** (crisp 2× retina). Minimum **`640 × 400 px`** if using pixel art.
   - **Format:** `webp` (preferred, smallest) or `png` / `jpg` (keep under ~500 KB for fast load).
   - **Horizon line:** place the stands/sky barrier at **`~38%–40%` from the top**, with the battle floor occupying the bottom **`60%–62%`**.
   - **Doubles pad alignment:** opponent pads sit around `y: 43.5%` (`x: 58%`, `81%`), player pads sit around `y: 85%` (`x: 19%`, `42%`). Keep the center court area clean so sprites, weather, terrain, and HUD stay readable.
