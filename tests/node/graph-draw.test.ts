// The drawing of the graphs: its properties, and the cases shared with the applications of Faust in C++.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { columnLevels, FFT_SIZE, freqOfX, GraphElement, missingElements, noteOf, shownValues, SpectrumAnalysis, spectrumElements, strongestPeak, Wave, waveElements, xOfFreq, yOfValue } from "../../src/graph-draw.js";

const textWidth = (text: string) => 5.5 * [...text].length;
const curve = (elements: GraphElement[]) => elements.flatMap((e) => e.kind == "curve" ? [e.points] : [])[0];
const texts = (elements: GraphElement[]) => elements.flatMap((e) => e.kind == "text" ? [e] : []);

// The same elements, the places within 0.01 pixel.
function same(got: unknown, expected: unknown, where = ""): void {
    if (typeof expected == "number") {
        expect(Math.abs(Number(got) - expected), `${where}: ${got}, expected ${expected}`).toBeLessThan(0.01);
    } else if (expected && typeof expected == "object") {
        expect(Object.keys(got as object), where).toEqual(Object.keys(expected));
        for (const [k, v] of Object.entries(expected)) same((got as Record<string, unknown>)[k], v, `${where}.${k}`);
    } else expect(got, where).toBe(expected);
}

describe("the cases shared with C++", () => {
    const { cases } = JSON.parse(readFileSync(new URL("../fixtures/graph.json", import.meta.url), "utf8"));
    it("has its 20 cases", () => expect(cases).toHaveLength(20));
    for (const c of cases) it(c.name, () => {
        if (c.wave) same(waveElements(c.wave), c.elements);
        else if (c.spectrum) same(spectrumElements({ ...c.spectrum, textWidth }), c.elements);
        else if (c.missing) same(missingElements(c.missing.size, c.missing.width, c.missing.height, textWidth), c.elements);
        else {
            const analysis = new SpectrumAnalysis(c.analysis.size);
            same(c.analysis.pieces.map((p: number[]) => { analysis.push(p); return [...analysis.levels()]; }), c.levels);
        }
    });
});

describe("the wave", () => {
    const wave = (more: Partial<Wave>): Wave => ({ width: 300, height: 100, min: -1, max: 1, size: 4, sampleRate: 1000, values: [], ...more });

    it("has min at the bottom and max at the top, with a margin; what is not a number is at min", () => {
        const axis = { min: 2, max: 6, height: 100 };
        expect([2, 4, 6, 0, 9, Infinity, -Infinity, NaN].map((v) => Math.round(yOfValue(v, axis)))).toEqual([95, 50, 5, 95, 5, 5, 95, 95]);
    });

    it("gives the whole width to the duration, the capture filled or not", () => {
        expect(curve(waveElements(wave({ values: [0, 0, 0, 0] }))).filter((_, i) => i % 2 == 0)).toEqual([0, 100, 200, 300]);
        expect(curve(waveElements(wave({ values: [0, 0] }))).filter((_, i) => i % 2 == 0)).toEqual([0, 100]);
        expect(curve(waveElements(wave({})))).toBeUndefined();
        expect([3, 0, 99, undefined].map((span) => shownValues({ size: 4, sampleRate: 1000, span }))).toEqual([3, 2, 4, 4]);
    });

    it("shows a peak of one value, whatever the number of values", () => {
        for (const at of [0, 1234, 65535]) {
            const values = new Float32Array(65536);
            values[at] = 1;
            const points = curve(waveElements(wave({ size: 65536, values })));
            expect(points.length).toBeLessThanOrEqual(4 * 300 * 2);
            expect(Math.min(...points.filter((_, i) => i % 2 == 1))).toBeCloseTo(5, 6);
        }
    });
});

