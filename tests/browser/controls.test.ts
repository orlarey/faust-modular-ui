// The controls in a page, moved by the mouse and the keyboard.
import http from "node:http";
import path from "node:path";
import { readFileSync } from "node:fs";
import { Browser, chromium, firefox, Locator, Page, webkit } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const TYPES: Record<string, string> = { ".js": "text/javascript", ".html": "text/html" };
const PAGE = `<!doctype html><style>* { font-size: 30px; margin: 9px; color: red } button { display: none }</style><div id="panel" style="margin: 0; display: inline-block"></div>
<script type="module">import * as ui from "/dist/index.js"; Object.assign(globalThis, ui);</script>`;

let browser: Browser, server: http.Server, page: Page, errors: string[];

beforeAll(async () => {
    server = http.createServer((q, r) => {
        const url = q.url!.split("?")[0];
        if (url == "/") { r.writeHead(200, { "content-type": "text/html" }); r.end(PAGE); return; }
        try {
            const body = readFileSync(path.join(root, url));
            r.writeHead(200, { "content-type": TYPES[path.extname(url)] ?? "text/plain" });
            r.end(body);
        } catch { r.writeHead(404); r.end(); }
    }).listen(0);
    browser = await ({ chromium, firefox, webkit }[process.env.BROWSER ?? "chromium"] ?? chromium).launch();
});
afterAll(async () => { await browser?.close(); server?.close(); });

const slider = (label: string, more = {}) => ({ type: "hslider", label, address: "/p/" + label, init: 0.5, min: 0, max: 1, step: 0.01, ...more });
const group = (type: string, label: string, ...items: any[]) => ({ type, label, items });

beforeEach(async () => {
    page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`http://localhost:${(server.address() as any).port}/`);
});
afterEach(async () => {
    expect(errors).toEqual([]);
    await page.close();
});

async function show(ui: any[], options: any = {}): Promise<void> {
    await page.evaluate(([ui, options]) => {
        const g = globalThis as any;
        g.sent = [];
        g.panel = new g.ModularUI({ root: document.getElementById("panel")!, ui, ...options });
        g.panel.paramChangeByUI = (path: string, value: number) => g.sent.push([path, value]);
    }, [ui, options] as const);
}
const sent = () => page.evaluate(() => (globalThis as any).sent.splice(0) as [string, number][]);
const fromDSP = (path: string, value: number) => page.evaluate(([p, v]) => (globalThis as any).panel.paramChangeByDSP(p, v), [path, value] as const);
const control = (label: string): Locator => page.locator(`#panel [data-path="/p/${label}"]`);
const size = () => page.evaluate(() => { const p = (globalThis as any).panel; return [p.minWidth, p.minHeight] as [number, number]; });
async function drag(from: Locator, dx: number, dy: number, keys?: string): Promise<void> {
    const b = (await from.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    if (keys) await page.keyboard.down(keys);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 4 });
    await page.mouse.up();
    if (keys) await page.keyboard.up(keys);
}

