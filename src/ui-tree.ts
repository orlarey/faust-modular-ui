/*  ui-tree.ts
    The interface of a program, from its JSON description: its groups (vgroup, hgroup, tgroup) and their controls, in
    the order of the program.

    A group is shown with its title, except:
    - the first one: its label is the name of the program, written at the top of the panel;
    - a group named as the program (case, spaces, hyphens and underscores ignored);
    - a group without label, or with the one Faust makes for it ("0x00");
    - a group whose controls are all hidden ([hidden:1]), or cannot be shown.

    [tooltip:...] gives the tooltip of a control or of a group.
*/

export interface UIItem {
    type: string;
    label: string;
    address?: string;
    items?: UIItem[];
    meta?: Array<Record<string, string>>;
    init?: number;
    min?: number;
    max?: number;
    step?: number;
    size?: number;                  // of a graph
}

export interface LayoutGroup {
    kind: "group";
    type: string;                   // vgroup, hgroup, tgroup
    label: string | null;           // the title shown, null if none
    title: string;                  // the label of the group in the code (the title of a tab)
    tooltip: string | null;
    level: number;                  // 1 for a titled group not inside another one
    children: LayoutNode[];
}

export interface LayoutWidget {
    kind: "widget";
    item: UIItem;
    hidden: boolean;
    tooltip: string | null;
}

export type LayoutNode = LayoutGroup | LayoutWidget;

// The value of a metadata key of an item ([key:value] in its label), undefined if absent.
export function metaValue(item: { meta?: Array<Record<string, string>> }, key: string): string | undefined {
    for (const m of item.meta ?? []) {
        if (key in m) return m[key];
    }
    return undefined;
}

export function isHidden(item: UIItem): boolean {
    const v = metaValue(item, "hidden")?.trim().toLowerCase();
    return v !== undefined && v != "0" && v != "false";
}

const GENERATED_GROUP = /^0x[0-9a-f]+$/i;

export function visible(node: LayoutNode): boolean {
    return node.kind == "widget" ? !node.hidden : node.children.some(visible);
}

// A name without what differs between a file and a label: StereoWidth, "Stereo Width".
function bareName(name: string): string {
    return name.toLowerCase().replace(/[\s_-]+/g, "");
}

// shows: false for an item that the interface cannot show.
export function uiTree(ui: UIItem[], programName: string, shows: (item: UIItem) => boolean = () => true): LayoutNode[] {
    const name = bareName(programName);
    const build = (item: UIItem, depth: number, level: number): LayoutNode => {
        if (!item.items) {
            return { kind: "widget", item, hidden: isHidden(item) || !shows(item), tooltip: metaValue(item, "tooltip") ?? null };
        }
        const label = item.label.trim();
        const named = depth > 0 && label != "" && !GENERATED_GROUP.test(label) && bareName(label) != name;
        const group: LayoutGroup = {
            kind: "group", type: item.type, label: named ? label : null, title: label, tooltip: metaValue(item, "tooltip") ?? null,
            level: named ? level : level - 1, children: [],
        };
        group.children = item.items.map((child) => build(child, depth + 1, named ? level + 1 : level));
        if (!group.children.some(visible)) group.label = null;
        return group;
    };
    return ui.map((item) => build(item, 0, 1));
}

// The widgets of a layout, in order.
export function treeWidgets(nodes: LayoutNode[]): LayoutWidget[] {
    return nodes.flatMap((n) => n.kind == "widget" ? [n] : treeWidgets(n.children));
}

// The setting named by [span:...] or [level:...] of a graph: that with this label, the nearest one in the groups.
export function nearestSetting<T extends Pick<UIItem, "label" | "address">>(settings: T[], label: string, near: string): T | undefined {
    const groups = near.split("/");
    const common = ({ address = "" }: T) => {
        const other = address.split("/");
        let i = 0;
        while (i < other.length - 1 && i < groups.length - 1 && other[i] == groups[i]) i++;
        return i;
    };
    let found: T | undefined;
    for (const s of settings) if (s.label.trim() == label.trim() && (!found || common(s) > common(found))) found = s;
    return found;
}
