/*  controls.ts
    The controls of a program, each one drawn in its parts: a name, a body, and sometimes a value. A control knows its
    sizes (measure) and puts its parts where it is told (place); the rules are in placement.ts.

    The value of a control is kept as it was given: the position of a slider or the angle of a knob only shows it. The
    user changes it by the elements of the browser (range, checkbox, select...), often invisible over their drawing: the
    keyboard and the screen readers work with them.
*/

import { choicesOf, hasStyle } from "./choices.js";
import { GraphItem, GraphPlot, GraphSource, isGraph } from "./graph-plot.js";
import { AMBER, css, levelColor, Meter } from "./meter.js";
import { ControlMeasure, ControlPlace, PlacementConstants, Rect } from "./placement.js";
import { decimals, positionOf, SliderRange, sliderRange, sliderSteps, typedValue, valueAt } from "./slider-scale.js";
import { metaValue, UIItem } from "./ui-tree.js";

export type Change = (value: number) => void;

interface Parts {
    name: HTMLElement | null;
    body: HTMLElement;
    value: HTMLElement | null;
}

const px = (v: number) => `${Math.round(v * 100) / 100}px`;

export function putAt(e: HTMLElement, r: Rect): void {
    e.style.left = px(r.x);
    e.style.top = px(r.y);
    e.style.width = px(r.width);
    e.style.height = px(r.height);
}

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
}

const GENERATED_NAME = /^(0x[0-9a-f]+)?$/i;

export abstract class Control {
    readonly element: HTMLElement;
    readonly name: HTMLElement | null;
    readonly vertical: boolean;
    protected value: HTMLElement | null = null;
    protected body!: HTMLElement;
    protected longest = "";                     // the widest text of the value
    private fWritten: string | null = null;     // the value, while the widest one is measured

    constructor(readonly item: UIItem, kind: string) {
        this.element = make("div", `control ${kind}`);
        this.element.dataset.path = item.address ?? "";
        this.vertical = item.type == "vslider" || item.type == "vbargraph" || item.type == "nentry";
        const label = item.label.trim();
        this.name = GENERATED_NAME.test(label) ? null : make("span", "name", label);
        if (this.name) this.element.append(this.name);
        const tooltip = metaValue(item, "tooltip");
        if (tooltip) this.element.title = tooltip;
    }

    // Shows a value, given by the program.
    abstract show(value: number): void;

    // The size of the body, with the height of its axis when it is not in its middle.
    protected bodySize(): { width: number; height: number; axis?: number } {
        return { width: this.body.offsetWidth + 1, height: this.body.offsetHeight };    // rounded: a text is never cut
    }

    // Before the sizes are read, for all the controls: the page is laid out once.
    prepare(): void {
        if (!this.value || this.value.querySelector("input")) return;
        this.fWritten = this.value.textContent;
        this.value.textContent = this.longest;
    }

    restore(): void {
        if (this.fWritten !== null) this.value!.textContent = this.fWritten;
        this.fWritten = null;
    }

    measure(_: PlacementConstants): ControlMeasure {
        const { width, height, axis } = this.bodySize();
        return {
            name: this.name ? this.name.offsetWidth + 1 : 0,
            body: { width, height }, axis: axis ?? height / 2, centred: true,
            value: this.value ? this.value.offsetWidth + 1 : 0,
            valuePlace: this.value ? "below" : "none",
            extensible: "no",
        };
    }

    // The place of the control, from the corner of the settings; returns the one of the body, from that of the control.
    place(place: ControlPlace): Rect {
        const inside = (r: Rect): Rect => ({ ...r, x: r.x - place.rect.x, y: r.y - place.rect.y });
        putAt(this.element, place.rect);
        if (this.name) {
            this.name.hidden = !place.name;             // that of a page is on its tab
            if (place.name) putAt(this.name, inside(place.name));
        }
        if (this.value && place.value) putAt(this.value, inside(place.value));
        const body = inside(place.body);
        putAt(this.body, body);
        return body;
    }

    dispose(): void { /* nothing */ }
}

/********************************************************************
********************* THE CONTROLS OF THE USER **********************
********************************************************************/
abstract class Input extends Control {
    protected current: number;

    constructor(item: UIItem, kind: string, protected readonly change: Change) {
        super(item, kind);
        this.current = Number(item.init ?? 0);
    }

    // Changed by the user.
    protected set(value: number): void {
        if (value == this.current) { this.draw(); return; }
        this.current = value;
        this.draw();
        this.change(value);
    }

