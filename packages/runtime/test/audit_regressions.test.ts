import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildAstWithEsbuild } from "@beam-vm/bundler";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ATOM_FALSE,
  ATOM_TRUE,
  atom,
  beamMap,
  bif_binary_replace_3,
  bif_binary_replace_4,
  bif_binary_split_2,
  bif_binary_split_3,
  bif_erlang_round_1,
  binary,
  compareTerm,
  createVM,
  eqExact,
  float,
  list,
  listToArray,
  registerAllErlangBifs,
  tuple
} from "../src/index.js";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const RUNTIME_ENTRY = pathToFileURL(
  resolve(import.meta.dirname, "../dist/index.js")
).href;

let tempDir: string;

async function compileElixirModule(name: string, elixirBody: string): Promise<any> {
  const scriptPath = join(tempDir, `${name}.exs`);
  const astPath = join(tempDir, `${name}.ast.json`);
  const outPath = join(tempDir, `${name}.mjs`);
  const modName = `BeamJS.AuditReg.${name}`;

  const script = `
require BeamJS
ast_json = BeamJS.compile module: ${modName}, entry: {:main, 0}, runtime_import: ${JSON.stringify(RUNTIME_ENTRY)}, format: :json do
${elixirBody}
end
File.write!(${JSON.stringify(astPath)}, ast_json)
`;
  writeFileSync(scriptPath, script, "utf8");

  execFileSync("mix", ["run", "--no-compile", scriptPath], {
    cwd: REPO_ROOT,
    shell: true,
    stdio: "pipe"
  });

  await buildAstWithEsbuild(astPath, {
    outfile: outPath,
    format: "esm",
    bundle: false
  });

  return import(pathToFileURL(outPath).href);
}

