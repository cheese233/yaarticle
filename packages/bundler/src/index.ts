import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { GENERATOR, generate } from "astring";
import * as esbuild from "esbuild";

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
  body: unknown[];
}

/**
 * Converts an ESTree Program AST (object or JSON string) into JS source using `astring`.
 */
export function astToJs(astOrJson: ESTreeProgram | string): string {
  const ast: ESTreeProgram =
    typeof astOrJson === "string" ? JSON.parse(astOrJson) : astOrJson;
  return generate(ast as Parameters<typeof generate>[0], {
    generator: pureGenerator
  });
}

/**
 * esbuild plugin that loads `*.ast.json` ESTree AST files as ES modules.
 */
export function esbuildBeamAstPlugin(): esbuild.Plugin {
  return {
    name: "beam-js-ast",
    setup(build) {
      build.onLoad({ filter: /\.ast\.json$/ }, (args) => {
        const raw = readFileSync(args.path, "utf8");
        const contents = astToJs(raw);
        return {
          contents,
          loader: "js",
          resolveDir: dirname(args.path)
        };
      });
    }
  };
}

export interface BuildAstOptions {
  outfile?: string;
  bundle?: boolean;
  minify?: boolean;
  format?: esbuild.Format;
  platform?: esbuild.Platform;
  resolveDir?: string;
  external?: string[];
}

/**
 * Builds an ESTree AST (object, JSON string, or `.ast.json` file path) into JS via esbuild.
 */
export async function buildAstWithEsbuild(
  input: ESTreeProgram | string,
  options: BuildAstOptions = {}
): Promise<string> {
  const isFilePath = typeof input === "string" && input.endsWith(".ast.json");
  const baseConfig: esbuild.BuildOptions = {
    bundle: options.bundle ?? false,
    minify: options.minify ?? false,
    format: options.format ?? "esm",
    platform: options.platform ?? "neutral",
    external: options.external,
    write: Boolean(options.outfile),
    outfile: options.outfile,
    plugins: [esbuildBeamAstPlugin()]
  };

  const result = isFilePath
    ? await esbuild.build({
        ...baseConfig,
        entryPoints: [input]
      })
    : await esbuild.build({
        ...baseConfig,
        stdin: {
          contents: astToJs(input),
          loader: "js",
          resolveDir: options.resolveDir ?? process.cwd(),
          sourcefile: "beam-app.ast.js"
        }
      });

  if (options.outfile) {
    return readFileSync(options.outfile, "utf8");
  }
  return result.outputFiles?.[0]?.text ?? "";
}

const VIRTUAL_PREFIX = "\0beam-ast:";

/**
 * Rollup / Vite plugin that intercepts `*.ast.json` imports and emits JS from the ESTree AST.
 */
export function rollupBeamAstPlugin() {
  return {
    name: "beam-js-ast",
    enforce: "pre" as const,
    resolveId(source: string, importer?: string) {
      const cleanSource = source.split("?")[0];
      if (!cleanSource.endsWith(".ast.json")) return null;
      const fullPath = importer
        ? resolve(dirname(importer), cleanSource)
        : resolve(cleanSource);
      return `${VIRTUAL_PREFIX}${fullPath}.js`;
    },
    load(id: string) {
      if (!id.startsWith(VIRTUAL_PREFIX)) return null;
      const filePath = id.slice(VIRTUAL_PREFIX.length, -3);
      const raw = readFileSync(filePath, "utf8");
      return {
        code: astToJs(raw),
        map: null
      };
    }
  };
}

export const viteBeamAstPlugin = rollupBeamAstPlugin;
