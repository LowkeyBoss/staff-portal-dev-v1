import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const require = createRequire(import.meta.url);
/** Real TS execution with explicit DB/env doubles; no .env loading. */
export function loader({ env = {}, stubs = {} } = {}) {
  const cache = new Map();
  function load(file) {
    const base = path.resolve(root, file);
    const absolute = [base, `${base}.ts`, `${base}.tsx`].find((candidate) => existsSync(candidate)) ?? base;
    if (cache.has(absolute)) return cache.get(absolute).exports;
    const cjsModule = { exports: {} };
    cache.set(absolute, cjsModule);
    const code = ts.transpileModule(readFileSync(absolute, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    function resolve(spec) {
      if (spec in stubs) return stubs[spec];
      if (spec === "server-only") return {};
      if (spec.startsWith("@/")) return load(`src/${spec.slice(2)}${spec === "@/db" ? "/index" : ""}`);
      if (spec.startsWith(".")) return load(path.resolve(path.dirname(absolute), spec));
      return require(spec);
    }
    vm.runInThisContext(`(function(require,module,exports,process){${code}\n})`, { filename: absolute })(resolve, cjsModule, cjsModule.exports, { env });
    return cjsModule.exports;
  }
  return load;
}
