// The JSON description of a program, by the Faust compiler.
import { createRequire } from "module";
// The package has no "exports" map: Node resolves "main" (CJS); the ESM build is loaded explicitly.
import * as fw from "@grame/faustwasm/dist/esm/index.js";

const require = createRequire(import.meta.url);
let compiler: Promise<fw.FaustCompiler> | undefined;

export async function compileJson(name: string, code: string): Promise<{ ui: any[] }> {
    compiler ??= fw.instantiateFaustModuleFromFile(require.resolve("@grame/faustwasm/libfaust-wasm/libfaust-wasm.js"))
        .then((module) => new fw.FaustCompiler(new fw.LibFaust(module)));
    const factory = await (await compiler).createMonoDSPFactory(name, code, "-I libraries/");
    if (!factory) throw new Error(`${name}: compilation failed`);
    return JSON.parse(factory.json);
}