describe("the controls", () => {
    it("turns a knob by a vertical drag, finely with Shift, and sets it back by a double click", async () => {
        await show([group("vgroup", "P", slider("k", { type: "vslider", meta: [{ style: "knob" }] }))]);
        const body = control("k").locator(".body");
        await drag(body, 0, -50);
        expect((await sent()).at(-1)).toEqual(["/p/k", 0.75]);
        expect(await control("k").locator(".value").textContent()).toBe("0.75");
        await drag(body, 0, 40, "Shift");
        expect((await sent()).at(-1)).toEqual(["/p/k", 0.73]);
        await body.dblclick();
        expect((await sent()).at(-1)).toEqual(["/p/k", 0.5]);
    });

    it("moves the sliders: the cap follows the pointer, up is more on a vertical one", async () => {
        await show([group("hgroup", "P", slider("h"), slider("v", { type: "vslider", min: -10, max: 10, init: 0, step: 0.1 }))]);
        await drag(control("h").locator("input"), 34, 0);           // the course of the cap: 170 - 34 px
        const h = (await sent()).at(-1)!;
        expect(h[0]).toBe("/p/h");
        expect(Math.abs(h[1] - 0.75)).toBeLessThan(0.011);
        const cap = (await control("h").locator(".cap").boundingBox())!, body = (await control("h").locator(".body").boundingBox())!;
        expect(cap.x + cap.width / 2).toBeCloseTo(body.x + 17 + h[1] * 136, 0);
        expect(cap.x + cap.width / 2 - (body.x + 85 + 34)).toBeLessThan(2);
        await drag(control("v").locator("input"), 0, -34);
        expect(Math.abs((await sent()).at(-1)![1] - 5)).toBeLessThan(0.15);
    });

    it("moves with the arrows of the keyboard", async () => {
        await show([group("hgroup", "P", slider("h"), slider("k", { meta: [{ style: "knob" }] }))]);
        for (const label of ["h", "k"]) {
            await control(label).locator("input").focus();
            await page.keyboard.press("ArrowRight");
            await page.keyboard.press("ArrowRight");
            expect(await sent()).toEqual([[`/p/${label}`, 0.51], [`/p/${label}`, 0.52]]);
        }
    });

    it("takes a value typed in place of the one shown: on the step, in the range; Escape gives up", async () => {
        await show([group("vgroup", "P", slider("f", { min: 20, max: 20000, step: 1, init: 1000, meta: [{ scale: "log" }, { unit: "Hz" }] }))]);
        const value = control("f").locator(".value");
        const type = async (text: string, key: string) => {
            await value.dblclick();
            await page.keyboard.type(text);
            await page.keyboard.press(key);
        };
        await type("440,4", "Enter");
        expect(await sent()).toEqual([["/p/f", 440]]);
        expect(await value.textContent()).toBe("440 Hz");
        await type("99999", "Enter");
        expect(await sent()).toEqual([["/p/f", 20000]]);
        await type("50", "Escape");
        await type("abc", "Enter");
        expect(await sent()).toEqual([]);
        expect(await value.textContent()).toBe("20000 Hz");
    });

    it("holds a button at 1 while it is pressed, even when the pointer leaves it, and with the space bar", async () => {
        await show([group("vgroup", "P", { type: "button", label: "gate", address: "/p/gate" })]);
        const b = (await control("gate").locator("button").boundingBox())!;
        await page.mouse.move(b.x + 18, b.y + 18);
        await page.mouse.down();
        expect(await sent()).toEqual([["/p/gate", 1]]);
        expect(await control("gate").getAttribute("class")).toContain("on");
        await page.mouse.move(b.x + 400, b.y + 300);
        expect(await sent()).toEqual([]);
        await page.mouse.up();
        expect(await sent()).toEqual([["/p/gate", 0]]);
        await page.keyboard.down(" ");
        await page.keyboard.up(" ");
        expect(await sent()).toEqual([["/p/gate", 1], ["/p/gate", 0]]);
    });

    it("checks a box by its key or by its name, changes a number, a menu and a list of choices", async () => {
        await show([group("vgroup", "P",
            { type: "checkbox", label: "on", address: "/p/on" }, slider("n", { type: "nentry", init: 4, min: 1, max: 16, step: 1 }),
            slider("menu", { init: 0, max: 2, step: 1, meta: [{ style: "menu{-a-:0;-b-:2}" }] }), slider("radio", { init: 0, max: 2, step: 1, meta: [{ style: "radio{-a-:0;-b-:1}" }] }))]);
        await control("on").locator("input").click();
        await control("on").locator(".name").click();
        expect(await sent()).toEqual([["/p/on", 1], ["/p/on", 0]]);
        const n = control("n").locator(".body"), { width } = (await n.boundingBox())!;
        await n.click({ position: { x: width - 9, y: 5 } });
        await n.click({ position: { x: width - 9, y: 5 } });
        await n.click({ position: { x: width - 9, y: 20 } });
        await n.locator("input").fill("99");
        await page.keyboard.press("Enter");
        expect(await sent()).toEqual([["/p/n", 5], ["/p/n", 6], ["/p/n", 5], ["/p/n", 16]]);
        await control("menu").locator("select").selectOption("b");
        await control("radio").locator("label").nth(1).click();
        expect(await sent()).toEqual([["/p/menu", 2], ["/p/radio", 1]]);
    });

    it("shows the values of the program without sending them back, but not on a control in the hand of the user", async () => {
        await show([group("vgroup", "P", slider("h"), slider("m", { init: 0, max: 2, step: 1, meta: [{ style: "menu{-a-:0;-b-:2}" }] }), { type: "checkbox", label: "on", address: "/p/on" },
            { type: "hbargraph", label: "level", address: "/p/level", min: 0, max: 1 }, { type: "hbargraph", label: "x", address: "/p/x", min: -1, max: 1, meta: [{ style: "numerical" }] })]);
        await fromDSP("/p/h", 0.3);
        await fromDSP("/p/m", 2);
        await fromDSP("/p/on", 1);
        await fromDSP("/p/level", 0.25);
        await fromDSP("/p/x", 0.123456789);
        await fromDSP("/p/none", 1);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        expect(await control("h").locator(".value").textContent()).toBe("0.30");
        expect(await control("m").locator("select").inputValue()).toBe("1");
        expect(await control("on").locator("input").isChecked()).toBe(true);
        expect(await control("level").locator(".value").textContent()).toBe("0.25");
        expect(await control("x").locator(".body").textContent()).toBe("0.123457");
        expect(await sent()).toEqual([]);
        const b = (await control("h").locator("input").boundingBox())!;
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await page.mouse.down();
        await sent();
        await fromDSP("/p/h", 0.9);
        expect(Number(await control("h").locator(".value").textContent())).toBeCloseTo(0.5, 1);
        await page.mouse.up();
        await fromDSP("/p/h", 0.9);
        expect(await control("h").locator(".value").textContent()).toBe("0.90");
    });
});

