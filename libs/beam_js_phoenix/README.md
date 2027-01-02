# BeamJS.Phoenix

Phoenix LiveView & Channel integration for [`beam_js`](https://hex.pm/packages/beam_js) interactive islands.

## Features

- **`BeamJS.Phoenix.Component`** — declare co-located `defserver` RPC handlers (with optional auth & error/stacktrace passthrough) and `defclient` LiveView-style `handle_event/3` + slot diffing compiled via `BeamJS`.
- **`BeamJS.Phoenix.Components`** — `<.beam_island>` SSR HEEx component.
- **`BeamJS.Phoenix.Channel` & `BeamJS.Phoenix.Socket`** — ready-to-mount Phoenix Socket and Channel for remote `Code.eval_string/1,2` compilation and `defserver` RPC calls.

## Installation

Add `beam_js_phoenix` to your list of dependencies in `mix.exs`:

```elixir
def deps do
  [
    {:beam_js_phoenix, "~> 0.1.0"}
  ]
end
```

Install the matching npm packages in your Phoenix assets directory:

```bash
pnpm add @beam-vm/phoenix@~0.1.0 @beam-vm/runtime@~0.1.0
```

## Keeping Hex & npm Versions Aligned

`beam_js_phoenix` (Hex) and `@beam-vm/phoenix` / `@beam-vm/runtime` (npm) are versioned in lockstep:

- Match `~> X.Y.0` in `mix.exs` with `~X.Y.0` in `package.json`:
  - `mix.exs`: `{:beam_js_phoenix, "~> 0.1.0"}`
  - `package.json`: `"@beam-vm/phoenix": "~0.1.0"`, `"@beam-vm/runtime": "~0.1.0"`
- Commit both `mix.lock` and your JS lockfile (`pnpm-lock.yaml` / `package-lock.json`), and upgrade Hex and npm packages together when moving across minor (`0.x`) or major (`1.x+`) versions.

## License

ISC — see [LICENSE](LICENSE).
