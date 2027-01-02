/*  graph-draw.ts
    The drawing of a graph("label", N, min, max), as a list of simple elements: lines, a curve, texts, a dot. It gets the
    values, the size of the drawing and the settings followed; it knows no graphic library, and draws nothing.

    The places are in pixels from the top left corner. The same computations exist in C++ for the applications of Faust:
    both are tested with the cases of tests/fixtures/graph.json.
*/

export type GraphElement =
    | { kind: "line"; x0: number; y0: number; x1: number; y1: number; role: LineRole }
    | { kind: "curve"; points: number[] }                               // x0, y0, x1, y1...
    | { kind: "text"; x: number; y: number; align: TextAlign; text: string }    // y: the middle of its height
    | { kind: "dot"; x: number; y: number };

export type LineRole = "major" | "minor" | "level";     // level: a dotted line
export type TextAlign = "left" | "center" | "right";
export type TextWidth = (text: string) => number;

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const pixel = (v: number) => Math.floor(v) + 0.5;       // a line of one pixel is drawn in the middle of it

/********************************************************************
***************************** THE WAVE ******************************
********************************************************************/
export interface Wave {
    width: number;
    height: number;
    min: number;
    max: number;
    size: number;                       // N
    values: ArrayLike<number>;          // less than N while the capture fills
    sampleRate: number;
    span?: number;                      // ms
    level?: number;
}

// The height of a value: min at the bottom and max at the top, with a margin of 5 %; min for what is not a number.
export function yOfValue(v: number, { min, max, height }: { min: number; max: number; height: number }): number {
    const u = (v - min) / (max - min);
    return (0.95 - 0.9 * (u > 0 ? Math.min(u, 1) : 0)) * height;
}

// The number of values that the width stands for.
export function shownValues({ size, span, sampleRate }: Pick<Wave, "size" | "span" | "sampleRate">): number {
    return span === undefined ? size : clamp(Math.floor((span / 1000) * sampleRate + 0.5), 2, size);
}

export function waveElements(wave: Wave): GraphElement[] {
    const { width, height, values, level } = wave;
    const out: GraphElement[] = [];
    // 4 divisions each way, 5 parts in each
    for (const major of [false, true]) {
        for (let i = 1; i < 20; i++) {
            if ((i % 5 == 0) != major) continue;
            const x = pixel((i * width) / 20), y = pixel((i * height) / 20), role = major ? "major" : "minor";
            out.push({ kind: "line", x0: x, y0: 0, x1: x, y1: height, role }, { kind: "line", x0: 0, y0: y, x1: width, y1: y, role });
        }
    }
    if (level !== undefined) {
        const y = yOfValue(level, wave);
        out.push({ kind: "line", x0: 0, y0: y, x1: width, y1: y, role: "level" });
    }
    const shown = shownValues(wave), count = Math.min(shown, values.length);
    if (count == 0) return out;
    const step = width / Math.max(1, shown - 1), points: number[] = [];
    if (shown <= 4 * width) {
        for (let i = 0; i < count; i++) points.push(i * step, yOfValue(values[i], wave));
    } else {
        // the lowest and the highest value of each half pixel
        const columns = Math.floor(2 * width);
        for (let c = 0; c < columns; c++) {
            const from = Math.floor((c * shown) / columns), to = Math.min(count, Math.floor(((c + 1) * shown) / columns));
            if (from >= to) break;
            let low = values[from], high = low;
            for (let i = from + 1; i < to; i++) {
                if (values[i] < low) low = values[i];
                if (values[i] > high) high = values[i];
            }
            points.push(from * step, yOfValue(low, wave), from * step, yOfValue(high, wave));
        }
    }
    out.push({ kind: "curve", points });
    return out;
}

/********************************************************************
*************************** THE SPECTRUM ****************************
********************************************************************/
export const FFT_SIZE = 8192;
export const FLOOR_DB = -110;
const LOWEST = 20;                      // Hz, the start of the logarithmic axis
const PEAK_DB = FLOOR_DB + 30;          // a peak under it does not stand out

// The spectrum of a signal received in pieces: the last `size` values (a power of 2) under a Blackman window, the
// magnitudes smoothed from an image to the next one, in dB. A sine of amplitude 1 is at 0 dB.
export class SpectrumAnalysis {
    private readonly fRing: Float32Array;
    private fAt = 0;                    // where the next value goes: the oldest one
    private fCount = 0;
    private readonly fWindow: Float64Array;
    private readonly fSmoothed: Float64Array;
    private readonly fRe: Float64Array;
    private readonly fIm: Float64Array;
    private readonly fCos: Float64Array;
    private readonly fSin: Float64Array;
    private readonly fReversed: Uint32Array;

