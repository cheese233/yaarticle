import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildAstWithEsbuild } from "@beam-vm/bundler";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const RUNTIME_DIST = resolve(import.meta.dirname, "../dist/index.js");

let tempDir: string;

function compileToAstFile(name: string, elixirBody: string): string {
  const scriptPath = join(tempDir, `${name}.exs`);
  const astPath = join(tempDir, `${name}.ast.json`);
  const script = `
require BeamJS
ast_json = BeamJS.compile module: BeamJS.TreeShake.${name}, entry: {:main, 0}, runtime_import: ${JSON.stringify(RUNTIME_DIST)}, format: :json do
${elixirBody}
end
File.write!(${JSON.stringify(astPath)}, ast_json)
`;
  writeFileSync(scriptPath, script, "utf8");
  execFileSync("mix", ["run", scriptPath], {
    cwd: REPO_ROOT,
    shell: true,
    stdio: "pipe"
  });
  return astPath;
}

describe("Self-Check 1: Tree-Shakeability (@beam-vm/runtime + BeamJS.AOT + esbuild)", () => {
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "beam-js-treeshake-"));
  });

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("shakes away all 352 unused OTP 29 BIFs and all 9 modular Kernel primitives for minimal add/2", async () => {
    const astPath = compileToAstFile("MinimalAdd", "def main(), do: 20 + 22");

    const unminified = await buildAstWithEsbuild(astPath, {
      bundle: true,
      minify: false,
      format: "esm",
      platform: "neutral"
    });
    const minified = await buildAstWithEsbuild(astPath, {
      bundle: true,
      minify: true,
      format: "esm",
      platform: "neutral"
    });

    // Build full un-shaken runtime (all 353 BIFs + 10 Kernel modules) via buildAstWithEsbuild
    const fullAst = {
      type: "Program" as const,
      sourceType: "module" as const,
      body: [
        {
          type: "ImportDeclaration",
          specifiers: [
            { type: "ImportSpecifier", imported: { type: "Identifier", name: "createVM" }, local: { type: "Identifier", name: "createVM" } },
            { type: "ImportSpecifier", imported: { type: "Identifier", name: "registerAllErlangBifs" }, local: { type: "Identifier", name: "registerAllErlangBifs" } },
            { type: "ImportSpecifier", imported: { type: "Identifier", name: "registerKernelPrimitives" }, local: { type: "Identifier", name: "registerKernelPrimitives" } }
          ],
          source: { type: "Literal", value: RUNTIME_DIST }
        },
        {
          type: "ExportNamedDeclaration",
          specifiers: [],
          source: null,
          declaration: {
            type: "VariableDeclaration",
            kind: "const",
            declarations: [
              {
                type: "VariableDeclarator",
                id: { type: "Identifier", name: "vm" },
                init: {
                  type: "CallExpression",
                  callee: { type: "Identifier", name: "createVM" },
                  arguments: [
                    {
                      type: "ObjectExpression",
                      properties: [
                        {
                          type: "Property",
                          key: { type: "Identifier", name: "extensions" },
                          value: {
                            type: "ArrayExpression",
                            elements: [
                              { type: "Identifier", name: "registerAllErlangBifs" },
                              { type: "Identifier", name: "registerKernelPrimitives" }
                            ]
                          },
                          kind: "init",
                          method: false,
                          shorthand: false,
                          computed: false
                        }
                      ]
                    }
                  ],
                  optional: false
                }
              }
            ]
          }
        }
      ]
    };
    const fullMinified = await buildAstWithEsbuild(fullAst, {
      bundle: true,
      minify: true,
      format: "esm",
      platform: "neutral",
      resolveDir: tempDir
    });
    const fullBytes = Buffer.byteLength(fullMinified);
    const minBytes = Buffer.byteLength(minified);
    const savedPct = (((fullBytes - minBytes) / fullBytes) * 100).toFixed(1);

    console.log(
      `[TreeShake Metric] Full runtime (353 BIFs + 10 Kernel modules): ${fullBytes}B (${(fullBytes / 1024).toFixed(2)} KB) | MinimalAdd (20 + 22): ${minBytes}B (${(minBytes / 1024).toFixed(2)} KB) | Shaken out: ${savedPct}%`
    );

    // Used BIF present
    expect(unminified).toContain("bif_erlang_add_2");

    // Unused OTP 29 BIF subsystems completely eliminated
    expect(unminified).not.toContain("bif_erlang_md5_1");
    expect(unminified).not.toContain("bif_erlang_crc32_1");
    expect(unminified).not.toContain("bif_erlang_term_to_binary_1");
    expect(unminified).not.toContain("bif_erlang_binary_to_term_1");
    expect(unminified).not.toContain("bif_erlang_monotonic_time_0");
    expect(unminified).not.toContain("bif_erlang_processes_iterator_0");
    expect(unminified).not.toContain("bif_lists_reverse_1");
    expect(unminified).not.toContain("bif_maps_merge_2");

    // Unused modular Kernel primitives completely eliminated
    expect(unminified).not.toContain("bif_beam_js_kernel_inspect_inspect_1");
    expect(unminified).not.toContain("bif_beam_js_kernel_regex_match_2");
    expect(unminified).not.toContain("bif_beam_js_kernel_access_get_in_2");
    expect(unminified).not.toContain("bif_beam_js_kernel_struct_struct_2");
    expect(unminified).not.toContain("bif_beam_js_kernel_slice_binary_slice_2");
    expect(unminified).not.toContain("bif_beam_js_kernel_timeout_to_timeout_1");

    // Monolithic opt-in registrars completely eliminated
    expect(unminified).not.toContain("registerAllErlangBifs");
    expect(unminified).not.toContain("registerCoreBifs");
    expect(unminified).not.toContain("registerKernelPrimitives");
    expect(unminified).not.toContain("registerJsFfi");

    // Minified bundle eliminates >70% of the full runtime and stays < 16 KB
    expect(minBytes).toBeLessThan(16 * 1024);
    expect(minBytes).toBeLessThan(fullBytes * 0.3);
  });

  it("isolates modular Kernel primitives: inspect/1 does not pull in regex, access, etf, or md5", async () => {
    const astPath = compileToAstFile("OnlyInspect", "def main(), do: inspect({:ok, [1, 2, 3]})");

    const unminified = await buildAstWithEsbuild(astPath, {
      bundle: true,
      minify: false,
      format: "esm",
      platform: "neutral"
    });
    const minified = await buildAstWithEsbuild(astPath, {
      bundle: true,
      minify: true,
      format: "esm",
      platform: "neutral"
    });

    console.log(
      `[TreeShake Metric] OnlyInspect: minified=${Buffer.byteLength(minified)}B (${(Buffer.byteLength(minified) / 1024).toFixed(2)} KB)`
    );

    expect(unminified).toContain("bif_beam_js_kernel_inspect_inspect_1");
    expect(unminified).not.toContain("bif_beam_js_kernel_regex_match_2");
    expect(unminified).not.toContain("bif_beam_js_kernel_access_get_in_2");
    expect(unminified).not.toContain("bif_erlang_term_to_binary_1");
    expect(unminified).not.toContain("bif_erlang_md5_1");
  });

  it("isolates modular Kernel primitives: =~ with ~r// does not pull in inspect, access, or etf", async () => {
    const astPath = compileToAstFile("OnlyRegex", 'def main(), do: "elixir 1.19" =~ ~r/1\\.\\d+/');

    const unminified = await buildAstWithEsbuild(astPath, {
      bundle: true,
      minify: false,
      format: "esm",
      platform: "neutral"
    });
    const minified = await buildAstWithEsbuild(astPath, {
      bundle: true,
      minify: true,
      format: "esm",
      platform: "neutral"
    });

    console.log(
      `[TreeShake Metric] OnlyRegex: minified=${Buffer.byteLength(minified)}B (${(Buffer.byteLength(minified) / 1024).toFixed(2)} KB)`
    );

    expect(unminified).toContain("bif_beam_js_kernel_regex_match_2");
    expect(unminified).toContain("bif_beam_js_kernel_regex_compile_2");
    expect(unminified).not.toContain("bif_beam_js_kernel_inspect_inspect_1");
    expect(unminified).not.toContain("bif_beam_js_kernel_access_get_in_2");
    expect(unminified).not.toContain("bif_erlang_term_to_binary_1");
    expect(unminified).not.toContain("bif_erlang_md5_1");
  });

  it("isolates OTP 29 ETF subsystem: term_to_binary/binary_to_term does not pull in md5, crc32, or regex", async () => {
    const astPath = compileToAstFile(
      "OnlyEtf",
      "def main(), do: :erlang.binary_to_term(:erlang.term_to_binary({:ok, 42}))"
    );

    const unminified = await buildAstWithEsbuild(astPath, {
      bundle: true,
      minify: false,
      format: "esm",
      platform: "neutral"
    });
    const minified = await buildAstWithEsbuild(astPath, {
      bundle: true,
      minify: true,
      format: "esm",
      platform: "neutral"
    });

    console.log(
      `[TreeShake Metric] OnlyEtf: minified=${Buffer.byteLength(minified)}B (${(Buffer.byteLength(minified) / 1024).toFixed(2)} KB)`
    );

    expect(unminified).toContain("bif_erlang_term_to_binary_1");
    expect(unminified).toContain("bif_erlang_binary_to_term_1");
    expect(unminified).not.toContain("bif_erlang_md5_1");
    expect(unminified).not.toContain("bif_erlang_crc32_1");
    expect(unminified).not.toContain("bif_beam_js_kernel_regex_match_2");
    expect(unminified).not.toContain("bif_beam_js_kernel_inspect_inspect_1");
  });
});