describe("Round 1 Audit Regressions (Fixes #1-#15)", () => {
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "beam-js-audit-reg-"));
  });

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  // Fix #7: BEAM exact map key ordering
  it("#7 compares map keys using exact BEAM key order (int < float, -0.0 < +0.0, recursive compound keys)", () => {
    const mInt2 = beamMap([[2, atom("x")]]);
    const mFloat1 = beamMap([[float(1.0), atom("x")]]);
    expect(compareTerm(mInt2, mFloat1)).toBeLessThan(0);

    const mTupInt2 = beamMap([[tuple(2), atom("x")]]);
    const mTupFloat1 = beamMap([[tuple(float(1.0)), atom("x")]]);
    expect(compareTerm(mTupInt2, mTupFloat1)).toBeLessThan(0);

    const mInt1 = beamMap([[1, atom("x")]]);
    expect(compareTerm(mInt1, mFloat1)).toBeLessThan(0);

    const mBoth1 = beamMap([[1, atom("a")], [float(1.0), atom("b")]]);
    const mBoth2 = beamMap([[float(1.0), atom("b")], [1, atom("a")]]);
    expect(compareTerm(mBoth1, mBoth2)).toBe(0);

    const mNegZero = beamMap([[float(-0.0), atom("x")]]);
    const mPosZero = beamMap([[float(0.0), atom("x")]]);
    expect(compareTerm(mNegZero, mPosZero)).toBeLessThan(0);
  });

  // Fix #8: IEEE-754 round/1 precision
  it("#8 rounds IEEE-754 edge floats accurately without precision drift", () => {
    const vm = createVM({ extensions: [registerAllErlangBifs] });
    const proc = null as any;
    expect(bif_erlang_round_1(vm, proc, [float(0.49999999999999994)])).toBe(0);
    expect(bif_erlang_round_1(vm, proc, [float(-0.49999999999999994)])).toBe(0);
    expect(bif_erlang_round_1(vm, proc, [float(4503599627370497.0)])).toBe(4503599627370497);
    expect(bif_erlang_round_1(vm, proc, [float(-4503599627370497.0)])).toBe(-4503599627370497);
    expect(bif_erlang_round_1(vm, proc, [float(2.5)])).toBe(3);
    expect(bif_erlang_round_1(vm, proc, [float(-2.5)])).toBe(-3);
  });

  // Fix #10: Raw byte :binary.split/2,3 & :binary.replace/3,4
  it("#10 preserves arbitrary non-UTF-8 bytes in :binary.split and :binary.replace and validates empty patterns", () => {
    const vm = createVM({ extensions: [registerAllErlangBifs] });
    const proc = null as any;

    const raw = binary(new Uint8Array([255, 0, 254, 0, 128]));
    const sep = binary(new Uint8Array([0]));
    const parts = listToArray(
      bif_binary_split_3(vm, proc, [raw, sep, list(atom("global"))])
    );
    expect(parts.map((p: any) => [...p.bytes])).toEqual([[255], [254], [128]]);

    // List of patterns
    const raw2 = binary(new Uint8Array([255, 1, 254, 2, 128]));
    const parts2 = listToArray(
      bif_binary_split_3(vm, proc, [
        raw2,
        list(binary(new Uint8Array([1])), binary(new Uint8Array([2]))),
        list(atom("global"))
      ])
    );
    expect(parts2.map((p: any) => [...p.bytes])).toEqual([[255], [254], [128]]);

    // :trim and :trim_all
    const trailing = binary(new Uint8Array([0, 255, 0, 0]));
    const trimmed = listToArray(
      bif_binary_split_3(vm, proc, [trailing, sep, list(atom("global"), atom("trim"))])
    );
    expect(trimmed.map((p: any) => [...p.bytes])).toEqual([[], [255]]);
    const trimmedAll = listToArray(
      bif_binary_split_3(vm, proc, [trailing, sep, list(atom("global"), atom("trim_all"))])
    );
    expect(trimmedAll.map((p: any) => [...p.bytes])).toEqual([[255]]);

    // Raw binary.replace
    const replaced = bif_binary_replace_4(vm, proc, [
      raw,
      sep,
      binary(new Uint8Array([1])),
      list(atom("global"))
    ]) as any;
    expect([...replaced.bytes]).toEqual([255, 1, 254, 1, 128]);

    // Empty pattern throws :badarg
    expect(() => bif_binary_split_2(vm, proc, [raw, binary(new Uint8Array([]))])).toThrow();
    expect(() => bif_binary_split_2(vm, proc, [raw, list()])).toThrow();
    expect(() =>
      bif_binary_replace_3(vm, proc, [raw, binary(new Uint8Array([])), binary(new Uint8Array([1]))])
    ).toThrow();
  });

  // Fixes #1, #2, #3, #4, #5, #6, #9, #11, #12, #13, #14, #15 end-to-end via Elixir -> AOT -> JS
  it("passes all Elixir E2E audit regressions (#1-#6, #9, #11-#15) on a single BeamVM", async () => {
    const mod = await compileElixirModule(
      "AllE2E",
      `
      def match_signed(+1, -2), do: :signed_ok
      def match_signed(_, _), do: :no

      def side_effect(tag) do
        prev = :erlang.get(:eval_order) || []
        :erlang.put(:eval_order, prev ++ [tag])
        tag
      end

      def catch_nested_ok do
        try do
          val = :erlang.apply(fn ->
            res = catch_helper(:ok)
            res
          end, [])
          :erlang.error({:after_ok_catch, val})
        rescue
          e -> e
        end
      end

      def catch_helper(:ok), do: :ok
      def catch_helper(:throw), do: throw(:boom)
      def catch_helper(:exit), do: exit(:bye)
      def catch_helper(:error), do: :erlang.error(:oops)

      def do_erlang_catch(mode) do
        # Compile an actual Erlang :catch expression via Code? No, use :erlang.apply or try/catch + prior rescue
        prior =
          try do
            :erlang.error(:prior_err)
          rescue
            _ -> :recovered
          end

        inner =
          try do
            catch_helper(mode)
          catch
            :throw, v -> {:caught_throw, v}
            :exit, v -> {:caught_exit, v}
            :error, v -> {:caught_error, v}
          end

        {prior, inner}
      end

      def repeat_access(0, acc), do: acc
      def repeat_access(n, _acc) do
        m = %{a: %{b: 1}}
        v1 = get_in(m, [:a, fn :get, data, next -> next.(data[:b]) end])
        m2 = put_in(m, [:a, :b], n)
        m3 = update_in(m2, [:a, :b], &(&1 + 1))
        {popped, _} = pop_in(m3, [:a, :b])
        repeat_access(n - 1, {v1, popped})
      end

      def main() do
        # #1: Collectable.into/1 fresh closures across sequential comprehensions
        c1 = for x <- [3, 4], into: [1, 2], do: x
        c2 = for x <- [5, 6], into: [], do: x
        b1 = for x <- ["c", "d"], into: "ab", do: x
        b2 = for x <- ["x", "y"], into: "", do: x

        # #2: Access repeated calls (leak check verified in JS on vm afterwards)
        acc_res = repeat_access(30, nil)

        # #3: parens_map_field/2 compiles, loads, returns field value or raises KeyError cleanly
        m_parens = %{foo: 1}
        parens_ok = m_parens.foo()
        parens_err =
          try do
            m_parens.missing()
          rescue
            e -> e.__struct__
          end

        # #4: apply on non-atom module raises ArgumentError (:badarg), not UndefinedFunctionError
        non_mod = 123
        apply_err =
          try do
            non_mod.foo()
          rescue
            e -> e.__struct__
          end

        # #5: nested try/catch + stale x[2] recovery
        nested_ok = catch_nested_ok()
        c_ok = do_erlang_catch(:ok)
        c_throw = do_erlang_catch(:throw)
        c_exit = do_erlang_catch(:exit)
        c_error = do_erlang_catch(:error)

        # #6: non-byte-aligned bs_match_string
        <<5::3, rest::bitstring>> = <<5::3, 7::5>>
        <<0b10110::5, tail3::3>> = <<0b10110111::8>>
        bs_mismatch =
          try do
            <<5::3, _::bitstring>> = <<6::3, 7::5>>
            :bad
          rescue
            MatchError -> :match_err
          end

        # #9: interpolated ~w whitespace splitting
        w_a = "a"
        w_blank = "  \t\n "
        w1 = ~w"  \#{w_a}\t b\n\nc  "
        w2 = ~w"\#{w_blank}"
        w3 = ~w"\#{w_a}  bar"a
        w4 = ~w"\#{w_a}\tbar"c

        # #11: BadBooleanError tuple format
        bb_and =
          try do
            1 and true
          rescue
            e in BadBooleanError -> {e.operator, e.term}
          end

        bb_or =
          try do
            :nope or false
          rescue
            e in BadBooleanError -> {e.operator, e.term}
          end

        # #12: Exact KeyError / BadMapError tuples
        km = %{a: 1}
        ke =
          try do
            %{km | b: 2}
          rescue
            e in KeyError -> {e.key, e.term}
          end

        bme1 =
          try do
            %{123 | a: 1}
          rescue
            e in BadMapError -> e.term
          end

        bme2 =
          try do
            :maps.get(:a, 456)
          rescue
            e in BadMapError -> e.term
          end

        bme3 =
          try do
            map_size(:nope)
          rescue
            e in BadMapError -> e.term
          end

        # #13: Left-to-right arg eval in is_struct/2 and is_exception/2
        :erlang.put(:eval_order, [])
        _ = is_struct(side_effect(:first), side_effect(:second))
        order_struct = :erlang.get(:eval_order)

        :erlang.put(:eval_order, [])
        _ = is_exception(side_effect(:e1), side_effect(:e2))
        order_exc = :erlang.get(:eval_order)

        # #14: receive ... after invalid timeout raises :timeout_value
        t_neg =
          try do
            t = -1
            receive do _ -> :ok after t -> :to end
          rescue
            e in ErlangError -> e.original
          end

        t_flt =
          try do
            t = 1.5
            receive do _ -> :ok after t -> :to end
          rescue
            e in ErlangError -> e.original
          end

        t_atom =
          try do
            t = :bad
            receive do _ -> :ok after t -> :to end
          rescue
            e in ErlangError -> e.original
          end

        # #15: match patterns (++ and unary +/-), bitstring size(expr), remote Kernel.* bridging
        [1, 2] ++ rest_list = [1, 2, 3, 4]
        signed = match_signed(1, -2)
        n = 2
        <<bs_a::size(n * 8), bs_b::binary>> = <<1, 2, 3, 4>>
        k_min = Kernel.min(10, 20)
        k_cap = (&Kernel.+/2).(3, 4)
        k_apply = apply(Kernel, :div, [10, 3])
        k_exp = function_exported?(Kernel, :+, 2)

        %{
          c1: c1,
          c2: c2,
          b1: b1,
          b2: b2,
          acc_res: acc_res,
          parens_ok: parens_ok,
          parens_err: parens_err,
          apply_err: apply_err,
          nested_ok_struct: nested_ok.__struct__,
          c_ok: c_ok,
          c_throw: c_throw,
          c_exit: c_exit,
          c_error: c_error,
          rest_bits: bit_size(rest),
          tail3: tail3,
          bs_mismatch: bs_mismatch,
          w1: w1,
          w2: w2,
          w3: w3,
          w4: w4,
          bb_and: bb_and,
          bb_or: bb_or,
          ke: ke,
          bme1: bme1,
          bme2: bme2,
          bme3: bme3,
          order_struct: order_struct,
          order_exc: order_exc,
          t_neg: t_neg,
          t_flt: t_flt,
          t_atom: t_atom,
          rest_list: rest_list,
          signed: signed,
          bs_a: bs_a,
          bs_b: bs_b,
          k_min: k_min,
          k_cap: k_cap,
          k_apply: k_apply,
          k_exp: k_exp
        }
      end
      `
    );

    const vm = createVM();
    const res = (await mod.start(vm)) as any;
    const get = (k: string) => res.entries.find(([ek]: [any, any]) => ek.tag === "atom" && ek.name === k)?.[1];

    // #1
    expect(eqExact(get("c1"), list(1, 2, 3, 4))).toBe(true);
    expect(eqExact(get("c2"), list(5, 6))).toBe(true);
    expect(new TextDecoder().decode(get("b1").bytes)).toBe("abcd");
    expect(new TextDecoder().decode(get("b2").bytes)).toBe("xy");

    // #2: constant static internal functions, zero leaked __access_next__ modules
    expect(eqExact(get("acc_res"), tuple(1, 2))).toBe(true);
    expect(vm.loadedModules().filter((m) => m.includes("__access_next__"))).toEqual([]);
    expect(vm.getModuleFunctions("__beam_access_internal__").length).toBeLessThanOrEqual(5);

    // #3 & #4
    expect(get("parens_ok")).toBe(1);
    expect(get("parens_err")).toEqual(atom("Elixir.ArgumentError"));
    expect(get("apply_err")).toEqual(atom("Elixir.ArgumentError"));

    // #5
    expect(get("nested_ok_struct")).toEqual(atom("Elixir.ErlangError"));
    expect(eqExact(get("c_ok"), tuple(atom("recovered"), atom("ok")))).toBe(true);
    expect(eqExact(get("c_throw"), tuple(atom("recovered"), tuple(atom("caught_throw"), atom("boom"))))).toBe(true);
    expect(eqExact(get("c_exit"), tuple(atom("recovered"), tuple(atom("caught_exit"), atom("bye"))))).toBe(true);
    expect(eqExact(get("c_error"), tuple(atom("recovered"), tuple(atom("caught_error"), atom("oops"))))).toBe(true);

    // #6
    expect(get("rest_bits")).toBe(5);
    expect(get("tail3")).toBe(0b111);
    expect(get("bs_mismatch")).toEqual(atom("match_err"));

    // #9
    expect(listToArray(get("w1")).map((b: any) => new TextDecoder().decode(b.bytes))).toEqual(["a", "b", "c"]);
    expect(listToArray(get("w2"))).toEqual([]);
    expect(eqExact(get("w3"), list(atom("a"), atom("bar")))).toBe(true);
    expect(eqExact(get("w4"), list(list(97), list(98, 97, 114)))).toBe(true);

    // #11
    expect(eqExact(get("bb_and"), tuple(atom("and"), 1))).toBe(true);
    expect(eqExact(get("bb_or"), tuple(atom("or"), atom("nope")))).toBe(true);

    // #12
    expect(eqExact(get("ke"), tuple(atom("b"), beamMap([[atom("a"), 1]])))).toBe(true);
    expect(get("bme1")).toBe(123);
    expect(get("bme2")).toBe(456);
    expect(get("bme3")).toEqual(atom("nope"));

    // #13
    expect(eqExact(get("order_struct"), list(atom("first"), atom("second")))).toBe(true);
    expect(eqExact(get("order_exc"), list(atom("e1"), atom("e2")))).toBe(true);

    // #14
    expect(get("t_neg")).toEqual(atom("timeout_value"));
    expect(get("t_flt")).toEqual(atom("timeout_value"));
    expect(get("t_atom")).toEqual(atom("timeout_value"));

    // #15
    expect(eqExact(get("rest_list"), list(3, 4))).toBe(true);
    expect(get("signed")).toEqual(atom("signed_ok"));
    expect(get("bs_a")).toBe(258);
    expect([...get("bs_b").bytes]).toEqual([3, 4]);
    expect(get("k_min")).toBe(10);
    expect(get("k_cap")).toBe(7);
    expect(get("k_apply")).toBe(3);
    expect(get("k_exp")).toEqual(ATOM_TRUE);
  });

  // Also test raw Erlang `:catch` opcode (`catch_end`) directly (Fix #5)
  it("#5 handles raw Erlang catch/catch_end inside outer try without double-popping _cs", async () => {
    // Compile a tiny Erlang module using raw Erlang `catch` expression wrapped in `try`
    const scriptPath = join(tempDir, "raw_catch.exs");
    const astPath = join(tempDir, "raw_catch.ast.json");
    const outPath = join(tempDir, "raw_catch.mjs");

    const script = `
forms = [
  {:attribute, 1, :module, :audit_raw_catch},
  {:attribute, 2, :export, [main: 0]},
  {:function, 3, :main, 0, [
    {:clause, 3, [], [], [
      # Outer try wrapping a non-throwing Erlang catch, then throwing after it!
      {:try, 4,
        [
          {:match, 4, {:var, 4, :A}, {:catch, 4, {:integer, 4, 42}}},
          {:match, 5, {:var, 5, :B}, {:catch, 5, {:call, 5, {:remote, 5, {:atom, 5, :erlang}, {:atom, 5, :throw}}, [{:atom, 5, :boom}]}}},
          {:match, 6, {:var, 6, :C}, {:catch, 6, {:call, 6, {:remote, 6, {:atom, 6, :erlang}, {:atom, 6, :exit}}, [{:atom, 6, :bye}]}}},
          {:call, 7, {:remote, 7, {:atom, 7, :erlang}, {:atom, 7, :throw}}, [{:tuple, 7, [{:var, 7, :A}, {:var, 7, :B}, {:var, 7, :C}]}]}
        ],
        [],
        [
          {:clause, 8, [{:tuple, 8, [{:atom, 8, :throw}, {:var, 8, :R}, {:var, 8, :_}]}], [], [{:var, 8, :R}]}
        ],
        []}
    ]}
  ]}
]
{:ok, :audit_raw_catch, bin} = :compile.forms(forms)
ast = BeamJS.AOT.compile_modules([{:audit_raw_catch, bin}], entry: {:audit_raw_catch, :main, 0}, runtime_import: ${JSON.stringify(RUNTIME_ENTRY)})
File.write!(${JSON.stringify(astPath)}, BeamJS.to_json(ast))
`;
    writeFileSync(scriptPath, script, "utf8");
    execFileSync("mix", ["run", "--no-compile", scriptPath], { cwd: REPO_ROOT, shell: true, stdio: "pipe" });
    await buildAstWithEsbuild(astPath, { outfile: outPath, format: "esm", bundle: false });

    const mod = await import(pathToFileURL(outPath).href);
    const res = await mod.start(createVM());
    expect(
      eqExact(
        res,
        tuple(42, atom("boom"), tuple(atom("EXIT"), atom("bye")))
      )
    ).toBe(true);
  });

  // Round 2 Polish: #1 @enforce_keys struct!/1,2, #2 custom defexception Exception.message/1, #3 {mod, bin} extra_modules
  it("Round 2 Polish: enforces @enforce_keys in struct!/1,2, dispatches custom defexception message/1, and accepts {mod, bin} extra_modules with tree_shake: true", async () => {
    const scriptPath = join(tempDir, "round2_polish.exs");
    const astPath = join(tempDir, "round2_polish.ast.json");
    const outPath = join(tempDir, "round2_polish.mjs");

    const script = `
enforced_mods =
  Code.compile_quoted(quote do
    defmodule BeamJS.AuditReg.EnforcedStruct do
      @enforce_keys [:req]
      defstruct [:req, opt: 1]
    end
  end)

custom_ex_mods =
  Code.compile_quoted(quote do
    defmodule BeamJS.AuditReg.CustomErr do
      defexception [:code]
      def message(%{code: c}), do: "custom code=" <> to_string(c)
    end
  end)

block_ast = Code.string_to_quoted!("""
  alias BeamJS.AuditReg.EnforcedStruct
  alias BeamJS.AuditReg.CustomErr

  def main() do
    # #1a: struct!/2 with missing @enforce_keys raises ArgumentError
    missing_2 =
      try do
        struct!(EnforcedStruct, [])
      rescue
        e in ArgumentError -> {:arg_err, Exception.message(e)}
      end

    # #1b: struct!/1 with missing @enforce_keys raises ArgumentError
    missing_1 =
      try do
        struct!(EnforcedStruct)
      rescue
        e in ArgumentError -> {:arg_err, Exception.message(e)}
      end

    # #1c: struct!/2 with keyword list and map succeed
    ok_kw = struct!(EnforcedStruct, req: 42)
    ok_map = struct!(EnforcedStruct, %{req: 99, opt: 7})

    # #1d: struct!/2 with unknown key raises KeyError
    unknown_key =
      try do
        struct!(EnforcedStruct, req: 1, bad: 2)
      rescue
        e in KeyError -> {:key_err, e.key}
      end

    # #1e: struct/2 (non-bang) does NOT enforce keys
    non_bang = struct(EnforcedStruct, [])

    # #2a: Exception.message/1 dispatches to custom defexception message/1 (via raise Mod, attrs)
    custom_msg_1 =
      try do
        raise CustomErr, code: 404
      rescue
        e -> Exception.message(e)
      end

    # #2b: Exception.message/1 dispatches on literal struct %CustomErr{code: 500} under tree_shake: true
    custom_msg_2 =
      try do
        raise %CustomErr{code: 500}
      rescue
        e -> Exception.message(e)
      end

    %{
      missing_2: missing_2,
      missing_1: missing_1,
      ok_kw: {ok_kw.req, ok_kw.opt},
      ok_map: {ok_map.req, ok_map.opt},
      unknown_key: unknown_key,
      non_bang: {non_bang.req, non_bang.opt},
      custom_msg_1: custom_msg_1,
      custom_msg_2: custom_msg_2
    }
  end
""")

ast_json =
  BeamJS.compile_quoted(
    block_ast,
    module: BeamJS.AuditReg.Round2Polish,
    entry: {:main, 0},
    runtime_import: ${JSON.stringify(RUNTIME_ENTRY)},
    extra_modules: enforced_mods ++ custom_ex_mods,
    tree_shake: true,
    format: :json
  )

File.write!(${JSON.stringify(astPath)}, ast_json)
`;
    writeFileSync(scriptPath, script, "utf8");
    execFileSync("mix", ["run", "--no-compile", scriptPath], {
      cwd: REPO_ROOT,
      shell: true,
      stdio: "pipe"
    });
    await buildAstWithEsbuild(astPath, { outfile: outPath, format: "esm", bundle: false });

    const mod = await import(pathToFileURL(outPath).href);
    const res = (await mod.start(createVM())) as any;
    const get = (k: string) =>
      res.entries.find(([ek]: [any, any]) => ek.tag === "atom" && ek.name === k)?.[1];
    const dec = (b: any) => new TextDecoder().decode(b.bytes);

    // #1a & #1b
    const m2 = get("missing_2");
    expect(m2.elements[0]).toEqual(atom("arg_err"));
    expect(dec(m2.elements[1])).toContain(":req");

    const m1 = get("missing_1");
    expect(m1.elements[0]).toEqual(atom("arg_err"));
    expect(dec(m1.elements[1])).toContain(":req");

    // #1c, #1d, #1e
    expect(eqExact(get("ok_kw"), tuple(42, 1))).toBe(true);
    expect(eqExact(get("ok_map"), tuple(99, 7))).toBe(true);
    expect(eqExact(get("unknown_key"), tuple(atom("key_err"), atom("bad")))).toBe(true);
    expect(eqExact(get("non_bang"), tuple(atom("nil"), 1))).toBe(true);

    // #2a & #2b
    expect(dec(get("custom_msg_1"))).toBe("custom code=404");
    expect(dec(get("custom_msg_2"))).toBe("custom code=500");
  });
});
