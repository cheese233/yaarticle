import * as Runtime from "@beam-js/runtime";
import { BeamTerm, BeamVM } from "@beam-js/runtime";
import { generate } from "astring";

export interface ESTreeProgram {
  type: "Program";
  sourceType?: "module" | "script";
  body: Array<Record<string, unknown>>;
}

export interface LoadedBeamModule {
  registerAll: (vm: BeamVM) => BeamVM;
  start?: (vm?: BeamVM, args?: BeamTerm[]) => Promise<BeamTerm>;
}

/**
 * Loads an ESTree Program AST directly into a live `BeamVM` in the browser
 * (or Node) using lightweight `astring` codegen — zero bundler or Blob URL needed.
 */
export function loadEstreeAst(
  vm: BeamVM,
  astOrJson: ESTreeProgram | string
): LoadedBeamModule {
  const raw: ESTreeProgram =
    typeof astOrJson === "string" ? JSON.parse(astOrJson) : astOrJson;

  const transformedBody: Array<Record<string, unknown>> = [];
  const exportedNames: string[] = [];

  for (const node of raw.body) {
    if (node.type === "ImportDeclaration") {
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

  const code = generate({
    type: "Program",
    sourceType: "script",
    body: transformedBody
  } as Parameters<typeof generate>[0]);

  const factory = new Function("B", code) as (
    B: typeof Runtime
  ) => LoadedBeamModule;
  const exportsObj = factory(Runtime);
  exportsObj.registerAll(vm);
  return exportsObj;
}
