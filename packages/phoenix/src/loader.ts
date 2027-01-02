import * as Runtime from "@beam-vm/runtime";
import { BeamTerm, BeamVM } from "@beam-vm/runtime";
import { GENERATOR, generate } from "astring";
import { SimpleSourceMap } from "./sourcemap.js";

const pureGenerator = {
  ...GENERATOR,
  CallExpression(node: any, state: any) {
    if (node.pure) {
      state.write("/*#__PURE__*/ ");
    }
    (GENERATOR as any).CallExpression(node, state);
  }
};

export interface ESTreeProgram {
  type: "Program";
  sourceType?: "module" | "script";
  body: Array<Record<string, unknown>>;
}

export interface LoadedBeamModule {
  registerAll: (vm: BeamVM) => BeamVM;
  start?: (vm?: BeamVM, args?: BeamTerm[]) => Promise<BeamTerm>;
}

function isResolvableEsmUrl(specifier: string): boolean {
  return (
    specifier.startsWith("http://") ||
    specifier.startsWith("https://") ||
    specifier.startsWith("file://") ||
    specifier.startsWith("data:")
  );
}

function hasResolvableImports(ast: ESTreeProgram): boolean {
  const imports = ast.body.filter((n) => n.type === "ImportDeclaration");
  if (imports.length === 0) return true;
  return imports.every((n) => {
    const src = (n.source as { value?: unknown } | undefined)?.value;
    return typeof src === "string" && isResolvableEsmUrl(src);
  });
}

async function importEsmSource(code: string): Promise<LoadedBeamModule> {
  // Browser native ESM via Blob URL
  if (
    typeof Blob !== "undefined" &&
    typeof URL !== "undefined" &&
    typeof URL.createObjectURL === "function" &&
    typeof window !== "undefined" &&
    !(globalThis as any).process?.versions?.node
  ) {
    const blob = new Blob([code], { type: "text/javascript" });
    const url = URL.createObjectURL(blob);
    try {
      return (await import(/* @vite-ignore */ url)) as LoadedBeamModule;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Node / Vitest native ESM via data: URL
  const NodeBuffer = (globalThis as any).Buffer;
  const encoded = NodeBuffer
    ? NodeBuffer.from(code, "utf8").toString("base64")
    : btoa(unescape(encodeURIComponent(code)));
  const dataUrl = `data:text/javascript;base64,${encoded}`;
  return (await import(/* @vite-ignore */ dataUrl)) as LoadedBeamModule;
}

/**
 * Loads an ESTree Program AST directly into a live `BeamVM`.
 *
 * When imports use an absolute URL (`http(s)://`, `file://`, `data:`) via
 * `runtime_import`, this executes the AST verbatim as a **native ES module**
 * (`Blob` + `import()` in browsers, `data:` ESM + `import()` in Node) — zero
 * importmap required.
 *
 * If imports use a bare specifier (e.g. `"@beam-vm/runtime"` without a URL),
 * falls back to binding the local `@beam-vm/runtime` namespace directly.
 */
export async function loadEstreeAst(
  vm: BeamVM,
  astOrJson: ESTreeProgram | string
): Promise<LoadedBeamModule> {
  const raw: ESTreeProgram =
    typeof astOrJson === "string" ? JSON.parse(astOrJson) : astOrJson;

  if (hasResolvableImports(raw)) {
    const sm = new SimpleSourceMap();
    const generated = generate(raw as Parameters<typeof generate>[0], {
      sourceMap: sm as any,
      generator: pureGenerator
    });
    const code = generated + sm.toInlineComment();
    const mod = await importEsmSource(code);
    mod.registerAll(vm);
    return mod;
  }

  // Bare-specifier fallback (e.g. embedded AST with "@beam-vm/runtime")
  const transformedBody: Array<Record<string, unknown>> = [];
  const exportedNames: string[] = [];

  for (const node of raw.body) {
    if (node.type === "ImportDeclaration") {
      const specifiers = (node.specifiers as Array<Record<string, any>>) ?? [];
      for (const spec of specifiers) {
        if (spec.type === "ImportSpecifier") {
          const imported = spec.imported.name as string;
          const local = spec.local.name as string;
          transformedBody.push({
            type: "VariableDeclaration",
            kind: "const",
            declarations: [
              {
                type: "VariableDeclarator",
                id: { type: "Identifier", name: local },
                init: {
                  type: "MemberExpression",
                  object: { type: "Identifier", name: "__beam_rt__" },
                  property: { type: "Identifier", name: imported },
                  computed: false,
                  optional: false
                }
              }
            ]
          });
        } else if (spec.type === "ImportNamespaceSpecifier") {
          transformedBody.push({
            type: "VariableDeclaration",
            kind: "const",
            declarations: [
              {
                type: "VariableDeclarator",
                id: { type: "Identifier", name: spec.local.name },
                init: { type: "Identifier", name: "__beam_rt__" }
              }
            ]
          });
        }
      }
      continue;
    }

    if (node.type === "ExportNamedDeclaration" && node.declaration) {
      const decl = node.declaration as Record<string, unknown>;
      transformedBody.push(decl);
      const id = decl.id as { name?: string } | undefined;
      if (id?.name) {
        exportedNames.push(id.name);
      }
      continue;
    }
    transformedBody.push(node);
  }

  transformedBody.push({
    type: "ReturnStatement",
    argument: {
      type: "ObjectExpression",
      properties: exportedNames.map((name) => ({
        type: "Property",
        key: { type: "Identifier", name },
        value: { type: "Identifier", name },
        kind: "init",
        method: false,
        shorthand: true,
        computed: false
      }))
    }
  });

  const code = generate(
    {
      type: "Program",
      sourceType: "script",
      body: transformedBody
    } as Parameters<typeof generate>[0],
    { generator: pureGenerator }
  );

  const factory = new Function("__beam_rt__", code) as (
    rt: typeof Runtime
  ) => LoadedBeamModule;
  const exportsObj = factory(Runtime);
  exportsObj.registerAll(vm);
  return exportsObj;
}
