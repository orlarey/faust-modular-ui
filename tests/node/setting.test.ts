// The setting that a graph follows (src/ui-tree.ts).
import { expect, it } from "vitest";
import { nearestSetting, uiTree, visible } from "../../src/ui-tree.js";

it("finds the setting of a label in the nearest groups", () => {
    const settings = ["/S/Time", "/S/A/Time", "/S/AB/Time", "/S/A/Level"].map((address) => ({ type: "hslider", label: address.split("/").pop()!, address }));
    const near = (label: string, graph: string) => nearestSetting(settings, label, graph)?.address;
    expect(near("Time", "/S/A/Wave")).toBe("/S/A/Time");
    expect(near("Time", "/S/AB/Wave")).toBe("/S/AB/Time");
    expect(near("Time", "/S/C/Wave")).toBe("/S/Time");
    expect(near(" Level ", "/S/Wave")).toBe("/S/A/Level");
    expect(near("Speed", "/S/Wave")).toBeUndefined();
});

it("does not show a group that holds only what cannot be shown", () => {
    const ui = [{ type: "vgroup", label: "P", items: [{ type: "vgroup", label: "Scope", items: [{ type: "graph", label: "g", address: "/P/Scope/g" }] }] }];
    expect(uiTree(ui, "P").some(visible)).toBe(true);
    expect(uiTree(ui, "P", (i) => i.type != "graph").some(visible)).toBe(false);
});