describe("the shortcuts of the page", () => {
    it("do not see the keys of a text that is typed, and see that the one of a button is taken", async () => {
        await show([group("vgroup", "P", slider("h"), slider("n", { type: "nentry" }), { type: "button", label: "gate", address: "/p/gate" })]);
        await page.evaluate(() => { (globalThis as any).keys = []; window.addEventListener("keydown", (e) => { if (!e.defaultPrevented) (globalThis as any).keys.push(e.key); }); });
        const keys = () => page.evaluate(() => (globalThis as any).keys.splice(0));
        await control("n").locator("input").focus();
        await page.keyboard.type("1 ");
        await control("h").locator(".value").dblclick();
        await page.keyboard.type("2 ");
        await control("gate").locator("button").focus();
        await page.keyboard.press(" ");
        expect(await keys()).toEqual([]);
        await control("h").locator("input").focus();
        await page.keyboard.press("a");
        expect(await keys()).toEqual(["a"]);
    });
});

describe("the panel", () => {
    it("has the name of the first group, its own styles, and the size of its content", async () => {
        await show([group("vgroup", "Tone", group("vgroup", "tone", slider("h")))]);
        expect(await page.locator("#panel .title").textContent()).toBe("Tone");
        expect(await page.locator("#panel .group-title").count()).toBe(0);
        expect(await size()).toEqual([184 + 36, 44 + 57 + 18]);
        const outside = await page.locator("#panel").evaluate((e: HTMLElement) => [e.offsetWidth, e.offsetHeight, e.scrollWidth]);
        expect(outside).toEqual([220, 119, 220]);
        expect(await control("h").locator(".name").evaluate((e) => getComputedStyle(e).fontSize)).toBe("11px");
    });

    it("can have another name, or none, and more space around the controls", async () => {
        await show([group("vgroup", "Tone", slider("h"))], { title: "Other", constants: { side: 15 } });
        expect(await page.locator("#panel .title").textContent()).toBe("Other");
        expect((await size())[0]).toBe(200 + 36);
        await show([group("vgroup", "Tone", slider("h"))], { title: false });
        expect(await size()).toEqual([220, 20 + 57 + 18]);
    });

    it("shows one page of the tabs, keeps it with a new interface, and its size does not change", async () => {
        const ui = [group("tgroup", "P", group("vgroup", "One", slider("a")), group("vgroup", "Two", slider("b"), slider("c")))];
        await show(ui);
        const before = await size();
        expect(await control("a").isVisible()).toBe(true);
        expect(await control("b").isVisible()).toBe(false);
        await page.locator("#panel .tab").nth(1).click();
        expect(await control("a").isVisible()).toBe(false);
        expect(await control("b").isVisible()).toBe(true);
        await page.evaluate((ui) => { (globalThis as any).panel.ui = ui; }, ui);
        expect(await control("b").isVisible()).toBe(true);
        expect(await size()).toEqual(before);
    });

    it("is placed when it is shown, if it was hidden", async () => {
        await page.evaluate(() => { document.getElementById("panel")!.style.display = "none"; });
        await show([group("vgroup", "Tone", slider("h"))]);
        expect(await size()).toEqual([0, 0]);
        await page.evaluate(() => { document.getElementById("panel")!.style.display = "inline-block"; });
        await expect.poll(size).toEqual([220, 119]);
    });

    it("has the same places when the page is zoomed", async () => {
        const places = () => page.locator("#panel").evaluate((e) => Array.from(e.shadowRoot!.querySelectorAll<HTMLElement>(".control, .body, .name, .value"), (x) => x.style.cssText));
        const ui = [group("hgroup", "Tone", slider("h"), slider("k", { meta: [{ style: "knob" }] }), slider("m", { meta: [{ style: "menu{-one-:0;-two-:1}" }] }))];
        await show(ui);
        const plain = await places();
        await page.evaluate(() => { document.getElementById("panel")!.style.transform = "scale(0.6)"; });
        await page.evaluate(() => (globalThis as any).panel.resize());
        expect(await places()).toEqual(plain);
    });

    it("shows a parameter twice, and leaves out what is hidden and what has no interface", async () => {
        await show([group("vgroup", "P", slider("a"), { ...slider("a"), meta: [{ style: "knob" }] }, slider("secret", { meta: [{ hidden: "1" }] }), { type: "soundfile", label: "s", address: "/p/s", url: "" })]);
        expect(await page.locator("#panel .control").count()).toBe(2);
        await control("a").first().locator("input").focus();
        await page.keyboard.press("ArrowRight");
        expect(await sent()).toEqual([["/p/a", 0.51]]);
        expect(await control("a").nth(1).locator(".value").textContent()).toBe("0.51");
    });

    it("talks to another window by messages, when it is asked to", async () => {
        await show([], { listenWindowMessage: true });
        const ui = [group("vgroup", "P", slider("a"))];
        await page.evaluate((ui) => { window.postMessage({ type: "ui", ui }, "*"); window.postMessage({ type: "param", path: "/p/a", value: 0.2 }, "*"); }, ui);
        await expect.poll(() => control("a").locator(".value").textContent()).toBe("0.20");
    });

    it("leaves nothing when it is destroyed", async () => {
        await show([group("vgroup", "P", slider("a"))]);
        await page.evaluate(() => (globalThis as any).panel.destroy());
        expect(await page.locator("#panel").evaluate((e) => e.shadowRoot!.childNodes.length)).toBe(0);
        await fromDSP("/p/a", 0.1);
    });
});

