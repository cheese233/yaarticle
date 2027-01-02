# BeamJS

Pure Elixir `.beam -> ESTree JS AST` AOT compiler and `Code.eval_string`-style compiler targeting a tree-shakeable browser BEAM VM (`@beam-vm/runtime`).

## Features

- **Zero runtime dependencies** — uses only Elixir and Erlang/OTP (`:beam_lib`, `:compiler`, `:json`).
- **AOT `.beam` Compiler (`BeamJS.AOT`)** — compiles BEAM bytecode to standard ESTree AST (`Program` map or JSON) with `try/catch`, bit-level binary matching, ESTree `loc` source tracking, call-graph DCE, and named BIF imports for tree-shaking.
- **Isolated `BeamJS.Kernel`** — safe, browser-targetable Elixir kernel subset.
- **Opt-in JS & DOM FFI (`BeamJS.JS`, `BeamJS.DOM`)** — DOM queries, event binding, island slot diffing (`bind_island/2`, `patch_slots/2`, `cleanup/1`).
- **Dynamic Eval (`BeamJS.Eval`)** — compiles Elixir source strings to ESTree AST on the fly.

## Installation

Add `beam_js` to your list of dependencies in `mix.exs`:

```elixir
def deps do
  [
    {:beam_js, "~> 0.1.0"}
  ]
end
```

Install the matching JavaScript runtime (and optional bundler plugin) from npm:

```bash
pnpm add @beam-vm/runtime@~0.1.0
pnpm add -D @beam-vm/bundler@~0.1.0
```

## Keeping Hex & npm Versions Aligned

`beam_js` (Hex) and `@beam-vm/runtime` / `@beam-vm/bundler` (npm) are released with **matching SemVer versions** and share the compiled AST/helper ABI:

- Pin the same `MAJOR.MINOR` line in both `mix.exs` and `package.json`:
  - `mix.exs`: `{:beam_js, "~> 0.1.0"}` (`>= 0.1.0 and < 0.2.0`)
  - `package.json`: `"@beam-vm/runtime": "~0.1.0"` (`>= 0.1.0 < 0.2.0`)
- Commit both `mix.lock` and your JS lockfile (`pnpm-lock.yaml` / `package-lock.json`) so CI and local environments always resolve the exact same compiler and runtime pair.
- When upgrading across a minor version in `0.x` (or major version in `1.x+`), bump `beam_js` and `@beam-vm/*` together in the same commit.

## Quick Start

```elixir
require BeamJS

ast_json =
  BeamJS.compile module: MyApp.Client, entry: {:main, 0}, format: :json do
    def main do
      1 + 2
    end
  end
```

To compile with browser FFI modules:

```elixir
BeamJS.compile(
  module: MyApp.Widget,
  entry: {:main, 0},
  extra_modules: [BeamJS.JS, BeamJS.DOM],
  format: :json
) do
  alias BeamJS.DOM

  def main do
    DOM.set_text(DOM.query("#status"), "Ready")
  end
end
```

## License

ISC — see [LICENSE](LICENSE).
