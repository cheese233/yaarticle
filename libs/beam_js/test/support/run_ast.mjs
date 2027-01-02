import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { astToJs } from "../../../../packages/bundler/dist/index.js";
import * as Runtime from "../../../../packages/runtime/dist/index.js";

const [, , astPath, modName, testsJson] = process.argv;
const testList = JSON.parse(testsJson);
const astJson = readFileSync(astPath, "utf8");
const jsCode = astToJs(astJson);

// Load generated ESM module directly via data: URL
const dataUrl = `data:text/javascript;base64,${Buffer.from(jsCode, "utf8").toString("base64")}`;
const compiled = await import(dataUrl);

const vm = Runtime.createVM();
compiled.registerAll(vm);

const results = [];
for (const { fn, name } of testList) {
  try {
    await vm.run(modName, fn, []);
    results.push({ fn, name, ok: true });
  } catch (err) {
    const reason =
      err && typeof err === "object" && "reason" in err
        ? `${Runtime.formatTerm(err.reason)} (${err.message})`
        : String(err?.message ?? err);
    results.push({ fn, name, ok: false, error: reason });
  }
}

process.stdout.write(JSON.stringify(results));
