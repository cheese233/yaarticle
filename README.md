# Article Monorepo — BeamJS + Phoenix

A Mix Umbrella + pnpm workspace full-stack Elixir/Phoenix monorepo:

## Elixir Umbrella Apps (`apps/`)

- **`apps/article`**: Full-stack Phoenix application (Bandit + `BeamJS.Phoenix.Socket` + `ArticleWeb.PageController` + `ArticleWeb.BeamApp`) running 4 concurrent Elixir actors in the browser:
  1. **Interactive Elixir REPL** (`Code.eval_string/2` compiled remotely over Phoenix Channel with persistent bindings and DOM access)
  2. **Counter Actor**
  3. **Todo Actor**
  4. **250ms `receive ... after` Ticker Actor**
- **`apps/beam_js`**: Pure Elixir `.beam -> ESTree JS AST` AOT compiler (`BeamJS.ESTree`, `BeamJS.AOT` with call-graph DCE & named imports), isolated `BeamJS.Kernel` subset, opt-in `BeamJS.JS`/`BeamJS.DOM`, and `BeamJS.Eval.compile_string/2`.
- **`apps/beam_js_phoenix`**: Phoenix integration library (`BeamJS.Phoenix.Channel`, `BeamJS.Phoenix.Socket`, `BeamJS.Phoenix.Components`).

## JavaScript Packages (`packages/`)

- **`packages/runtime` (`@beam-js/runtime`)**: Tree-shakeable pure JS/TS BEAM VM (`sideEffects: false`, individual named BIF exports, Promise cooperative scheduler, tail-call trampoline, and `BeamVM` BIF extension API).
- **`packages/bundler` (`@beam-js/bundler`)**: ESTree `.ast.json` -> JS bundler plugins for **esbuild** and **Rollup / Vite**.
- **`packages/phoenix` (`@beam-js/phoenix`)**: Native ESM `Blob`/URL AST loader (`loadEstreeAst`), `Elixir.Code.eval_string/1,2` BIF extension (`createPhoenixEvalExtension`), and Phoenix LiveView Hook (`createBeamJSHook`).

## Quick Start

```bash
# Install dependencies
pnpm install
mix deps.get

# Build all JS packages and apps/article/priv/static/assets/{main.js,beam-js-runtime.js}
pnpm build

# Run all Elixir (Umbrella ExUnit + Phoenix ChannelTest/LiveViewTest) & Vitest suites
mix test
pnpm test

# Start the Phoenix app at http://localhost:4000/
mix phx.server
```