    constructor(readonly size: number = FFT_SIZE, private readonly fSmoothing: number = 0.5) {
        const angle = (i: number) => (2 * Math.PI * i) / size;
        this.fRing = new Float32Array(size);
        this.fWindow = Float64Array.from({ length: size }, (_, i) => 0.42 - 0.5 * Math.cos(angle(i)) + 0.08 * Math.cos(2 * angle(i)));
        this.fSmoothed = new Float64Array(size / 2);
        this.fRe = new Float64Array(size);
        this.fIm = new Float64Array(size);
        this.fCos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos(angle(i)));
        this.fSin = Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin(angle(i)));
        const bits = Math.log2(size);
        this.fReversed = Uint32Array.from({ length: size }, (_, i) => {
            let r = 0;
            for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
            return r;
        });
    }

    // The values that follow those already there.
    push(values: ArrayLike<number>): void {
        for (let i = 0; i < values.length; i++) {
            this.fRing[this.fAt] = values[i];
            this.fAt = (this.fAt + 1) % this.size;
        }
        this.fCount = Math.min(this.size, this.fCount + values.length);
    }

    // Values are missing after those already there: a window over the gap would show frequencies that are not there.
    cut(): void { this.fCount = 0; }

    // A new signal: nothing is left of the one before.
    start(): void {
        this.cut();
        this.fSmoothed.fill(0);
    }

    // A whole window is there.
    get ready(): boolean { return this.fCount == this.size; }

    // The levels of the bins 0 to size/2 - 1; to be called once per image, for the smoothing.
    levels(): Float32Array {
        const { size, fRe: re, fIm: im, fReversed: reversed, fCos: cos, fSin: sin, fSmoothed: smoothed } = this;
        for (let i = 0; i < size; i++) {
            re[reversed[i]] = this.fRing[(this.fAt + i) % size] * this.fWindow[i];
            im[i] = 0;
        }
        for (let half = 1; half < size; half *= 2) {
            const step = size / (2 * half);
            for (let start = 0; start < size; start += 2 * half) {
                for (let k = 0; k < half; k++) {
                    const a = start + k, b = a + half, c = cos[k * step], s = sin[k * step];
                    const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
                    re[b] = re[a] - x; im[b] = im[a] - y;
                    re[a] += x; im[a] += y;
                }
            }
        }
        const out = new Float32Array(size / 2);
        for (let k = 0; k < size / 2; k++) {
            const magnitude = Math.sqrt(re[k] * re[k] + im[k] * im[k]) / (0.21 * size);
            const previous = Number.isFinite(smoothed[k]) ? smoothed[k] : 0;
            smoothed[k] = this.fSmoothing * previous + (1 - this.fSmoothing) * magnitude;
            out[k] = 20 * Math.log10(smoothed[k]);
        }
        return out;
    }
}

export interface Peak { freq: number; db: number }

export interface Spectrum {
    width: number;
    height: number;
    levels: ArrayLike<number> | null;   // of the bins, in dB; null: none yet, the axes alone
    sampleRate: number;
    log: boolean;                       // the axis of the frequencies
    textWidth: TextWidth;
}

// The axis of the frequencies, from 20 Hz when it is logarithmic, from 0 when it is linear.
export const xOfFreq = (f: number, { log, width, sampleRate }: Pick<Spectrum, "log" | "width" | "sampleRate">) =>
    (log ? Math.log(f / LOWEST) / Math.log(sampleRate / 2 / LOWEST) : f / (sampleRate / 2)) * width;
export const freqOfX = (x: number, { log, width, sampleRate }: Pick<Spectrum, "log" | "width" | "sampleRate">) =>
    log ? LOWEST * Math.pow(sampleRate / 2 / LOWEST, x / width) : (x / width) * (sampleRate / 2);

const yOfLevel = (db: number, height: number) => (clamp(db, FLOOR_DB, 0) / FLOOR_DB) * height;

// The level of a bin: the floor for what is under it or is not a number.
const levelAt = (levels: ArrayLike<number>, bin: number) => {
    const v = levels[clamp(bin, 1, levels.length - 1)];
    return v > FLOOR_DB ? v : FLOOR_DB;
};

// The strongest bin from 20 Hz, its frequency refined by a parabola through its neighbours; null if none stands out.
export function strongestPeak(levels: ArrayLike<number>, sampleRate: number): Peak | null {
    const bin = sampleRate / 2 / levels.length;
    let best = Math.max(1, Math.ceil(LOWEST / bin));
    for (let i = best + 1; i < levels.length - 1; i++) if (levelAt(levels, i) > levelAt(levels, best)) best = i;
    const a = levelAt(levels, best - 1), b = levelAt(levels, best), c = levelAt(levels, best + 1);
    if (b <= PEAK_DB) return null;
    const curve = a - 2 * b + c, d = curve != 0 ? clamp((0.5 * (a - c)) / curve, -0.5, 0.5) : 0;
    return { freq: (best + d) * bin, db: b - 0.25 * (a - c) * d };
}

const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

// The nearest note of a frequency, and the deviation in cents: "A4 +2¢".
export function noteOf(f: number): string {
    const m = 69 + 12 * Math.log2(f / 440), n = Math.floor(m + 0.5), cents = Math.floor((m - n) * 100 + 0.5);
    return `${NOTES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1} ${cents >= 0 ? "+" : "−"}${Math.abs(cents)}¢`;
}

