# @beam-vm/runtime

Tree-shakeable pure TypeScript/JavaScript BEAM VM runtime for [`beam_js`](https://hex.pm/packages/beam_js) AOT-compiled Elixir modules.

## Installation

```bash
pnpm add @beam-vm/runtime
```

## Features

- `sideEffects: false` with individual named `bif_*` exports for bundler tree-shaking
- Cooperative Promise scheduler, BEAM actors (`spawn`, `send`, selective `receive` with `after` timeouts)
- Tail-call trampoline and bit-level binary matching (`BsMatchState`)
- Extensible `BeamVM` BIF registration API

## License

ISC — see [LICENSE](LICENSE).
