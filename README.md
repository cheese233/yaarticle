# BeamJS

A pure JS/TS BEAM VM runtime (`@beam-js/runtime`) paired with an isolated Elixir `Kernel` subset and a pure Elixir `.beam -> JS` AOT compiler (`BeamJS`), enabling Elixir code (including BEAM actors, pattern matching, closures, and `receive ... after`) to run in the browser and manipulate the DOM and Browser APIs.

## Architecture

- **Elixir Mix project** (`lib/`):
  - `BeamJS.compile/2` & `BeamJS.compile_quoted/2`: Pure Elixir macro/function that compiles a `do ... end` block with host `Kernel` excluded (`import Kernel, only: []`) and only `BeamJS.Kernel` in scope by default. `BeamJS.JS` and `BeamJS.DOM` are opt-in via `extra_modules: [BeamJS.JS, BeamJS.DOM]` and explicit `alias`.
  - `BeamJS.Kernel`: Minimal Elixir `Kernel` subset written in Elixir and compiled to `.beam` (no stock OTP/Elixir stdlib `.beam`s bundled).
  - `BeamJS.JS` & `BeamJS.DOM`: Generic JS FFI primitives and thin DOM wrappers that forward DOM events as BEAM messages to process mailboxes.
  - `BeamJS.ESTree` & `BeamJS.AOT`: Pure Elixir `.beam -> ESTree JS AST` AOT compiler built on OTP `:beam_disasm` & `:json`, emitting standard ESTree `Program` ASTs (`.ast.json`) targeting `@beam-js/runtime`.
- **JS AST Bundler** (`packages/bundler`, `@beam-js/bundler`):
  - Converts Elixir-generated ESTree `.ast.json` into JS via `astring` and provides plugins/helpers for **esbuild** (`esbuildBeamAstPlugin`, `buildAstWithEsbuild`) and **Rollup / Vite** (`rollupBeamAstPlugin`, `viteBeamAstPlugin`).
- **Pure JS BEAM VM** (`packages/runtime`, `@beam-js/runtime`):
  - Zero WASM / native dependencies.
  - Promise-based cooperative scheduler (`async` per process, `await` on `receive` and reduction yield) + lightweight tail-call trampoline + `switch (label)` BEAM jump dispatch.
  - Core `:erlang`, `:maps`, `:lists`, `:binary`, and `:beam_js_ffi` BIFs registered automatically by `createVM()`.
- **Browser Demo** (`examples/browser`):
  - Vite app (using `viteBeamAstPlugin()`) running 3 concurrent Elixir actors (Counter, Todo list, and a 250ms `receive ... after` Ticker) built directly from `examples/browser/src/app.ast.json`.

## Quick Start

```bash
# Install JS workspace dependencies
pnpm install

# Build @beam-js/runtime
pnpm build

# Run Elixir (ExUnit) and JS (Vitest + jsdom E2E) tests
mix test
pnpm test

# Compile the Elixir browser demo and run/build with Vite
pnpm demo:compile
pnpm demo:build
pnpm demo:dev
```
