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

## License

ISC — see [LICENSE](LICENSE).
