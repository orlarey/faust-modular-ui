# faust-modular-ui

![Every control of Faust, on a panel](https://raw.githubusercontent.com/orlarey/faust-modular-ui/main/images/controls.png)

The interface of a [Faust](https://faust.grame.fr) program, as the front panel of a hardware module. It has the *Modular* look of the Qt applications of Faust, and places the controls by the same rules: the same program has the same interface in a page and in an application.

- One class, no dependency, no style sheet to load.
- It lives in a shadow root: the styles of the page do not change it, and its own do not leave it.
- It takes the place of [`@shren/faust-ui`](https://github.com/Fr0stbyteR/faust-ui): the same constructor, the same methods.
- No audio inside: it gets the JSON description of an interface, and exchanges values.

## Use

```js
import { ModularUI } from "faust-modular-ui";

const panel = new ModularUI({ root: document.getElementById("panel"), ui: node.getUI() });

panel.paramChangeByUI = (path, value) => node.setParamValue(path, value);
node.setOutputParamHandler((path, value) => panel.paramChangeByDSP(path, value));
```

`node` is a node of [`@grame/faustwasm`](https://github.com/grame-cncm/faustwasm), and `ui` the `ui` field of the JSON made by `faust -json`.

The files of `dist` are plain ES modules: a page without a bundler can import `dist/index.js` directly.

### Options

| Option | Default | Meaning |
| :--- | :--- | :--- |
| `root` | | the element that receives the panel |
| `ui` | `[]` | the interface; it can be set later: `panel.ui = ...` |
| `title` | the first group | the name at the top of the panel, or `false` for none |
| `constants` | those of Qt | the space around the controls (`CONSTANTS`, in `src/placement.ts`) |
| `margin` | 18 | the space on both sides of the settings, in pixels |
| `listenWindowMessage` | `false` | receive `{ type: "ui", ui }` and `{ type: "param", path, value }` from another window, and answer it |

### Methods

| Member | Meaning |
| :--- | :--- |
| `paramChangeByUI(path, value)` | called when the user changes a value; replace it by yours |
| `paramChangeByDSP(path, value)` | shows a value of the program: a control, or a bargraph |
| `ui` | the interface; setting it makes a new panel, on the same page of its tabs |
| `minWidth`, `minHeight` | the size of the panel |
| `resize()` | places everything again; the panel does it by itself when it must |
| `destroy()` | removes the panel and its listeners |

### Differences with `@shren/faust-ui`

- The class is `ModularUI`, also exported as `FaustUI`.
- The panel has the size of its content, and does not follow the one of its container. Scale it with a CSS `transform` or `zoom` to fit it.
- `listenWindowMessage` is off by default.

## The controls

All the controls of Faust, with these metadata: `[style:knob]`, `[style:menu{...}]`, `[style:radio{...}]`, `[style:led]`, `[style:numerical]`, `[scale:log]`, `[unit:...]`, `[size:...]` (knobs), `[tooltip:...]`, `[hidden:1]`. A bargraph with `[unit:dB]` has the scale and the colours of the meter of a recorder.

- A knob turns by a vertical drag, ten times finer with Shift; a double click sets it back.
- A double click on the value of a knob or of a slider lets it be typed.
- Everything works with the keyboard.
- While the user holds a knob or a slider, the values of the program do not move it.

Sound files (`soundfile`) have no control.

## The theme

The colours are CSS custom properties, set on the host element:

```css
#panel { --panel: #d8dfe6; --plate-1: #ccd3da; --plate-2: #c1c8ce; --light: #7fe0ff; }
```

`--ink` and `--quiet` are the printed texts, `--panel` and `--plate-1` to `--plate-4` the panel and its groups, `--screen`, `--screen-edge` and `--light` the displays, `--focus` the focus of the keyboard, `--font` the typeface.

## The placement

`placement(tree, constants, room)` is a pure function: from the tree of the groups and the sizes of the controls, it gives the rectangle of each part. In a row, the names, the axes of the controls and the values are on three lines, in the groups of the row too. In a column, the controls are on one vertical axis, and the height left goes to the vertical sliders and meters. Grouping the controls of a row does not move them sideways.

## Develop

```sh
npm install
npm run demo         # http://localhost:4174/demo/
npx playwright install chromium
npm test             # BROWSER=firefox or webkit: another browser
```

The tests compare the placement with the places read in Qt applications for programs drawn at random (`tests/fixtures/qt.json`), and move the controls in Chromium with the mouse and the keyboard. `npm run demo:programs` compiles the programs of `demo/programs` again.

## License

MIT
