# Article Monorepo — BeamJS & BeamJS.Phoenix

A Mix Umbrella + pnpm workspace monorepo housing:

## Elixir Umbrella Apps (`apps/`)

- **`apps/beam_js`**: Core pure Elixir `.beam -> ESTree JS AST` compiler and isolated `BeamJS.Kernel` subset:
  - `BeamJS.compile/2` & `BeamJS.compile_quoted/2`: Compiles a `do ... end` block with host `Kernel` excluded (`import Kernel, only: []`) and only `BeamJS.Kernel` in scope by default (`BeamJS.JS` and `BeamJS.DOM` are opt-in via `extra_modules: [BeamJS.JS, BeamJS.DOM]`).
  - `BeamJS.ESTree` & `BeamJS.AOT`: Disassembles OTP `.beam` bytecode via `:beam_disasm` and emits standard ESTree `Program` ASTs (`.ast.json`) using OTP `:json`.
  - `BeamJS.Eval.compile_string/2`: Compiles an Elixir expression string + binding variable names into a minimal ESTree AST module returning `{result, updated_binding_map}` for remote `Code.eval_string/1,2`.
- **`apps/beam_js_phoenix`**: Phoenix & LiveView integration library:
  - `BeamJS.Phoenix.Channel`: Phoenix Channel handling `"eval"` remote compilation for browser-side `Code.eval_string/1,2` (with optional `:authorize` callback).
  - `BeamJS.Phoenix.Socket`: Ready-to-mount Phoenix Socket for `"beam_js:*"`.
  - `BeamJS.Phoenix.Components`: `<.beam_root>` HEEx component wiring Phoenix LiveView Hooks and embedded ESTree AST payloads.

## JavaScript Packages (`packages/`)

- **`packages/runtime` (`@beam-js/runtime`)**: Pure JS/TS BEAM VM (zero WASM), Promise-based cooperative scheduler, tail-call trampoline, core Erlang BIFs, JS/DOM FFI, and a first-class BIF extension API (`vm.extend`, `vm.registerBif`, `vm.registerBifs`, `vm.getBif`, `createVM({ extensions })`).
- **`packages/bundler` (`@beam-js/bundler`)**: Converts Elixir-generated ESTree `.ast.json` into JS via `astring` with plugins for **esbuild** (`esbuildBeamAstPlugin`, `buildAstWithEsbuild`) and **Rollup / Vite** (`rollupBeamAstPlugin`, `viteBeamAstPlugin`).
- **`packages/phoenix` (`@beam-js/phoenix`)**: Browser SDK providing `loadEstreeAst` (in-browser `astring` loader), `createPhoenixEvalExtension` (extends `"Elixir.Code"` with native `eval_string/1` and `eval_string/2` BIFs backed by Phoenix Channel remote compilation while keeping live BEAM values like `Pid`/`JsRef` in the browser VM), and `createBeamJSHook` (Phoenix LiveView Hook).

## Browser Demo (`examples/browser`)

- Vite app using `viteBeamAstPlugin()` to bundle `examples/browser/src/app.ast.json` (compiled from `examples/browser/demo.exs`) running 3 concurrent Elixir actors (Counter, Todo, and a 250ms `receive ... after` Ticker).

## Quick Start

```bash
# Install dependencies
pnpm install
mix deps.get

# Build JS packages
pnpm build

# Run all Elixir (Umbrella ExUnit + Phoenix ChannelTest/LiveViewTest) & Vitest suites
mix test
pnpm test

# Compile & build the Vite browser demo
pnpm demo:compile
pnpm demo:build
pnpm demo:dev
```