// A source of values, in the page: a sine of 1000 Hz and amplitude 0.5, given when step() is called; what is read is in `reading`.
async function showGraphs(ui: any[], blocks = 512): Promise<void> {
    await page.evaluate(([ui, blocks]) => {
        const g = globalThis as any, handlers = new Map<string, any>();
        g.reading = {};
        let t = 0;
        const source = {
            sampleRate: 48000,
            setGraphHandler(path: string, handler: any, reading: string) {
                if (handler) { handlers.set(path, handler); g.reading[path] = reading; } else { handlers.delete(path); delete g.reading[path]; }
                return true;
            },
        };
        g.step = (pieces = 1, lost = false) => {
            for (let p = 0; p < pieces; p++) {
                const values = Float32Array.from({ length: blocks }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 1000 * (t + i) / 48000));
                t += blocks;
                for (const h of [...handlers.values()]) h(values, lost);
            }
        };
        g.panel = new g.ModularUI({ root: document.getElementById("panel")!, ui, graphs: source });
        g.panel.paramChangeByUI = () => {};
    }, [ui, blocks] as const);
}
const graph = (label: string, ...meta: Record<string, string>[]) => ({ type: "graph", label, address: "/p/" + label, min: -1, max: 1, size: 512, meta });
const reading = () => page.evaluate(() => ({ ...(globalThis as any).reading }));
const step = (pieces = 1, lost = false) => page.evaluate(([n, l]) => (globalThis as any).step(n, l), [pieces, lost] as const);
// the pixels of the colour of the curve: their number, the first and the last row and column
const curve = (label: string) => control(label).locator("canvas").evaluate((c: HTMLCanvasElement) => {
    const { data, width, height } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    const box = { count: 0, left: 1, right: 0, top: 1, bottom: 0 };
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = 4 * (y * width + x);
        if (data[i + 3] < 128 || data[i] < 200 || data[i + 2] > 120) continue;
        box.count++;
        box.left = Math.min(box.left, x / width); box.right = Math.max(box.right, x / width);
        box.top = Math.min(box.top, y / height); box.bottom = Math.max(box.bottom, y / height);
    }
    return box;
});