describe("the spectrum", () => {
    const analyse = (sampleRate: number, ...sines: [number, number][]) => {
        const s = new SpectrumAnalysis();
        s.push(Float32Array.from({ length: FFT_SIZE }, (_, i) => sines.reduce((v, [f, a]) => v + a * Math.sin((2 * Math.PI * f * i) / sampleRate), 0)));
        for (let i = 0; i < 30; i++) s.levels();        // the smoothing settles
        return s.levels();
    };

    it("is, by its definition, that of the last values, whatever the pieces they came in", () => {
        const size = 256, noise = Array.from({ length: 1000 }, (_, i) => Math.sin(i * i * 0.37) * 0.3);
        // a window, a Fourier transform, the magnitudes, a smoothing
        const direct = (values: number[], previous: number[]) => previous.map((before, k) => {
            let re = 0, im = 0;
            values.forEach((v, n) => {
                const a = (2 * Math.PI * n) / size, w = v * (0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a));
                re += w * Math.cos(k * a);
                im -= w * Math.sin(k * a);
            });
            return 0.5 * before + (0.5 * Math.hypot(re, im)) / (0.21 * size);
        });
        const s = new SpectrumAnalysis(size);
        let at = 0, expected: number[] = new Array(size / 2).fill(0);
        for (const pieces of [[100, 3, 200, 97], [300]]) {
            for (const piece of pieces) s.push(noise.slice(at, at += piece));
            expected = direct(noise.slice(at - size, at), expected);
            const got = s.levels();
            expected.forEach((v, k) => expect(got[k]).toBeCloseTo(20 * Math.log10(v), 3));
        }
    });

    it("finds a sine of amplitude 1 at 0 dB, at its frequency", () => {
        for (const [f, rate] of [[1000, 48000], [440, 44100], [5003, 96000]]) {
            const peak = strongestPeak(analyse(rate, [f, 1]), rate)!;
            expect(Math.abs(peak.db)).toBeLessThan(0.2);
            expect(Math.abs(peak.freq - f)).toBeLessThan(1);
        }
    });

    it("waits for a whole window after a cut", () => {
        const s = new SpectrumAnalysis(64);
        s.push(new Float32Array(63));
        expect(s.ready).toBe(false);
        s.push([0]);
        expect(s.ready).toBe(true);
        s.cut();
        expect(s.ready).toBe(false);
    });

    it("has no peak in silence, nor for values that are not numbers", () => {
        expect(strongestPeak(new SpectrumAnalysis(64).levels(), 48000)).toBeNull();
        expect(strongestPeak(new Float32Array(32).fill(NaN), 48000)).toBeNull();
    });

    it("keeps the height of a peak in its columns", () => {
        const levels = Float32Array.from({ length: 4096 }, (_, i) => i == 1700 ? -6 : -100);
        for (const log of [true, false]) expect(Math.max(...columnLevels(levels, { log, width: 160, sampleRate: 48000 }))).toBe(-6);
    });

    it("places the frequencies on both axes, and back", () => {
        const log = { log: true, width: 600, sampleRate: 48000 }, linear = { ...log, log: false };
        expect([xOfFreq(20, log), xOfFreq(24000, log), xOfFreq(12000, linear)].map((x) => Math.round(x * 1e6) / 1e6)).toEqual([0, 600, 300]);
        for (const f of [20, 440, 5000]) expect(freqOfX(xOfFreq(f, log), log)).toBeCloseTo(f, 6);
    });

    it("writes no text over another one along the bottom, at any width", () => {
        for (let width = 160; width <= 1600; width += 37) for (const log of [true, false]) for (const sampleRate of [8000, 48000, 192000]) {
            const bottom = texts(spectrumElements({ width, height: 80, levels: null, sampleRate, log, textWidth })).filter((t) => t.y == 73);
            expect(bottom.length).toBeGreaterThanOrEqual(2);
            let end = 0;
            for (const t of bottom) {
                expect(t.x - textWidth(t.text) / 2).toBeGreaterThanOrEqual(end);
                end = t.x + textWidth(t.text) / 2;
            }
            expect(end).toBeLessThanOrEqual(width);
        }
    });

    it("names a frequency with its deviation", () => {
        expect(noteOf(440)).toBe("A4 +0¢");
        expect(noteOf(440 * 2 ** (10 / 1200))).toBe("A4 +10¢");
        expect(noteOf(261.6256 * 2 ** (-20 / 1200))).toBe("C4 −20¢");
    });
});
