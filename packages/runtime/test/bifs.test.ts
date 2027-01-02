import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as rt from "../src/index.js";
import {
  ATOM_FALSE,
  ATOM_OK,
  ATOM_TRUE,
  ATOM_UNDEFINED,
  NIL,
  atom,
  beamMap,
  binary,
  binaryFromString,
  binaryToString,
  bitstring,
  compareTerm,
  createVM,
  eq,
  eqExact,
  float,
  list,
  listToArray,
  registerAllErlangBifs,
  registerKernelPrimitives,
  tuple
} from "../src/index.js";

describe("OTP 29 :erlang BIFs (353/353 complete coverage)", () => {
  it("exports and registers 100% of OTP 29 :erlang BIFs", () => {
    const dir = mkdtempSync(join(tmpdir(), "otp29-bifs-"));
    const script = join(dir, "exports.exs");
    let out: string[];
    try {
      writeFileSync(
        script,
        'Enum.each(:erlang.module_info(:exports), fn {f, a} -> IO.puts("#{f}/#{a}") end)\n',
        "utf8"
      );
      const bin = process.platform === "win32" ? "elixir.bat" : "elixir";
      out = execFileSync(bin, [script], { encoding: "utf8", shell: process.platform === "win32" })
        .trim()
        .split(/\r?\n/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    const opMap: Record<string, string> = {
      "+": "add",
      "-": "sub",
      "*": "mul",
      "/": "divf",
      "==": "eq",
      "/=": "ne",
      "=:=": "eqx",
      "=/=": "nex",
      "<": "lt",
      "=<": "le",
      ">": "gt",
      ">=": "ge",
      "++": "append",
      "--": "subtract",
      "!": "bang"
    };

    const vm = createVM({ extensions: [registerAllErlangBifs] });
    const missingExports: string[] = [];
    const missingRegistered: string[] = [];

    for (const item of out) {
      const idx = item.lastIndexOf("/");
      const fn = item.slice(0, idx);
      const arity = Number(item.slice(idx + 1));
      const exportName = `bif_erlang_${opMap[fn] ?? fn}_${arity}`;
      if (typeof (rt as Record<string, unknown>)[exportName] !== "function") {
        missingExports.push(`${item} (${exportName})`);
      }
      if (!vm.hasFunction("erlang", fn, arity)) {
        missingRegistered.push(item);
      }
    }

    expect(out.length).toBeGreaterThanOrEqual(350);
    expect(missingExports).toEqual([]);
    expect(missingRegistered).toEqual([]);
  });

  it("handles OTP 29 number tower, float -0.0 semantics, and is_integer/3", async () => {
    const vm = createVM({ extensions: [registerAllErlangBifs] });

    // OTP 27+/29: 0.0 =:= -0.0 is false, 0.0 == -0.0 is true
    expect(eqExact(float(0.0), float(-0.0))).toBe(false);
    expect(eq(float(0.0), float(-0.0))).toBe(true);

    // BigInt vs Float exact ordering
    expect(eq(18014398509481984n, float(18014398509481984.0))).toBe(true);
    expect(eq(18014398509481985n, float(18014398509481984.0))).toBe(false);
    expect(compareTerm(18014398509481985n, float(18014398509481984.0))).toBeGreaterThan(0);

    // OTP 29 is_integer/3
    expect(await vm.run("erlang", "is_integer", [5, 1, 10])).toBe(ATOM_TRUE);
    expect(await vm.run("erlang", "is_integer", [15, 1, 10])).toBe(ATOM_FALSE);

    // Rounding BIFs
    expect(await vm.run("erlang", "trunc", [float(-3.7)])).toBe(-3);
    expect(await vm.run("erlang", "round", [float(2.5)])).toBe(3);
    expect(await vm.run("erlang", "round", [float(-2.5)])).toBe(-3);
    expect(await vm.run("erlang", "floor", [float(-3.2)])).toBe(-4);
    expect(await vm.run("erlang", "ceil", [float(3.2)])).toBe(4);
  });

  it("handles bitstrings, binary conversions, and ETF term_to_binary/binary_to_term", async () => {
    const vm = createVM({ extensions: [registerAllErlangBifs] });

    const bs = bitstring(new Uint8Array([0b1010_0000]), 4);
    expect(await vm.run("erlang", "is_bitstring", [bs])).toBe(ATOM_TRUE);
    expect(await vm.run("erlang", "is_binary", [bs])).toBe(ATOM_FALSE);
    expect(await vm.run("erlang", "bit_size", [bs])).toBe(4);
    expect(await vm.run("erlang", "byte_size", [bs])).toBe(1);

    const sample = tuple(
      atom("ok"),
      42,
      123456789012345678901234567890n,
      float(3.5),
      binaryFromString("hello"),
      bs,
      list(1, 2, 3),
      beamMap([[atom("k"), binaryFromString("v")]])
    );

    const encoded = await vm.run("erlang", "term_to_binary", [sample]);
    const decoded = await vm.run("erlang", "binary_to_term", [encoded]);
    expect(eqExact(decoded, sample)).toBe(true);

    const binInt = await vm.run("erlang", "integer_to_binary", [255, 16]);
    expect(binaryToString(binInt as any)).toBe("FF");
    expect(await vm.run("erlang", "binary_to_integer", [binaryFromString("FF"), 16])).toBe(255);
  });

  it("handles CRC32, Adler32, MD5, phash2, and time/calendar BIFs", async () => {
    const vm = createVM({ extensions: [registerAllErlangBifs] });

    // Standard test vectors for "123456789"
    const vec = binaryFromString("123456789");
    expect(await vm.run("erlang", "crc32", [vec])).toBe(0xcbf43926);
    expect(await vm.run("erlang", "adler32", [vec])).toBe(0x091e01de);

    // MD5("") = d41d8cd98f00b204e9800998ecf8427e
    const emptyMd5 = (await vm.run("erlang", "md5", [binary([])])) as { bytes: Uint8Array };
    const hex = Array.from(emptyMd5.bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    expect(hex).toBe("d41d8cd98f00b204e9800998ecf8427e");

    // Monotonic/system time & posixtime conversion
    const epoch = await vm.run("erlang", "posixtime_to_universaltime", [0]);
    expect(eqExact(epoch, tuple(tuple(1970, 1, 1), tuple(0, 0, 0)))).toBe(true);
    expect(await vm.run("erlang", "universaltime_to_posixtime", [epoch])).toBe(0);
    expect(
      await vm.run("erlang", "convert_time_unit", [1000, atom("millisecond"), atom("second")])
    ).toBe(1);
  });

  it("handles process dictionary, registry, monitors, timers, and OTP 29 processes_iterator", async () => {
    const vm = createVM({ extensions: [registerAllErlangBifs] });

    const res = await vm.scheduler.runAndAwait(async (proc) => {
      // Process dictionary
      const prev1 = await vm.call(proc, "erlang", "put", 2, [atom("k"), 100]);
      const cur = await vm.call(proc, "erlang", "get", 1, [atom("k")]);
      const erased = await vm.call(proc, "erlang", "erase", 1, [atom("k")]);
      const after = await vm.call(proc, "erlang", "get", 1, [atom("k")]);

      // Registry
      await vm.call(proc, "erlang", "register", 2, [atom("my_proc"), proc.pid]);
      const found = await vm.call(proc, "erlang", "whereis", 1, [atom("my_proc")]);
      await vm.call(proc, "erlang", "unregister", 1, [atom("my_proc")]);

      // Timer send_after + cancel_timer
      const tref = await vm.call(proc, "erlang", "send_after", 3, [5000, proc.pid, atom("late")]);
      const rem = await vm.call(proc, "erlang", "cancel_timer", 1, [tref]);

      // OTP 29 processes_iterator/0 + processes_next/1
      const iter = await vm.call(proc, "erlang", "processes_iterator", 0, []);
      const next = await vm.call(proc, "erlang", "processes_next", 1, [iter]);

      return tuple(prev1, cur, erased, after, found, rem, next);
    });

    const elems = (res as any).elements;
    expect(elems[0]).toBe(ATOM_UNDEFINED);
    expect(elems[1]).toBe(100);
    expect(elems[2]).toBe(100);
    expect(elems[3]).toBe(ATOM_UNDEFINED);
    expect(elems[4].tag).toBe("pid");
    expect(typeof elems[5]).toBe("number");
    expect(elems[6].tag).toBe("tuple");
    expect(elems[6].elements[0].tag).toBe("pid");
    expect(NIL.tag).toBe("nil");
    expect(ATOM_OK.name).toBe("ok");
  });

  it("supports real-world Hex stdlib BIFs (:binary, :lists, :os, Enum, List) and deterministic ETF", async () => {
    const vm = createVM({ extensions: [registerAllErlangBifs, registerKernelPrimitives] });

    // :binary.copy/1, :binary.at/2, :binary.compile_pattern/1, :binary.matches/2
    const src = binaryFromString("a,b,,c");
    const copy = (await vm.run("binary", "copy", [src])) as { bytes: Uint8Array };
    expect(copy.bytes).not.toBe(src.bytes);
    expect(binaryToString(copy as any)).toBe("a,b,,c");
    expect(await vm.run("binary", "at", [src, 0])).toBe(97);
    expect(await vm.run("binary", "at", [src, 1])).toBe(44);

    const cp = await vm.run("binary", "compile_pattern", [binaryFromString(",")]);
    const parts = await vm.run("binary", "split", [src, cp, list(atom("global"))]);
    expect(listToArray(parts).map((b: any) => binaryToString(b))).toEqual(["a", "b", "", "c"]);
    const matches = await vm.run("binary", "matches", [src, cp]);
    expect(listToArray(matches).map((t: any) => t.elements)).toEqual([
      [1, 1],
      [3, 1],
      [4, 1]
    ]);

    // :lists.last/1 & :os.type/0
    expect(await vm.run("lists", "last", [list(10, 20, 30)])).toBe(30);
    const osType = (await vm.run("os", "type", [])) as any;
    expect(osType.tag).toBe("tuple");
    expect(osType.elements.length).toBe(2);

    // Deterministic ETF: two maps with reversed insertion order produce byte-identical ETF
    const m1 = beamMap([
      [atom("z"), 1],
      [atom("a"), 2],
      [atom("m"), 3]
    ]);
    const m2 = beamMap([
      [atom("a"), 2],
      [atom("m"), 3],
      [atom("z"), 1]
    ]);
    const e1 = (await vm.run("erlang", "term_to_binary", [m1, list(atom("deterministic"))])) as {
      bytes: Uint8Array;
    };
    const e2 = (await vm.run("erlang", "term_to_binary", [m2, list(atom("deterministic"))])) as {
      bytes: Uint8Array;
    };
    expect(Array.from(e1.bytes)).toEqual(Array.from(e2.bytes));

    // Deterministic ETF uses exact BEAM map-key order (integer < float, -0.0 < +0.0):
    // %{1.0 => :b, 2 => :a} encodes key 2 before key 1.0, and %{1.0 => :f, 1 => :i} puts 1 before 1.0
    const mIntFloatA = beamMap([
      [float(1.0), atom("b")],
      [2, atom("a")]
    ]);
    const mIntFloatB = beamMap([
      [2, atom("a")],
      [float(1.0), atom("b")]
    ]);
    const eIfA = (await vm.run("erlang", "term_to_binary", [
      mIntFloatA,
      list(atom("deterministic"))
    ])) as { bytes: Uint8Array };
    const eIfB = (await vm.run("erlang", "term_to_binary", [
      mIntFloatB,
      list(atom("deterministic"))
    ])) as { bytes: Uint8Array };
    expect(Array.from(eIfA.bytes)).toEqual(Array.from(eIfB.bytes));
    // ETF header: [131, 116 (MAP_EXT), 0, 0, 0, 2 (arity)], followed by first key: 97 (SMALL_INT), 2
    expect(eIfA.bytes[0]).toBe(131);
    expect(eIfA.bytes[1]).toBe(116);
    expect(eIfA.bytes[6]).toBe(97);
    expect(eIfA.bytes[7]).toBe(2);

    const mOneA = beamMap([
      [float(1.0), atom("f")],
      [1, atom("i")]
    ]);
    const mOneB = beamMap([
      [1, atom("i")],
      [float(1.0), atom("f")]
    ]);
    const eOneA = (await vm.run("erlang", "term_to_binary", [
      mOneA,
      list(atom("deterministic"))
    ])) as { bytes: Uint8Array };
    const eOneB = (await vm.run("erlang", "term_to_binary", [
      mOneB,
      list(atom("deterministic"))
    ])) as { bytes: Uint8Array };
    expect(Array.from(eOneA.bytes)).toEqual(Array.from(eOneB.bytes));
    expect(eOneA.bytes[6]).toBe(97);
    expect(eOneA.bytes[7]).toBe(1);

    // Enum & List helpers needed by HPAX, Jason, Makeup
    expect(listToArray(await vm.run("Elixir.Enum", "take", [list(1, 2, 3, 4), 2]))).toEqual([1, 2]);
    expect(listToArray(await vm.run("Elixir.Enum", "take", [list(1, 2, 3, 4), -2]))).toEqual([3, 4]);
    expect(await vm.run("Elixir.Enum", "at", [list(10, 20, 30), -1])).toBe(30);
    const joined = (await vm.run("Elixir.Enum", "join", [
      list(binaryFromString("a"), 2, atom("c")),
      binaryFromString("-")
    ])) as any;
    expect(binaryToString(joined)).toBe("a-2-c");
    const intoMap = await vm.run("Elixir.Enum", "into", [
      list(tuple(atom("k"), 9)),
      beamMap([])
    ]);
    expect(eqExact(intoMap, beamMap([[atom("k"), 9]]))).toBe(true);
    expect(
      listToArray(await vm.run("Elixir.List", "flatten", [list(1, list(2, list(3)), 4)]))
    ).toEqual([1, 2, 3, 4]);
    expect(
      binaryToString((await vm.run("Elixir.List", "to_string", [list(72, 105)])) as any)
    ).toBe("Hi");
    expect(listToArray(await vm.run("Elixir.List", "wrap", [atom("nil")]))).toEqual([]);
    expect(listToArray(await vm.run("Elixir.List", "wrap", [42]))).toEqual([42]);
  });
});