    show(value: number): void {
        if (!Number.isFinite(value) || value == this.current || this.held) return;
        this.current = value;
        this.draw();
    }

    // The user has it in hand: what the program says of it, a little late, would shake it.
    protected get held(): boolean { return false; }

    protected abstract draw(): void;
}

// A button: 1 while it is pressed, by the pointer or by the keyboard.
class Button extends Input {
    private readonly fButton = make("button", "body");

    constructor(item: UIItem, change: Change) {
        super(item, "button", change);
        this.current = 0;
        const button = this.body = this.fButton;
        button.type = "button";
        button.setAttribute("aria-label", item.label);
        this.element.append(button);
        button.addEventListener("pointerdown", (e) => {
            if (e.pointerType == "mouse" && e.button != 0) return;
            button.setPointerCapture(e.pointerId);
            button.focus({ preventScroll: true });
            this.set(1);
        });
        button.addEventListener("mousedown", (e) => e.preventDefault());        // Safari would take the focus away
        const up = () => this.set(0);
        for (const type of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) button.addEventListener(type, up);
        const key = (e: KeyboardEvent) => e.key == " " || e.key == "Enter";
        // the event is taken: a host that has a shortcut on the same key leaves it alone
        button.addEventListener("keydown", (e) => {
            if (!key(e)) return;
            e.preventDefault();
            if (!e.repeat) this.set(1);
        });
        button.addEventListener("keyup", (e) => { if (key(e)) this.set(0); });
        button.addEventListener("contextmenu", (e) => e.preventDefault());      // a long press on a touch screen
    }

    protected bodySize() { return { width: 36, height: 36 }; }

    protected draw(): void { this.element.classList.toggle("on", this.current >= 0.5); }
}

class Checkbox extends Input {
    private readonly fInput = make("input");

    constructor(item: UIItem, change: Change) {
        super(item, "checkbox", change);
        this.fInput.type = "checkbox";
        this.fInput.setAttribute("aria-label", item.label);
        this.body = make("label", "body");
        this.body.append(this.fInput);
        this.element.append(this.body);
        this.name?.addEventListener("click", () => this.fInput.click());
        this.fInput.addEventListener("change", () => this.set(this.fInput.checked ? 1 : 0));
        this.draw();
    }

    protected bodySize() { return { width: 32, height: 32 }; }

    measure(k: PlacementConstants): ControlMeasure {
        const m = super.measure(k);
        return { ...m, aside: 2 * k.side + k.asideName + 2 + m.name };       // in a list, the names are on the right
    }

    protected draw(): void {
        this.fInput.checked = this.current >= 0.5;
        this.element.classList.toggle("on", this.fInput.checked);
    }
}

// What has a range: the position is that of the slider of the browser.
abstract class Ranged extends Input {
    protected readonly range: SliderRange;
    protected readonly digits: number;
    protected readonly unit: string;

    constructor(item: UIItem, kind: string, change: Change) {
        super(item, kind, change);
        this.range = sliderRange({ min: item.min ?? 0, max: item.max ?? 1, step: item.step ?? 0, meta: item.meta });
        this.digits = decimals(item.step);
        this.unit = (metaValue(item, "unit") ?? "").trim();
    }

    protected text(value: number): string {
        return value.toFixed(this.digits) + (this.unit ? " " + this.unit : "");
    }

    protected get at(): number { return positionOf(this.range, this.current) / sliderSteps(this.range); }

    // The value at a position, without the noise of the last digits: 0.3, not 0.30000000000000004.
    protected atPosition(position: number): number {
        return Number(valueAt(this.range, position).toFixed(Math.max(this.digits, 6)));
    }

    protected typed(text: string): void {
        const v = Number(text.trim().replace(",", "."));
        if (text.trim() != "" && Number.isFinite(v)) this.set(Number(typedValue(this.range, v).toFixed(Math.max(this.digits, 6))));
        else this.draw();
    }
}

// A slider or a knob: the slider of the browser, not seen, its drawing, and its value, that can be typed.
abstract class Slider extends Ranged {
    protected readonly input = make("input");
    private fHeld = false;