describe("the graphs", () => {
    it("draws a wave on the axis of its values, over the duration of the setting it follows", async () => {
        await showGraphs([group("vgroup", "P", graph("Wave", { span: "Time" }), slider("Time", { init: 10, min: 1, max: 20 }))]);
        await expect.poll(reading).toEqual({ "/p/Wave": "image" });
        await step();
        await expect.poll(async () => (await curve("Wave")).right).toBeGreaterThan(0.98);
        const box = await curve("Wave");
        expect(box.top).toBeCloseTo(0.275, 1);              // 0.5 on an axis from -1 to 1
        expect(box.bottom).toBeCloseTo(0.725, 1);
        await fromDSP("/p/Time", 20);                       // 960 values, for a graph of 512: all of them
        await step();
        await expect.poll(async () => (await curve("Wave")).count).not.toBe(box.count);
    });

    it("draws a spectrum, with its strongest peak; a word changes the axis, and stays with a new interface", async () => {
        const ui = [group("vgroup", "P", graph("Spectrum", { style: "spectrum" }))];
        await showGraphs(ui);
        await expect.poll(reading).toEqual({ "/p/Spectrum": "stream" });
        const peak = () => control("Spectrum").locator("canvas").getAttribute("data-peak");
        for (let i = 0; i < 12; i++) { await step(16); await page.waitForTimeout(40); }
        expect(await peak()).toBe("1000.0 Hz · B5 +21¢ · -6.0 dB");
        const word = control("Spectrum").locator("button");
        expect(await word.textContent()).toBe("log");
        await word.click();
        expect(await word.textContent()).toBe("lin");
        await page.evaluate((ui) => { (globalThis as any).panel.ui = ui; }, ui);
        expect(await control("Spectrum").locator("button").textContent()).toBe("lin");
    });

    it("says why there is no spectrum when the blocks are larger than the graph", async () => {
        await showGraphs([group("vgroup", "P", graph("Spectrum", { style: "spectrum" }))]);
        await expect.poll(reading).toEqual({ "/p/Spectrum": "stream" });
        for (let i = 0; i < 20; i++) await step(1, true);
        await page.waitForTimeout(60);
        expect(await control("Spectrum").locator("canvas").getAttribute("data-peak")).toBe("");
        expect((await curve("Spectrum")).count).toBe(0);
    });

    it("reads only what is seen: a page of tabs, the window, a panel that is removed", async () => {
        await showGraphs([group("tgroup", "View", group("vgroup", "Wave", graph("a")), group("vgroup", "Spectrum", graph("b", { style: "spectrum" })))]);
        await expect.poll(reading).toEqual({ "/p/a": "image" });
        await page.locator("#panel .tab").nth(1).click();
        await expect.poll(reading).toEqual({ "/p/b": "stream" });
        await page.evaluate(() => { document.getElementById("panel")!.style.marginTop = "3000px"; });
        await expect.poll(reading).toEqual({});
        await page.evaluate(() => { document.getElementById("panel")!.style.marginTop = "0"; });
        await expect.poll(reading).toEqual({ "/p/b": "stream" });
        await page.evaluate(() => (globalThis as any).panel.destroy());
        expect(await reading()).toEqual({});
    });

    it("leaves the graphs out without a source of values, and the groups and the pages that hold nothing else", async () => {
        await show([group("vgroup", "P", group("vgroup", "Scope", graph("a")), group("tgroup", "View", group("vgroup", "One", graph("b")), group("vgroup", "Two", slider("h"))))]);
        expect(await page.locator("#panel .control").count()).toBe(1);
        expect(await page.locator("#panel .group-title").allTextContents()).toEqual([]);
        expect(await page.locator("#panel .tab").allTextContents()).toEqual(["Two"]);
    });

    it("takes the width of its column, and is as sharp as the screen when the panel is scaled", async () => {
        await showGraphs([group("vgroup", "P", graph("Wave"), group("hgroup", "Row", slider("a"), slider("b"), slider("c")))]);
        const body = control("Wave").locator(".body");
        expect((await body.boundingBox())!.width).toBeGreaterThan(500);
        await page.evaluate(() => { document.getElementById("panel")!.style.zoom = "2"; });
        await expect.poll(() => control("Wave").locator("canvas").evaluate((c: HTMLCanvasElement) => c.width - 2 * c.clientWidth)).toBe(0);
    });
});
