// demo/programs.json: the interfaces of demo/programs/*.dsp, by the Faust compiler of faustwasm.
import { createRequire } from "node:module";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import * as fw from "@grame/faustwasm/dist/esm/index.js";

const require = createRequire(import.meta.url), demo = new URL("../demo/", import.meta.url);
const module = await fw.instantiateFaustModuleFromFile(require.resolve("@grame/faustwasm/libfaust-wasm/libfaust-wasm.js"));
const compiler = new fw.FaustCompiler(new fw.LibFaust(module));
const programs = {};
for (const file of readdirSync(new URL("programs/", demo)).sort()) {
    const name = file.replace(/\.dsp$/, "");
    const factory = await compiler.createMonoDSPFactory(name, readFileSync(new URL(`programs/${file}`, demo), "utf8"), "-I libraries/");
    if (!factory) throw new Error(`${file}: ${compiler.getErrorMessage()}`);
    programs[name] = JSON.parse(factory.json).ui;
}
writeFileSync(new URL("programs.json", demo), JSON.stringify(programs) + "\n");
console.log(Object.keys(programs).join(", "));