    constructor(item: UIItem, kind: string, change: Change) {
        super(item, kind, change);
        const { input } = this;
        input.type = "range";
        input.min = "0";
        input.max = String(sliderSteps(this.range));
        input.step = "1";
        input.setAttribute("aria-label", item.label);
        input.addEventListener("input", () => this.set(this.atPosition(Number(input.value))));
        input.addEventListener("pointerdown", () => this.hold(true));
        for (const type of ["pointerup", "pointercancel", "blur"]) input.addEventListener(type, () => this.hold(false));
        this.value = make("span", "value");
        const ends = [this.text(this.range.min), this.text(this.range.max)];
        this.longest = ends[0].length > ends[1].length ? ends[0] : ends[1];
        this.editable(this.value);
    }

    protected hold(held: boolean): void { this.fHeld = held; }
    protected get held(): boolean { return this.fHeld; }

    // A double click on the value: a text field in its place. Enter or a click elsewhere sets the value, Escape gives up.
    private editable(value: HTMLElement): void {
        value.addEventListener("dblclick", () => {
            if (value.querySelector("input")) return;
            const field = make("input");
            field.type = "text";
            field.inputMode = "decimal";
            field.spellcheck = false;
            field.value = this.current.toFixed(this.digits);
            value.replaceChildren(field);
            field.focus();
            field.select();
            let done = false;
            const finish = (commit: boolean) => {
                if (done) return;
                done = true;
                const { value: text } = field;
                value.textContent = "";
                if (commit) this.typed(text); else this.draw();
            };
            field.addEventListener("keydown", (e) => {
                e.stopPropagation();            // as in Entry
                if (e.key == "Enter") finish(true);
                else if (e.key == "Escape") finish(false);
            });
            field.addEventListener("blur", () => finish(true));
        });
    }

    protected draw(): void {
        this.input.value = String(positionOf(this.range, this.current));
        this.input.setAttribute("aria-valuetext", this.text(this.current));
        this.element.style.setProperty("--at", this.at.toFixed(4));
        if (this.value && !this.value.querySelector("input")) this.value.textContent = this.text(this.current);
    }
}

// A slider: eleven marks on each side of a slot, and a cap.
class Fader extends Slider {
    constructor(item: UIItem, change: Change) {
        super(item, item.type == "vslider" ? "fader vertical" : "fader", change);
        this.body = make("div", "body");
        this.body.innerHTML = `<i class="rail"></i><i class="marks">${Array.from({ length: 11 }, (_, i) => `<b style="--mark:${i / 10}"${i % 5 == 0 ? ' class="major"' : ""}></b>`).join("")}</i><i class="cap"></i>`;
        this.element.append(this.value!, this.body, this.input);
        this.draw();
    }

    protected bodySize() { return this.vertical ? { width: 44, height: 170 } : { width: 170, height: 38 }; }

    measure(k: PlacementConstants): ControlMeasure {
        const m = super.measure(k);
        return this.vertical ? { ...m, centred: false, extensible: "height" } : { ...m, valuePlace: "nameLine", extensible: "width" };
    }

    // The slider of the browser is a little shorter than the drawing: the places of its thumb are those of the cap.
    place(place: ControlPlace): Rect {
        const r = super.place(place);
        putAt(this.input, this.vertical ? { ...r, y: r.y + 4, height: r.height - 8 } : { ...r, x: r.x + 4, width: r.width - 8 });
        return r;
    }
}

const TURN = 200;           // px of a vertical drag for the whole range, ten times more with Shift

// A knob: a vertical drag turns it, a double click sets it back to its initial value. The positions of the slider (a
// logarithmic scale included) are its angles, from -150° to 150°.
class Knob extends Slider {
    private readonly fSize: number;

    constructor(item: UIItem, change: Change) {
        super(item, "knob", change);
        const size = Number(metaValue(item, "size") ?? 0);
        this.fSize = Math.round(60 * Math.pow(2, Number.isFinite(size) ? size : 0));
        const body = this.body = make("div", "body");
        body.innerHTML = '<svg viewBox="0 0 60 60"><path d="M30 7.7V22.7"/></svg>';
        this.element.append(this.input, body, this.value!);
        let drag: { y: number; position: number } | null = null;
        const steps = sliderSteps(this.range);
        body.addEventListener("pointerdown", (e) => {
            if (drag || (e.pointerType == "mouse" && e.button != 0)) return;
            e.preventDefault();
            body.setPointerCapture(e.pointerId);
            this.input.focus({ preventScroll: true });
            this.hold(true);
            drag = { y: e.clientY, position: positionOf(this.range, this.current) };
        });
        body.addEventListener("pointermove", (e) => {
            if (!drag || !body.hasPointerCapture(e.pointerId)) return;
            // by steps from the previous position: pressing or releasing Shift does not jump
            drag.position = Math.min(steps, Math.max(0, drag.position + (drag.y - e.clientY) / (e.shiftKey ? 10 * TURN : TURN) * steps));
            drag.y = e.clientY;
            const position = Math.round(drag.position);
            if (position != positionOf(this.range, this.current)) this.set(this.atPosition(position));
        });
        const end = () => { drag = null; this.hold(false); };
        for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) body.addEventListener(type, end);
        body.addEventListener("dblclick", () => this.set(Number(item.init ?? 0)));
        this.draw();
    }

    protected bodySize() { return { width: this.fSize, height: this.fSize }; }

    place(place: ControlPlace): Rect {
        const r = super.place(place);
        putAt(this.input, r);
        return r;
    }
}

