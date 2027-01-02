# BeamJS Adversarial Edge-Case Checklist

When upgrading Elixir or Erlang/OTP, test all 6 categories below (using `Code.string_to_quoted!/1` + `hide/1` to prevent host constant-folding).

## 1. BEAM Term Ordering, Equality & Number Tower
- **Float signed zero**: `0.0 == -0.0` is `true`, while `0.0 === -0.0` (`=:=`) is `false` (OTP 27+/29+). Preserve `-0.0` literals through AOT emission and ETF roundtrips.
- **Exact map key ordering (`compareMapKey`)**: Map keys (including numbers nested inside tuple/list/map keys) sort by **exact** order where `integer < float` always and `-0.0 < +0.0` (e.g. `%{2 => :x} < %{1.0 => :x}` is `true`; `%{1 => :a, 1.0 => :b} < %{1.0 => :b, 1 => :a}` is `false`), whereas map **values** compare with arithmetic `compareTerm`.
- **Deterministic ETF (`term_to_binary(term, [:deterministic])`)**: Must sort map entries using `compareMapKey` (not arithmetic `compareTerm`) so mixed int/float keys match OTP byte-for-byte.
- **BigInt <-> Float ordering & `round/1`**: Exact comparison across `2^53` boundary (`18014398509481984 == 18014398509481984.0`, `18014398509481985 > 18014398509481984.0`), and `round/1` without `v + 0.5` IEEE-754 drift (`round(0.49999999999999994) == 0`, `round(4503599627370497.0) == 4503599627370497`).

## 2. Bit-Level Binaries & Raw Byte BIFs
- **Non-byte-aligned `:bs_match_string`**: When OTP coalesces constant bit prefixes (e.g. `<<1::1, 0::1, 1::1, rest::bitstring>>`), `bsMatchBytes` must match and advance the exact `bits` count (not `bytes.length * 8`).
- **Unaligned signed/unsigned & float16/32/64 + UTF-8/16/32**: Roundtrip `<<-3::signed-5, 5::unsigned-3, 1.5::float-16>>` and invalid surrogate/codepoint rejection.
- **Raw non-UTF8 bytes in `:binary.*`**: `:binary.split/2,3`, `:binary.replace/3,4`, `:binary.match/2`, `:binary.matches/2` (including `:binary.compile_pattern/1`, pattern lists, `:global`, `:trim`, `:trim_all`) must operate on raw `Uint8Array` bytes without UTF-8 `TextDecoder` `U+FFFD` corruption on bytes `>= 0x80`, and raise `:badarg` on empty pattern `<<>>`.

## 3. Singleton VM Re-Entrancy & Zero Closure Leaks
- **`Collectable.into/1` re-entrancy**: Sequential comprehensions on the same VM (`for x <- [3, 4], into: [1, 2], do: x` followed by `for x <- [5, 6], into: [], do: x`, and binary `into:`) must pass `origCollectable` via `makeFun` `env`, never closing over the first call's `collectable` in a cached BIF registration.
- **`Access` lens memory safety**: Repeated `get_in`/`put_in`/`update_in`/`pop_in`/`get_and_update_in` calls (including 3-arity dynamic function lenses) must use static handlers + `makeFun` `env` with zero leaked entries in `vm.modules`.

## 4. Control Flow, Exceptions & Error Tuple Fidelity
- **Nested Erlang `:catch` inside outer `try`**: Ensure JS `CatchClause` + `:catch_end` never double-pops the `_cs` handler stack (which would drop an enclosing `try/rescue`) and never reads a stale `BeamError` when `:catch` exits normally.
- **Inline Elixir `rescue` error shapes**: Emit `{:badbool, :and | :or, term}` (for `BadBooleanError`), `{:badkey, key, map}` (for `KeyError` in `%{m | k: v}`, `:erlang.map_get/2`, `:maps.get/2`, `:maps.update/3`), and `{:badmap, term}` (for `BadMapError`) so Elixir's compiled inline `rescue` guards match before `Exception.normalize/3`.
- **Dynamic call & receive validation**: `m.foo()` (0-arg parens map/remote via `:elixir_erl_pass.parens_map_field/2`), non-atom `apply` (`123.foo()` -> `:badarg` `ArgumentError`, not `:undef`), and invalid `receive ... after timeout` (negative, float, or non-`:infinity` atom -> `:timeout_value`).
- **Evaluation order**: Multi-argument macros (`is_struct/2`, `is_exception/2`) must evaluate arguments strictly left-to-right even when the second argument fails type validation.

## 5. `BeamJS.Kernel` Pattern / Guard Rewriting & Remote Bridging
- **Match patterns & bitstring `size(...)`**: `GuardRewriter` must rewrite `[a, b] ++ rest`, unary `+n` / `-n`, 0-arg `fn () when guard ->`, and `<<x::size(expr)>>` across function heads, `=`, `<-`, and `->` clauses.
- **Interpolated sigils**: `~w"#{s}"` / `~w"#{s}"a` / `~w"#{s}"c` must split on arbitrary runs of spaces, `\t`, `\n`, `\r` and return `[]` on whitespace-only strings.
- **Remote `Kernel.*` bridging**: `Kernel.min/2`, `&Kernel.+/2`, `apply(Kernel, :div, [10, 3])`, `function_exported?(Kernel, :+, 2)`, `macro_exported?(Kernel, :if, 2)` must resolve cleanly to `BeamJS.Kernel` without bundling stock `Elixir.Kernel`.

## 6. Structs, Custom Exceptions & DCE Retention
- **`@enforce_keys` in `struct!/1,2`**: Delegate `struct!(Mod, kv)` to `Mod.__struct__/1` when present, ensuring bytecode dependencies (`Enum.reduce/3`, `List.delete/2`, `ArgumentError.exception/1`) are registered BIFs.
- **Custom `defexception` `message/1`**: `Exception.message/1` must dispatch asynchronously to `Mod.message/1` when defined on the exception module.
- **Literal struct DCE retention & in-memory modules**: `BeamJS.AOT` literal scanning must traverse map/struct literals so `tree_shake: true` retains `__struct__/0,1`, `exception/1`, and `message/1`; `BeamJS.compile_quoted/2` `:extra_modules` must accept both module atoms and `{mod, beam_bin}` tuples.