export function peakText({ freq, db }: Peak): string {
    return `${freq.toFixed(freq < 1000 ? 1 : 0)} Hz · ${noteOf(freq)} · ${db.toFixed(1)} dB`;
}

// The level of each half pixel: the highest of the bins it covers, so that a peak keeps its height; between two bins,
// on the line from one to the other.
export function columnLevels(levels: ArrayLike<number>, axis: Pick<Spectrum, "log" | "width" | "sampleRate">): Float32Array {
    const { width, sampleRate } = axis, bin = sampleRate / 2 / levels.length, columns = Math.max(1, Math.floor(2 * width));
    return Float32Array.from({ length: columns }, (_, c) => {
        const from = freqOfX((c * width) / columns, axis) / bin, to = freqOfX(((c + 1) * width) / columns, axis) / bin;
        const first = Math.max(1, Math.ceil(from)), last = Math.min(levels.length - 1, Math.floor(to));
        if (first <= last) {
            let db = FLOOR_DB;
            for (let i = first; i <= last; i++) db = Math.max(db, levelAt(levels, i));
            return db;
        }
        const at = (from + to) / 2, k = Math.floor(at), t = at - k;
        return (1 - t) * levelAt(levels, k) + t * levelAt(levels, k + 1);
    });
}

const LOG_TICKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const LINEAR_TICKS = [0, 1000, 2000, 5000, 10000, 15000, 20000];
const WORD = 50;        // at the top right, the word that changes the axis: no name of an octave there

export function spectrumElements(spectrum: Spectrum): GraphElement[] {
    const { width, height, levels, sampleRate, log, textWidth } = spectrum;
    const lines: GraphElement[] = [], texts: GraphElement[] = [];
    const vertical = (x: number, role: LineRole) => lines.push({ kind: "line", x0: x, y0: 0, x1: x, y1: height, role });
    for (let db = -20; db > FLOOR_DB; db -= 20) {
        const y = pixel(yOfLevel(db, height));
        lines.push({ kind: "line", x0: 0, y0: y, x1: width, y1: y, role: "minor" });
        texts.push({ kind: "text", x: 3, y: y - 7, align: "left", text: `${db} dB` });
    }
    if (log) {
        // a line for each semitone when there is room for it, the octaves with their names
        const first = Math.ceil(69 + 12 * Math.log2(LOWEST / 440)), last = Math.floor(69 + 12 * Math.log2(sampleRate / 2 / 440));
        const all = width >= 3 * (last - first + 1);
        for (let m = first; m <= last; m++) {
            const octave = m % 12 == 0;
            if (!octave && !all) continue;
            const x = pixel(xOfFreq(440 * Math.pow(2, (m - 69) / 12), spectrum));
            vertical(x, octave ? "major" : "minor");
            if (octave && x < width - WORD) texts.push({ kind: "text", x: x + 2, y: 8, align: "left", text: `C${m / 12 - 1}` });
        }
    } else {
        for (let i = 1; i < 10; i++) vertical(pixel((i * width) / 10), "minor");
    }
    // the frequencies along the bottom; one that would touch the one before is left out
    let end = -Infinity;
    for (const f of log ? LOG_TICKS : LINEAR_TICKS) {
        if (f > sampleRate / 2) break;
        const text = f >= 1000 ? `${f / 1000}k` : String(f), size = textWidth(text);
        const x = clamp(xOfFreq(f, spectrum) - size / 2, 3, Math.max(3, width - size - 3));
        if (x < end + 6) continue;
        texts.push({ kind: "text", x: x + size / 2, y: height - 7, align: "center", text });
        end = x + size;
    }
    const out = [...lines, ...texts];
    if (!levels) return out;
    const db = columnLevels(levels, spectrum), points: number[] = [];
    db.forEach((v, c) => points.push(((c + 0.5) * width) / db.length, yOfLevel(v, height)));
    out.push({ kind: "curve", points });
    const peak = strongestPeak(levels, sampleRate);
    if (peak) {
        out.push({ kind: "dot", x: xOfFreq(peak.freq, spectrum), y: yOfLevel(peak.db, height) });
        out.push({ kind: "text", x: width - 4, y: 20, align: "right", text: peakText(peak) });
    }
    return out;
}

// Why there is no spectrum: the values that come between two readings do not fit in the graph, and some are lost.
export function missingElements(size: number, width: number, height: number, textWidth: TextWidth): GraphElement[] {
    const rows: string[] = [];
    for (const word of `no spectrum: the audio blocks are larger than ${size} values`.split(" ")) {
        const longer = rows.length > 0 ? `${rows[rows.length - 1]} ${word}` : word;
        if (rows.length > 0 && textWidth(longer) <= width - 8) rows[rows.length - 1] = longer;
        else rows.push(word);
    }
    return rows.map((text, i) => ({ kind: "text", x: width / 2, y: height / 2 + (i - (rows.length - 1) / 2) * 13, align: "center", text }));
}