// A number: typed, or changed step by step with its two arrows.
class Entry extends Ranged {
    private readonly fInput = make("input");

    constructor(item: UIItem, change: Change) {
        super(item, "entry", change);
        const input = this.fInput, body = this.body = make("div", "body");
        input.type = "number";
        input.min = String(this.range.min);
        input.max = String(this.range.max);
        input.step = String(this.range.step);
        input.setAttribute("aria-label", item.label);
        input.addEventListener("change", () => this.typed(input.value));
        input.addEventListener("keydown", (e) => {
            e.stopPropagation();                // out of the shadow root, nothing says that a text is typed
            if (e.key == "Enter") input.blur();
        });
        body.append(input);
        if (this.unit) body.append(make("span", "unit", this.unit));
        body.addEventListener("pointerdown", (e) => {
            if (e.target == input || (e.pointerType == "mouse" && e.button != 0)) return;
            e.preventDefault();
            if (e.offsetX < body.offsetWidth - 20) input.focus();
            else this.typed(String(this.current + (e.offsetY < body.offsetHeight / 2 ? 1 : -1) * this.range.step));
        });
        this.element.append(body);
        this.draw();
    }

    protected draw(): void { this.fInput.value = this.current.toFixed(this.digits); }
}

// A menu or a list of choices: the one nearest to the value is shown.
class Choice extends Ranged {
    private readonly fSelect: HTMLSelectElement | null = null;
    private readonly fRadios: HTMLInputElement[] = [];
    private readonly fValues: number[];

    constructor(item: UIItem, change: Change, choices: NonNullable<ReturnType<typeof choicesOf>>) {
        super(item, choices.kind + (item.type != "hslider" ? " vertical" : ""), change);
        this.fValues = choices.items.map((c) => c.value);
        if (choices.kind == "menu") {
            const select = this.fSelect = make("select", "body");
            select.setAttribute("aria-label", item.label);
            choices.items.forEach((c, i) => select.append(new Option(c.label, String(i))));
            select.addEventListener("change", () => this.set(this.fValues[Number(select.value)]));
            this.body = select;
        } else {
            this.body = make("div", "body");
            this.body.setAttribute("role", "radiogroup");
            this.body.setAttribute("aria-label", item.label);
            const group = "r" + Math.random().toString(36).slice(2);
            choices.items.forEach((c, i) => {
                const label = make("label"), radio = make("input");
                radio.type = "radio";
                radio.name = group;
                radio.addEventListener("change", () => { if (radio.checked) this.set(this.fValues[i]); });
                label.append(radio, c.label);
                this.body.append(label);
                this.fRadios.push(radio);
            });
        }
        this.element.append(this.body);
        this.draw();
    }

    measure(k: PlacementConstants): ControlMeasure {
        const m = super.measure(k);
        return this.fRadios.length > 0 && this.vertical ? { ...m, centred: false } : m;
    }

    protected draw(): void {
        let nearest = 0;
        this.fValues.forEach((v, i) => { if (Math.abs(v - this.current) < Math.abs(this.fValues[nearest] - this.current)) nearest = i; });
        if (this.fSelect) this.fSelect.value = String(nearest);
        this.fRadios.forEach((r, i) => { r.checked = i == nearest; });
    }
}

/********************************************************************
********************** WHAT THE PROGRAM SHOWS ***********************
********************************************************************/
// A bargraph is drawn once per image, whatever the number of values received.
abstract class Output extends Control {
    protected readonly min: number;
    protected readonly max: number;
    protected readonly unit: string;
    private fFrame = 0;
    private fValue = NaN;

