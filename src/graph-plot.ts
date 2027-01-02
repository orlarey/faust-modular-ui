/*  graph-plot.ts
    A graph of a program, read and drawn on a canvas:

    - [style:wave], the default: an image of N values, which the program starts (an oscilloscope); a long one is drawn
      while it fills;
    - [style:spectrum]: the spectrum of the signal, read as it comes.

    Two metadata name a setting of the program that the drawing follows: [span:Time], the duration shown, in ms, and
    [level:Threshold], a level drawn as a dotted line.

    The host calls draw() at each image while the graph is seen, and stop() when it is not: nothing is read then.
*/

import { FFT_SIZE, GraphElement, missingElements, peakText, SpectrumAnalysis, spectrumElements, strongestPeak, Peak, waveElements } from "./graph-draw.js";
import { metaValue, UIItem } from "./ui-tree.js";

export interface GraphItem extends UIItem {
    size: number;
    min: number;
    max: number;
}

export type GraphReading = "image" | "stream";
export type GraphHandler = (values: Float32Array, lost: boolean) => void | Promise<unknown>;

// What gives the values of the graphs: a node of faustwasm, or anything that does the same.
export interface GraphSource {
    setGraphHandler(path: string, handler: GraphHandler | null, reading?: GraphReading): boolean;
    readonly sampleRate: number;
}

export interface GraphColors {
    line: string;
    text: string;
    font: string;
}

export const isGraph = (item: UIItem): item is GraphItem => item.type == "graph";
export const isSpectrum = (item: UIItem) => metaValue(item, "style")?.trim().toLowerCase() == "spectrum";

const WHITE = (opacity: number) => `rgba(255, 255, 255, ${opacity})`;
const WAVE_LINES = { major: WHITE(0.08), minor: WHITE(0.03), level: WHITE(0.2) };
const SPECTRUM_LINES = { major: WHITE(0.18), minor: WHITE(0.055), level: WHITE(0.2) };
const GAPS = 4;         // pieces of a stream that do not follow each other: the blocks are too large, the page is not late

// Draws the elements on a context set to CSS pixels.
export function paint(g: CanvasRenderingContext2D, elements: GraphElement[], colors: GraphColors, spectrum: boolean): void {
    const lines = spectrum ? SPECTRUM_LINES : WAVE_LINES;
    g.save();
    g.font = colors.font;
    g.textBaseline = "middle";
    for (const e of elements) {
        switch (e.kind) {
            case "line":
                g.strokeStyle = lines[e.role];
                g.lineWidth = 1;
                g.setLineDash(e.role == "level" ? [3, 3] : []);
                g.beginPath();
                g.moveTo(e.x0, e.y0);
                g.lineTo(e.x1, e.y1);
                g.stroke();
                break;
            case "curve":
                g.strokeStyle = colors.line;
                g.lineWidth = 1.5;
                g.setLineDash([]);
                g.beginPath();
                for (let i = 0; i < e.points.length; i += 2) g.lineTo(e.points[i], e.points[i + 1]);
                g.stroke();
                break;
            case "text":
                g.fillStyle = colors.text;
                g.textAlign = e.align;
                g.fillText(e.text, e.x, e.y);
                break;
            case "dot":
                g.fillStyle = colors.line;
                g.beginPath();
                g.arc(e.x, e.y, 3, 0, 2 * Math.PI);
                g.fill();
        }
    }
    g.restore();
}

export class GraphPlot {
    readonly spectrum: boolean;
    peak: Peak | null = null;                           // of the spectrum drawn
    private readonly fAnalysis: SpectrumAnalysis | null;
    private fImage: Float32Array | null = null;
    private fLevels: Float32Array | null = null;
    private fReading = false;
    private fFresh = false;
    private fGaps = 0;
    private fDrawn: (() => void) | null = null;         // the next image is asked for when this one is drawn

    // setting: the value of the setting of the program with this label, the nearest one in the groups of the graph
    constructor(readonly item: GraphItem, private readonly fSource: GraphSource, private readonly fSetting: (label: string) => number | undefined) {
        this.spectrum = isSpectrum(item);
        this.fAnalysis = this.spectrum ? new SpectrumAnalysis(FFT_SIZE) : null;
    }

    // log: the axis of the frequencies of a spectrum
    draw(g: CanvasRenderingContext2D, width: number, height: number, colors: GraphColors, log: boolean): void {
        this.read();
        const { item, fSource: { sampleRate } } = this;
        let elements: GraphElement[];
        if (!this.fAnalysis) {
            const { min, max, size } = item, values = this.fImage ?? [];
            elements = waveElements({ width, height, min, max, size, values, sampleRate, span: this.followed("span"), level: this.followed("level") });
        } else {
            const missing = this.fGaps >= GAPS;
            if (missing) this.fLevels = null;
            else if (this.fFresh && this.fAnalysis.ready) this.fLevels = this.fAnalysis.levels();
            this.fFresh = false;
            g.font = colors.font;
            const textWidth = (text: string) => g.measureText(text).width;
            elements = spectrumElements({ width, height, levels: this.fLevels, sampleRate, log, textWidth });
            if (missing) elements.push(...missingElements(item.size, width, height, textWidth));
            this.peak = this.fLevels && strongestPeak(this.fLevels, sampleRate);
        }
        paint(g, elements, colors, this.spectrum);
        this.fDrawn?.();
        this.fDrawn = null;
    }

    get peakText(): string { return this.peak ? peakText(this.peak) : ""; }

    private followed(key: string): number | undefined {
        const label = metaValue(this.item, key);
        return label ? this.fSetting(label) : undefined;
    }

    private read(): void {
        if (this.fReading) return;
        this.fReading = true;
        const analysis = this.fAnalysis, path = this.item.address!;
        if (analysis) {
            analysis.start();
            this.fLevels = null;
            this.fGaps = 0;
            this.fSource.setGraphHandler(path, (values, lost) => {
                if (lost) analysis.cut();
                this.fGaps = lost ? this.fGaps + 1 : 0;
                analysis.push(values);
                this.fFresh = true;
            }, "stream");
        } else {
            this.fImage = null;
            this.fSource.setGraphHandler(path, (values) => {
                this.fImage = values.slice();
                return new Promise<void>((drawn) => { this.fDrawn = drawn; });
            }, "image");
        }
    }

    // Reads nothing any more: the next draw() starts again, with new values.
    stop(): void {
        if (!this.fReading) return;
        this.fReading = false;
        try { this.fSource.setGraphHandler(this.item.address!, null); } catch { /* the source is destroyed */ }
        this.fDrawn?.();
        this.fDrawn = null;
    }
}
