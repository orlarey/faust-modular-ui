// src/modular.css, with its images in it, as a module: src/styles.ts. The package is JavaScript only: nothing else
// has to be served or loaded by the page.
import { readFileSync, writeFileSync } from "node:fs";

const src = new URL("../src/", import.meta.url);
const css = readFileSync(new URL("modular.css", src), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/url\((images\/[\w-]+\.svg)\)/g, (_, file) => `url("data:image/svg+xml,${encode(readFileSync(new URL(file, src), "utf8"))}")`)
    .replace(/\s*\n\s*/g, "\n").trim();
if (/url\(images/.test(css)) throw new Error("an image is not found");

// What must be escaped in a data URI between double quotes; the rest stays readable.
function encode(svg) {
    return svg.trim().replace(/"/g, "'").replace(/[%#<>{}|\\^`\n]/g, (c) => encodeURIComponent(c));
}

writeFileSync(new URL("styles.ts", src), `// Made by scripts/build-styles.mjs from modular.css: do not edit.\nexport const STYLES = ${JSON.stringify(css)};\n`);