    constructor(item: UIItem, kind: string) {
        super(item, kind);
        this.min = Number(item.min ?? 0);
        this.max = Number(item.max ?? 1);
        this.unit = (metaValue(item, "unit") ?? "").trim();
    }

    protected get dB(): boolean { return this.unit.toLowerCase() == "db"; }

    show(value: number): void {
        this.fValue = value;
        this.fFrame ||= requestAnimationFrame(() => {
            this.fFrame = 0;
            this.draw(this.fValue);
        });
    }

    dispose(): void { cancelAnimationFrame(this.fFrame); }

    protected level(v: number): string {
        return (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)) + (this.unit ? " " + this.unit : "");
    }

    // The value under or beside the body.
    protected withValue(): void {
        this.value = make("span", "value", "–");
        const { min, max } = this;
        const texts = [Math.min(Math.max(min, -99.99), max), Math.max(Math.min(max, 99.99), min), min, max].map((v) => this.level(v));
        this.longest = texts.reduce((a, b) => b.length > a.length ? b : a);
        this.element.append(this.value);
    }

    protected draw(value: number): void {
        if (this.value) this.value.textContent = Number.isFinite(value) ? this.level(value) : "–";
    }
}

class Bar extends Output {
    private readonly fMeter: Meter;

    constructor(item: UIItem) {
        super(item, item.type == "vbargraph" ? "bar vertical" : "bar");
        this.withValue();
        this.fMeter = new Meter(this.min, this.max, this.dB, this.vertical);
        this.body = this.fMeter.element;
        this.element.append(this.body);
    }

    protected bodySize() { return this.fMeter.size(); }

    measure(k: PlacementConstants): ControlMeasure {
        const m = super.measure(k);
        return this.vertical ? { ...m, centred: false, extensible: "height" } : { ...m, valuePlace: "nameLine", extensible: "width" };
    }

    place(place: ControlPlace): Rect {
        const r = super.place(place);
        this.fMeter.layout(r.width, r.height);
        return r;
    }

    protected draw(value: number): void {
        super.draw(value);
        this.fMeter.set(value);
    }
}

// A light: brighter with the value, or, in dB, of the colour of the level.
class Led extends Output {
    constructor(item: UIItem) {
        super(item, "led");
        this.body = make("div", "body");
        this.body.append(make("i"));
        this.element.append(this.body);
        if (this.vertical) this.withValue();
        this.draw(this.min);
    }

    protected bodySize() { return { width: 28, height: 28 }; }

    protected draw(value: number): void {
        super.draw(value);
        const { min, max } = this;
        const v = max != min && Number.isFinite(value) ? (value - min) / (max - min) : 0;
        const level = !this.dB ? v : value > -10 || min >= -10 ? Number(v > 0) : (value - min) / (-10 - min);
        this.body.style.setProperty("--light", css(this.dB ? levelColor(value) : AMBER));
        this.body.style.setProperty("--on", Math.min(1, Math.max(0, level)).toFixed(3));
    }
}

// The value alone, with six digits, on a display.
class Readout extends Output {
    constructor(item: UIItem) {
        super(item, "readout");
        this.body = make("div", "body", this.write(this.min));
        this.element.append(this.body);
    }

    private write(v: number): string {
        return String(Number(v.toPrecision(6))) + (this.unit ? " " + this.unit : "");
    }

    // The widest value: with all its digits, at the ends of the range, and near 0 if it is in the range.
    private widest(): string {
        const { min, max } = this;
        const values = [min, max, min + (max - min) * 0.4142136, max - (max - min) * 0.4142136];
        if (min <= 0 && max > 0) values.push(1.414214e-38);
        if (min < 0 && max >= 0) values.push(-1.414214e-38);
        return values.map((v) => this.write(v)).reduce((a, b) => b.length > a.length ? b : a);
    }

    prepare(): void { this.body.dataset.shown = this.body.textContent ?? ""; this.body.textContent = this.widest(); }
    restore(): void { this.body.textContent = this.body.dataset.shown ?? ""; delete this.body.dataset.shown; }

    protected draw(value: number): void { this.body.textContent = Number.isFinite(value) ? this.write(value) : "–"; }
}

// What a graph needs: its values, the settings its drawing follows, and the axis of its frequencies, which belongs to the
// panel and not to the program.
export interface GraphHost {
    source: GraphSource;
    setting(label: string, near: string): number | undefined;
    linear: Set<string>;
}

