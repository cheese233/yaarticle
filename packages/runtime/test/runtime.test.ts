import { describe, expect, it } from "vitest";
import {
  ATOM_FALSE,
  ATOM_NIL,
  ATOM_OK,
  ATOM_TRUE,
  NIL,
  atom,
  beamMap,
  binaryFromString,
  binaryToString,
  compareTerm,
  createVM,
  eq,
  eqExact,
  float,
  fromJs,
  jsRef,
  list,
  listToArray,
  mapGet,
  mapPut,
  registerJsFfi,
  tailCall,
  toJs,
  tuple
} from "../src/index.js";

describe("@beam-js/runtime terms", () => {
  it("distinguishes exact equality (=:=) from arithmetic equality (==)", () => {
    expect(eqExact(1, float(1.0))).toBe(false);
    expect(eq(1, float(1.0))).toBe(true);
    expect(eqExact(atom("ok"), ATOM_OK)).toBe(true);
    expect(eqExact(tuple(1, atom("a")), tuple(1, atom("a")))).toBe(true);
    expect(eqExact(binaryFromString("hi"), binaryFromString("hi"))).toBe(true);
  });

  it("orders terms according to BEAM ordering", () => {
    expect(compareTerm(1, atom("a"))).toBeLessThan(0);
    expect(compareTerm(atom("a"), tuple(1))).toBeLessThan(0);
    expect(compareTerm(tuple(1), beamMap())).toBeLessThan(0);
    expect(compareTerm(beamMap(), NIL)).toBeLessThan(0);
    expect(compareTerm(NIL, list(1))).toBeLessThan(0);
    expect(compareTerm(list(1), binaryFromString("a"))).toBeLessThan(0);
  });

  it("supports immutable map operations and JS conversions", () => {
    const m1 = beamMap([[atom("a"), 1]]);
    const m2 = mapPut(m1, atom("b"), binaryFromString("hello"));
    expect(mapGet(m1, atom("b"))).toBeUndefined();
    expect(binaryToString(mapGet(m2, atom("b")) as any)).toBe("hello");
    expect(toJs(m2)).toEqual({ a: 1, b: "hello" });
    expect(eqExact(fromJs([1, "x", true, null]), list(1, binaryFromString("x"), ATOM_TRUE, ATOM_NIL))).toBe(true);
  });
});

describe("@beam-js/runtime scheduler & trampoline", () => {
  it("handles deep tail recursion without stack overflow", async () => {
    const vm = createVM();
    vm.registerModule("bench", {
      "sum/2": (_vm, _proc, [n, acc]) => {
        const num = n as number;
        const a = acc as number;
        if (num === 0) return a;
        return tailCall("bench", "sum", 2, [num - 1, a + num]);
      }
    });

    const res = await vm.run("bench", "sum", [25000, 0]);
    expect(res).toBe(312512500);
  });

  it("supports spawn, send, selective receive, and after timeout", async () => {
    const vm = createVM();

    const result = await vm.scheduler.runAndAwait(async (proc) => {
      vm.scheduler.send(proc.pid, tuple(atom("ignored"), 1));
      vm.scheduler.send(proc.pid, tuple(atom("target"), 42));

      // Selective receive for :target while preserving :ignored
      let matched: any = null;
      while (true) {
        const msg = proc.peekMessage();
        if (msg === undefined) {
          await proc.waitForMessage("infinity");
          continue;
        }
        if (eqExact((msg as any).elements[0], atom("target"))) {
          proc.removeMessage();
          matched = (msg as any).elements[1];
          break;
        }
        proc.advanceScan();
      }

      // Now :ignored should still be at the head of the mailbox
      const leftover = proc.peekMessage();
      proc.removeMessage();

      // Timeout when mailbox is empty
      const timeoutOutcome = await proc.waitForMessage(15);
      return tuple(matched, (leftover as any).elements[0], atom(timeoutOutcome));
    });

    expect(eqExact(result, tuple(42, atom("ignored"), atom("timeout")))).toBe(true);
  });
});

describe("@beam-js/runtime core BIFs & JS FFI", () => {
  it("executes erlang, maps, and lists BIFs", async () => {
    const vm = createVM();
    expect(await vm.run("erlang", "+", [20, 22])).toBe(42);
    expect(await vm.run("erlang", "not", [ATOM_TRUE])).toBe(ATOM_FALSE);
    const rev = await vm.run("lists", "reverse", [list(1, 2, 3)]);
    expect(listToArray(rev)).toEqual([3, 2, 1]);
  });

  it("does not register JS FFI by default and supports opt-in registerJsFfi", async () => {
    const vm = createVM();
    expect(vm.hasFunction("beam_js_ffi", "global", 0)).toBe(false);

    registerJsFfi(vm);
    expect(vm.hasFunction("beam_js_ffi", "global", 0)).toBe(true);

    const obj = {
      count: 10,
      add(n: number) {
        return this.count + n;
      },
      async delayed(v: string) {
        return `async:${v}`;
      }
    };

    const ref = jsRef(obj);
    expect(await vm.run("beam_js_ffi", "get", [ref, binaryFromString("count")])).toBe(10);
    await vm.run("beam_js_ffi", "set", [ref, binaryFromString("count"), 25]);
    expect(
      await vm.run("beam_js_ffi", "call", [ref, binaryFromString("add"), list(5)])
    ).toBe(30);

    const promiseRef = await vm.run("beam_js_ffi", "call", [
      ref,
      binaryFromString("delayed"),
      list(binaryFromString("ok"))
    ]);
    const awaited = await vm.run("beam_js_ffi", "await", [promiseRef]);
    expect(binaryToString(awaited as any)).toBe("async:ok");
  });
});
