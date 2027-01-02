/*  tests/fixtures/graph.json: the cases that the two versions of the drawing of the graphs share, the one of this package
    (src/graph-draw.ts) and the one of the applications of Faust in C++. A text is 5.5 pixels wide per character.
    The properties of the drawing are tested in tests/node/graph-draw.test.ts; these cases keep the two versions alike. */
import { writeFileSync } from "node:fs";
import * as ui from "../dist/index.js";

const textWidth = (text) => 5.5 * [...text].length;
const values = (n, f) => Array.from({ length: n }, (_, i) => Number(Math.fround(f(i)).toPrecision(8)));
const round = (v) => typeof v == "number" ? Number(v.toFixed(4)) : Array.isArray(v) ? v.map(round)
    : v && typeof v == "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v;
const sine = (n, periods, a = 1) => values(n, (i) => a * Math.sin((2 * Math.PI * periods * i) / n));
const wave = (name, more) => ({ name, wave: { width: 320, height: 140, min: -1, max: 1, size: 32, sampleRate: 48000, values: sine(32, 2, 0.8), ...more } });
const peak = (at, db) => values(64, (i) => Math.max(-140, db - 3 * (i - at) ** 2));
const spectrum = (name, more) => ({ name, spectrum: { width: 320, height: 140, sampleRate: 48000, log: true, levels: peak(10.25, -6), ...more } });

const cases = [
    wave("a wave"),
    wave("values outside the range", { min: 0, max: 0.5, values: [-1, 0, 0.25, 0.5, 3], size: 5 }),
    wave("a capture that fills", { values: sine(32, 2).slice(0, 11) }),
    wave("no value yet", { values: [] }),
    wave("the first values only, and a level", { span: 0.25, level: 0.3 }),
    wave("a duration longer than the values", { span: 50, level: 7 }),
    wave("a duration too short", { span: 0 }),
    wave("more values than points", { width: 10, height: 50, size: 64, values: values(64, (i) => i == 33 ? 0.9 : 0.1 * Math.sin(i)) }),
    wave("more values than points, while it fills", { width: 10, height: 50, size: 64, values: values(37, (i) => Math.cos(i) / 2) }),
    spectrum("a spectrum, logarithmic"),
    spectrum("a spectrum, linear", { log: false }),
    spectrum("a wide spectrum", { width: 640, height: 200, sampleRate: 44100 }),
    spectrum("a narrow spectrum", { width: 160, height: 80 }),
    spectrum("a low sampling rate", { sampleRate: 8000 }),
    spectrum("a high sampling rate", { sampleRate: 192000, log: false }),
    spectrum("a peak that does not stand out", { levels: peak(20, -81) }),
    spectrum("a peak over 0 dB", { levels: peak(30.5, 6) }),
    spectrum("the axes alone", { levels: null }),
    { name: "an analysis", analysis: { size: 64, pieces: [values(70, (i) => Math.sin(i * 0.7)), values(20, (i) => 0.5 * Math.cos(i * i * 0.1))] } },
    { name: "why there is no spectrum", missing: { size: 64, width: 160, height: 80 } },
];
for (const c of cases) {
    if (c.wave) c.elements = ui.waveElements(c.wave);
    else if (c.spectrum) c.elements = ui.spectrumElements({ ...c.spectrum, textWidth });
    else if (c.missing) c.elements = ui.missingElements(c.missing.size, c.missing.width, c.missing.height, textWidth);
    else {
        const analysis = new ui.SpectrumAnalysis(c.analysis.size);
        c.levels = c.analysis.pieces.map((piece) => { analysis.push(piece); return [...analysis.levels()]; });
    }
}
const results = cases.map(({ elements, levels, ...c }) => ({ ...c, ...(elements ? { elements: round(elements) } : { levels: round(levels) }) }));
writeFileSync(new URL("../tests/fixtures/graph.json", import.meta.url), JSON.stringify({ characterWidth: 5.5, cases: results }).replace(/(\{"name")/g, "\n$1") + "\n");
console.log(`${cases.length} cases`);
