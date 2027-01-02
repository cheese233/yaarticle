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
});
