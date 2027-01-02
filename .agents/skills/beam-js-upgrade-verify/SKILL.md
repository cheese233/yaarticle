---
name: beam-js-upgrade-verify
description: >-
  End-to-end verification, adversarial edge-case testing, tree-shaking audit,
  official Elixir test suite runner, and real-world Hex benchmark workflow for
  upgrading BeamJS (`libs/beam_js` and `packages/*`) to new Elixir or Erlang/OTP
  versions. Use whenever tracking or adapting to a new Elixir/OTP release,
  adding BEAM opcodes/BIFs/Kernel macros, or auditing BeamJS runtime parity.
---

# BeamJS Elixir / OTP Upgrade & Verification Workflow

Follow these 6 stages in order whenever adapting `beam_js` and `@beam-vm/runtime`
to a new Elixir or Erlang/OTP version.

> **Important build order**: Elixir tests (`elixir_official_suite_test.exs`) and
> benchmarks execute Node against `packages/runtime/dist/index.js`. Always rebuild
> JS packages (`mix assets.build` or `pnpm --filter @beam-vm/runtime build`)
> **before** running `mix test` or `bench/run.exs` after any TypeScript change.

## Stage 1: API Surface & Compiler Opcode Diff

1. **Check host versions**:
   `elixir -e 'IO.puts("Elixir #{System.version()} / OTP #{:erlang.system_info(:otp_release)}")'`
2. **`Kernel` parity (`BeamJS.Kernel`)**:
   - Run `mix test libs/beam_js/test/beam_js_test.exs` to diff `Kernel.__info__(:functions)` and `Kernel.__info__(:macros)` against `BeamJS.Kernel.__info__/1`.
   - Keep complex runtime primitives split into standalone modules under `packages/runtime/src/kernel/*.ts` (modeled after `@beam-vm/phoenix`'s `Code.eval_string` extension pattern: individual `bif_*` named exports for AOT + opt-in `createKernel*Extension()`).
3. **`:erlang` BIF parity (`@beam-vm/runtime`)**:
   - Run `pnpm --filter @beam-vm/runtime test test/bifs.test.ts` to diff host `:erlang.module_info(:exports)` against exported `bif_erlang_*` functions and `registerAllErlangBifs`.
4. **Compiler helper & BEAM opcode disassembly check**:
   - Disassemble representative new Elixir constructs with `:beam_disasm.file/1` to spot newly emitted compiler helpers (e.g., `:elixir_erl_pass`, `defstruct` `@enforce_keys` `__struct__/1`, `defexception` `exception/1` & `message/1`) or new OTP BEAM instructions in `BeamJS.AOT`.
   - Check `:elixir_erl_pass.module_info(:exports)` and ensure any runtime helper emitted by Elixir's compiler pass is listed in `@bif_modules` in `libs/beam_js/lib/beam_js/aot.ex` and exported by `@beam-vm/runtime`.

## Stage 2: Tree-Shakeability & Bundle Isolation Audit

1. Keep `"sideEffects": false` in `packages/runtime/package.json` and annotate top-level pure initializers with `/*#__PURE__*/`.
2. Never import or reference full dynamic registrars (`registerAllErlangBifs`, `registerKernelPrimitives`) from the static AOT codepath.
3. Rebuild runtime and run:
   `pnpm --filter @beam-vm/runtime test test/treeshake.test.ts`
4. Verify:
   - Minimal AOT module (`def main(), do: 20 + 22`) shakes out **>85%** of the full runtime (staying < 16 KB minified) with zero unused BIFs or Kernel modules retained.
   - Individual primitives (`OnlyInspect`, `OnlyRegex`, `OnlyEtf`) stay isolated without pulling in sibling subsystems.

## Stage 3: Official Elixir Test Suite Verification

1. Sync or update official `elixir-lang/elixir` Kernel test fixtures under `libs/beam_js/test/fixtures/elixir_<ver>/` using the `.fixture` extension (so Mix does not execute them directly on host ExUnit).
2. Audit `libs/beam_js/test/support/official_suite_runner.ex` and `beam_ex_unit.ex`:
   - **No weakened assertions**: `BeamExUnit.assert_raise/3` must validate `Exception.message/1` against both expected binary strings and `~r/.../` regexes.
   - **No hidden skips**: Do not block `Kernel.*` remote calls; enforce tight `@min_passed` and `@max_compile_skipped` thresholds in `libs/beam_js/test/elixir_official_suite_test.exs` so `BeamJS.Kernel` compile regressions are never silently swallowed.
3. Run:
   `mix test libs/beam_js/test/elixir_official_suite_test.exs`

## Stage 4: Adversarial Edge-Case Audit

Read [references/edge-cases.md](./references/edge-cases.md) and verify every category against the new Elixir/OTP release, adding permanent regressions to `packages/runtime/test/audit_regressions.test.ts`.

Two mandatory rules when writing adversarial Elixir -> JS probes:
- **Parse with `Code.string_to_quoted!/1`**, never hygienic `quote do ... end` (which resolves unqualified macros to host `Kernel` instead of `BeamJS.Kernel`).
- **Defeat host constant-folding** by wrapping inputs in an opaque helper such as `def hide(x), do: :erlang.binary_to_term(:erlang.term_to_binary(x))` so the host Elixir compiler cannot fold operations at compile time before `BeamJS.AOT` sees them.

Run:
`pnpm --filter @beam-vm/runtime test test/audit_regressions.test.ts`

## Stage 5: Real-World Hex `.beam` & Island Benchmarks

Run the real-world benchmark suite against unmodified `.beam` binaries from `_build/dev/lib/*/ebin/` (`HPAX`, `MIME`, `Jason`, `Makeup.Lexers.ElixirLexer` / `NimbleParsec`), YaArticle Phoenix LiveView islands (`LikeButton`, `ThemeToggle`, `ArticleEnhancer`, `ElixirRepl`), `BeamJS.Eval.compile_string/2`, and the 100-process Actor Ring + ETF/Hash pipeline:

```bash
mix run --no-start libs/beam_js/bench/run.exs
```

Verify:
- **Zero unknown BEAM opcodes** when disassembling real third-party Hex `.beam` files.
- **100% exact output parity** (including deterministic ETF byte/CRC32/MD5 parity) between Node V8 `@beam-vm/runtime` and native OTP BEAM.
- No regressions in DCE elimination %, Gzip bundle sizes, V8 ops/sec, or post-GC retained heap.

## Stage 6: Full Monorepo Release Gate

Run the complete build and test gate before finalizing:

```bash
mix assets.build && mix compile --warnings-as-errors && mix test && mix pnpm test
```