const GRAPH = { width: 320, height: 140 };

// An oscilloscope or a spectrum (graph-plot.ts), on a display. It is drawn at each image of the page while it is seen: in
// a page of tabs not shown, out of the window or in a hidden page, it reads nothing.
class Graph extends Control {
    private readonly fCanvas = make("canvas");
    private readonly fPlot: GraphPlot;
    private readonly fSeen: IntersectionObserver;
    private readonly fEvents = new AbortController();
    private fFrame = 0;
    private fVisible = false;

    constructor(item: GraphItem, private readonly fHost: GraphHost) {
        super(item, "graph");
        const address = item.address!;
        this.fPlot = new GraphPlot(item, fHost.source, (label) => fHost.setting(label, address));
        this.body = make("div", "body");
        this.fCanvas.setAttribute("role", "img");
        this.fCanvas.setAttribute("aria-label", item.label);
        this.body.append(this.fCanvas);
        if (this.fPlot.spectrum) this.body.append(this.axis(address));
        this.element.append(this.body);
        this.fSeen = new IntersectionObserver((entries) => {
            this.fVisible = entries[entries.length - 1].isIntersecting;
            this.run();
        });
        this.fSeen.observe(this.fCanvas);
        document.addEventListener("visibilitychange", () => this.run(), { signal: this.fEvents.signal });
    }

    // The word that changes the axis of the frequencies.
    private axis(address: string): HTMLElement {
        const { linear } = this.fHost, button = make("button", "axis");
        const write = () => { button.textContent = linear.has(address) ? "lin" : "log"; };
        button.type = "button";
        button.title = "Axis of the frequencies";
        button.addEventListener("click", () => {
            if (!linear.delete(address)) linear.add(address);
            write();
        });
        write();
        return button;
    }

    show(): void { /* its values come from the source */ }

    protected bodySize() { return GRAPH; }

    measure(k: PlacementConstants): ControlMeasure {
        return { ...super.measure(k), valuePlace: "nameLine", extensible: "width" };
    }

    private run(): void {
        cancelAnimationFrame(this.fFrame);
        if (this.fVisible && !document.hidden) this.fFrame = requestAnimationFrame(() => this.draw());
        else this.fPlot.stop();
    }

    private draw(): void {
        const canvas = this.fCanvas, width = canvas.clientWidth, height = canvas.clientHeight;
        if (width > 0 && height > 0) {
            // at the pixels of the screen: those of the device, and the scale that the host gives to the panel
            const scale = (canvas.getBoundingClientRect().width / width) * (window.devicePixelRatio || 1);
            const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
            if (canvas.width != w || canvas.height != h) {
                canvas.width = w;
                canvas.height = h;
            }
            const g = canvas.getContext("2d")!, style = getComputedStyle(canvas);
            g.setTransform(w / width, 0, 0, h / height, 0, 0);
            g.clearRect(0, 0, width, height);
            const colors = { line: style.getPropertyValue("--light").trim(), text: "rgba(255, 255, 255, 0.5)", font: `10px ${style.fontFamily}` };
            this.fPlot.draw(g, width, height, colors, !this.fHost.linear.has(this.item.address!));
            canvas.dataset.peak = this.fPlot.peakText;
        }
        this.fFrame = requestAnimationFrame(() => this.draw());
    }

    dispose(): void {
        cancelAnimationFrame(this.fFrame);
        this.fSeen.disconnect();
        this.fEvents.abort();
        this.fPlot.stop();
    }
}

// The control of an item, null for what has no interface (soundfile, a graph without its values).
export function makeControl(item: UIItem, change: Change, graphs: GraphHost | null = null): Control | null {
    switch (item.type) {
        case "graph": return graphs && isGraph(item) ? new Graph(item, graphs) : null;
        case "button": return new Button(item, change);
        case "checkbox": return new Checkbox(item, change);
        case "hslider": case "vslider": case "nentry": {
            const choices = choicesOf(item.meta);
            if (choices) return new Choice(item, change, choices);
            if (hasStyle(item.meta, "knob")) return new Knob(item, change);
            return item.type == "nentry" ? new Entry(item, change) : new Fader(item, change);
        }
        case "hbargraph": case "vbargraph":
            if (hasStyle(item.meta, "led")) return new Led(item);
            if (hasStyle(item.meta, "numerical")) return new Readout(item);
            return new Bar(item);
        default: return null;
    }
}
