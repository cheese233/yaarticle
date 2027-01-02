import {
  ATOM_UNDEFINED,
  BeamPid,
  BeamPort,
  BeamRef,
  BeamTerm,
  atom,
  eqExact,
  tuple
} from "./terms.js";

const DEFAULT_REDUCTIONS = 2000;

export interface ProcessMonitor {
  readonly ref: BeamRef;
  readonly watcherPid: BeamPid;
  readonly targetPid: BeamPid;
  readonly tag?: BeamTerm;
}

export interface ManagedTimer {
  readonly ref: BeamRef;
  readonly expiresAt: number;
  handle: ReturnType<typeof setTimeout> | null;
  active: boolean;
}

export class BeamProcess {
  readonly pid: BeamPid;
  readonly mailbox: BeamTerm[] = [];
  readonly dict: Array<[BeamTerm, BeamTerm]> = [];
  readonly links = new Set<number>();
  readonly aliases = new Set<number>();
  scanIndex = 0;
  reductions = DEFAULT_REDUCTIONS;
  totalReductions = 0;
  alive = true;
  suspended = false;
  trapExit = false;
  priority: "low" | "normal" | "high" | "max" = "normal";
  groupLeaderPid: BeamPid;
  registeredName: string | null = null;
  // Per-process scratch slots for zero-allocation mutual tail calls
  tcFn: ((...args: any[]) => any) | null = null;
  tcMod = "";
  tcName = "";
  tcArity = 0;
  tc0: BeamTerm = undefined as unknown as BeamTerm;
  tc1: BeamTerm = undefined as unknown as BeamTerm;
  tc2: BeamTerm = undefined as unknown as BeamTerm;
  tc3: BeamTerm = undefined as unknown as BeamTerm;
  tc4: BeamTerm = undefined as unknown as BeamTerm;
  tc5: BeamTerm = undefined as unknown as BeamTerm;
  tc6: BeamTerm = undefined as unknown as BeamTerm;
  tc7: BeamTerm = undefined as unknown as BeamTerm;
  tcExtra: BeamTerm[] | null = null;
  private waiter: (() => void) | null = null;
  private resumeWaiter: (() => void) | null = null;

  constructor(id: number, groupLeaderPid?: BeamPid) {
    this.pid = Object.freeze({ tag: "pid", id });
    this.groupLeaderPid = groupLeaderPid ?? this.pid;
  }

  enqueue(msg: BeamTerm): void {
    if (!this.alive) return;
    this.mailbox.push(msg);
    if (this.waiter) {
      const wake = this.waiter;
      this.waiter = null;
      wake();
    }
  }

  peekMessage(): BeamTerm | undefined {
    if (this.scanIndex < this.mailbox.length) {
      return this.mailbox[this.scanIndex];
    }
    return undefined;
  }

  advanceScan(): void {
    this.scanIndex++;
  }

  removeMessage(): void {
    if (this.scanIndex < this.mailbox.length) {
      this.mailbox.splice(this.scanIndex, 1);
    }
    this.scanIndex = 0;
  }

  resetScan(): void {
    this.scanIndex = 0;
  }

  dictGet(key: BeamTerm): BeamTerm {
    for (const [k, v] of this.dict) {
      if (eqExact(k, key)) return v;
    }
    return ATOM_UNDEFINED;
  }

  dictPut(key: BeamTerm, val: BeamTerm): BeamTerm {
    for (let i = 0; i < this.dict.length; i++) {
      if (eqExact(this.dict[i][0], key)) {
        const old = this.dict[i][1];
        this.dict[i] = [key, val];
        return old;
      }
    }
    this.dict.push([key, val]);
    return ATOM_UNDEFINED;
  }

  dictErase(key: BeamTerm): BeamTerm {
    for (let i = 0; i < this.dict.length; i++) {
      if (eqExact(this.dict[i][0], key)) {
        const old = this.dict[i][1];
        this.dict.splice(i, 1);
        return old;
      }
    }
    return ATOM_UNDEFINED;
  }

  dictEraseAll(): Array<[BeamTerm, BeamTerm]> {
    const prev = [...this.dict];
    this.dict.length = 0;
    return prev;
  }

  suspend(): void {
    this.suspended = true;
  }

  resume(): void {
    this.suspended = false;
    if (this.resumeWaiter) {
      const wake = this.resumeWaiter;
      this.resumeWaiter = null;
      wake();
    }
  }

  async waitIfSuspended(): Promise<void> {
    while (this.suspended && this.alive) {
      await new Promise<void>((resolve) => {
        this.resumeWaiter = resolve;
      });
    }
  }

  waitForMessage(timeoutMs: number | "infinity"): Promise<"message" | "timeout"> {
    if (this.scanIndex < this.mailbox.length) {
      return Promise.resolve("message");
    }
    if (timeoutMs === 0) {
      return Promise.resolve("timeout");
    }
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      let settled = false;

      const finish = (outcome: "message" | "timeout") => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        if (this.waiter === onMsg) {
          this.waiter = null;
        }
        resolve(outcome);
      };

      const onMsg = () => finish("message");
      this.waiter = onMsg;

      if (timeoutMs !== "infinity") {
        timer = setTimeout(() => finish("timeout"), timeoutMs);
      }
    });
  }
}

export class Scheduler {
  private nextPid = 1;
  private nextRef = 1;
  private nextPort = 1;
  private nextUniqueInt = 0n;
  private readonly processes = new Map<number, BeamProcess>();
  private readonly registry = new Map<string, BeamPid>();
  private readonly monitors = new Map<number, ProcessMonitor>();
  private readonly aliasMap = new Map<number, BeamPid>();
  private readonly timers = new Map<number, ManagedTimer>();
  private readonly portsMap = new Map<number, { port: BeamPort; owner: BeamPid; data: BeamTerm; open: boolean }>();
  private yieldCounter = 0;
  readonly startedAtMs = Date.now();
  totalReductions = 0;

  makeRef(): BeamRef {
    return Object.freeze({ tag: "ref", id: this.nextRef++ });
  }

  uniqueInteger(positive = false): bigint {
    this.nextUniqueInt += 1n;
    return positive ? this.nextUniqueInt : this.nextUniqueInt - 576460752303423488n;
  }

  createPort(owner: BeamPid): BeamPort {
    const p: BeamPort = Object.freeze({ tag: "port", id: this.nextPort++ });
    this.portsMap.set(p.id, { port: p, owner, data: atom("undefined"), open: true });
    return p;
  }

  getPort(id: number) {
    return this.portsMap.get(id);
  }

  closePort(id: number): boolean {
    const entry = this.portsMap.get(id);
    if (!entry) return false;
    entry.open = false;
    this.portsMap.delete(id);
    return true;
  }

  listPorts(): BeamPort[] {
    return [...this.portsMap.values()].map((e) => e.port);
  }

  createProcess(groupLeaderPid?: BeamPid): BeamProcess {
    const proc = new BeamProcess(this.nextPid++, groupLeaderPid);
    this.processes.set(proc.pid.id, proc);
    return proc;
  }

  getProcess(pid: BeamPid): BeamProcess | undefined {
    return this.processes.get(pid.id);
  }

  getProcessById(id: number): BeamProcess | undefined {
    return this.processes.get(id);
  }

  listProcesses(): BeamPid[] {
    return [...this.processes.values()].filter((p) => p.alive).map((p) => p.pid);
  }

  isAlive(pid: BeamPid): boolean {
    const p = this.processes.get(pid.id);
    return Boolean(p && p.alive);
  }

  registerName(name: string, pid: BeamPid): boolean {
    if (this.registry.has(name)) return false;
    const proc = this.processes.get(pid.id);
    if (!proc || !proc.alive || proc.registeredName !== null) return false;
    this.registry.set(name, pid);
    proc.registeredName = name;
    return true;
  }

  unregisterName(name: string): boolean {
    const pid = this.registry.get(name);
    if (!pid) return false;
    this.registry.delete(name);
    const proc = this.processes.get(pid.id);
    if (proc && proc.registeredName === name) {
      proc.registeredName = null;
    }
    return true;
  }

  whereis(name: string): BeamPid | undefined {
    const pid = this.registry.get(name);
    if (pid && this.isAlive(pid)) return pid;
    if (pid) this.registry.delete(name);
    return undefined;
  }

  registeredNames(): string[] {
    return [...this.registry.keys()];
  }

  link(a: BeamProcess, bPid: BeamPid): boolean {
    const b = this.processes.get(bPid.id);
    if (!b || !b.alive) {
      if (a.trapExit) {
        a.enqueue(tuple(atom("EXIT"), bPid, atom("noproc")));
        return true;
      }
      return false;
    }
    a.links.add(bPid.id);
    b.links.add(a.pid.id);
    return true;
  }

  unlink(a: BeamProcess, bPid: BeamPid): void {
    a.links.delete(bPid.id);
    const b = this.processes.get(bPid.id);
    b?.links.delete(a.pid.id);
  }

  monitor(watcher: BeamProcess, targetPid: BeamPid, tag?: BeamTerm): BeamRef {
    const ref = this.makeRef();
    const target = this.processes.get(targetPid.id);
    if (!target || !target.alive) {
      const msg = tag
        ? tuple(tag, ref, atom("process"), targetPid, atom("noproc"))
        : tuple(atom("DOWN"), ref, atom("process"), targetPid, atom("noproc"));
      watcher.enqueue(msg);
      return ref;
    }
    this.monitors.set(ref.id, { ref, watcherPid: watcher.pid, targetPid, tag });
    return ref;
  }

  demonitor(ref: BeamRef, flush = false, watcher?: BeamProcess): boolean {
    const existed = this.monitors.delete(ref.id);
    if (flush && watcher) {
      for (let i = watcher.mailbox.length - 1; i >= 0; i--) {
        const m = watcher.mailbox[i];
        if (
          typeof m === "object" &&
          m !== null &&
          m.tag === "tuple" &&
          m.elements.length === 5 &&
          eqExact(m.elements[1], ref)
        ) {
          watcher.mailbox.splice(i, 1);
        }
      }
    }
    return existed;
  }

  createAlias(proc: BeamProcess): BeamRef {
    const ref = this.makeRef();
    proc.aliases.add(ref.id);
    this.aliasMap.set(ref.id, proc.pid);
    return ref;
  }

  unalias(ref: BeamRef): boolean {
    const pid = this.aliasMap.get(ref.id);
    if (!pid) return false;
    this.aliasMap.delete(ref.id);
    this.processes.get(pid.id)?.aliases.delete(ref.id);
    return true;
  }

  resolveAlias(ref: BeamRef): BeamPid | undefined {
    return this.aliasMap.get(ref.id);
  }

  scheduleTimer(
    delayMs: number,
    dest: BeamPid | string,
    msgBuilder: (ref: BeamRef) => BeamTerm
  ): BeamRef {
    const ref = this.makeRef();
    const expiresAt = Date.now() + Math.max(0, delayMs);
    const entry: ManagedTimer = { ref, expiresAt, handle: null, active: true };
    entry.handle = setTimeout(() => {
      if (!entry.active) return;
      entry.active = false;
      this.timers.delete(ref.id);
      const targetPid = typeof dest === "string" ? this.whereis(dest) : dest;
      if (targetPid) {
        this.send(targetPid, msgBuilder(ref));
      }
    }, Math.max(0, delayMs));
    this.timers.set(ref.id, entry);
    return ref;
  }

  cancelTimer(ref: BeamRef): number | false {
    const entry = this.timers.get(ref.id);
    if (!entry || !entry.active) return false;
    entry.active = false;
    if (entry.handle !== null) clearTimeout(entry.handle);
    this.timers.delete(ref.id);
    return Math.max(0, entry.expiresAt - Date.now());
  }

  readTimer(ref: BeamRef): number | false {
    const entry = this.timers.get(ref.id);
    if (!entry || !entry.active) return false;
    return Math.max(0, entry.expiresAt - Date.now());
  }

  private cleanupProcess(proc: BeamProcess, exitReason: BeamTerm): void {
    proc.alive = false;
    this.processes.delete(proc.pid.id);

    if (proc.registeredName !== null) {
      if (this.registry.get(proc.registeredName)?.id === proc.pid.id) {
        this.registry.delete(proc.registeredName);
      }
      proc.registeredName = null;
    }

    for (const aliasId of proc.aliases) {
      this.aliasMap.delete(aliasId);
    }
    proc.aliases.clear();

    // Notify linked processes
    for (const linkedId of proc.links) {
      const peer = this.processes.get(linkedId);
      if (peer && peer.alive) {
        peer.links.delete(proc.pid.id);
        if (peer.trapExit) {
          peer.enqueue(tuple(atom("EXIT"), proc.pid, exitReason));
        } else if (!eqExact(exitReason, atom("normal"))) {
          this.cleanupProcess(peer, exitReason);
        }
      }
    }
    proc.links.clear();

    // Notify monitoring processes
    for (const [monId, mon] of this.monitors) {
      if (mon.targetPid.id === proc.pid.id) {
        this.monitors.delete(monId);
        const watcher = this.processes.get(mon.watcherPid.id);
        if (watcher && watcher.alive) {
          const msg = mon.tag
            ? tuple(mon.tag, mon.ref, atom("process"), proc.pid, exitReason)
            : tuple(atom("DOWN"), mon.ref, atom("process"), proc.pid, exitReason);
          watcher.enqueue(msg);
        }
      }
    }
  }

  sendExitSignal(senderPid: BeamPid, targetPid: BeamPid, reason: BeamTerm): void {
    const target = this.processes.get(targetPid.id);
    if (!target || !target.alive) return;
    if (eqExact(reason, atom("kill"))) {
      this.cleanupProcess(target, atom("killed"));
      return;
    }
    if (target.trapExit) {
      target.enqueue(tuple(atom("EXIT"), senderPid, reason));
    } else if (!eqExact(reason, atom("normal"))) {
      this.cleanupProcess(target, reason);
    }
  }

  spawn(
    entry: (proc: BeamProcess) => Promise<BeamTerm>,
    opts?: { linkTo?: BeamProcess; monitorBy?: BeamProcess; groupLeader?: BeamPid }
  ): { pid: BeamPid; monitorRef?: BeamRef } {
    const proc = this.createProcess(opts?.groupLeader);
    if (opts?.linkTo) {
      proc.links.add(opts.linkTo.pid.id);
      opts.linkTo.links.add(proc.pid.id);
    }
    let monitorRef: BeamRef | undefined;
    if (opts?.monitorBy) {
      monitorRef = this.monitor(opts.monitorBy, proc.pid);
    }

    void (async () => {
      let exitReason: BeamTerm = atom("normal");
      try {
        await entry(proc);
      } catch (err: any) {
        if (err && typeof err === "object" && "reason" in err) {
          exitReason = err.reason as BeamTerm;
        } else {
          exitReason = atom("error");
        }
      } finally {
        this.cleanupProcess(proc, exitReason);
      }
    })();

    return { pid: proc.pid, monitorRef };
  }

  async runAndAwait(entry: (proc: BeamProcess) => Promise<BeamTerm>): Promise<BeamTerm> {
    const proc = this.createProcess();
    let exitReason: BeamTerm = atom("normal");
    try {
      return await entry(proc);
    } catch (err: any) {
      if (err && typeof err === "object" && "reason" in err) {
        exitReason = err.reason as BeamTerm;
      } else {
        exitReason = atom("error");
      }
      throw err;
    } finally {
      this.cleanupProcess(proc, exitReason);
    }
  }

  send(dest: BeamPid | BeamRef | string, msg: BeamTerm): BeamTerm {
    let targetPid: BeamPid | undefined;
    if (typeof dest === "string") {
      targetPid = this.whereis(dest);
    } else if (dest.tag === "ref") {
      targetPid = this.resolveAlias(dest);
    } else {
      targetPid = dest;
    }
    if (targetPid) {
      const proc = this.processes.get(targetPid.id);
      if (proc && proc.alive) {
        proc.enqueue(msg);
      }
    }
    return msg;
  }

  async yield(proc: BeamProcess): Promise<void> {
    proc.reductions = DEFAULT_REDUCTIONS;
    this.yieldCounter++;
    if (this.yieldCounter % 8 === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    } else {
      await Promise.resolve();
    }
  }

  async maybeYield(proc: BeamProcess): Promise<void> {
    if (proc.suspended) {
      await proc.waitIfSuspended();
    }
    proc.reductions--;
    proc.totalReductions++;
    this.totalReductions++;
    if (proc.reductions <= 0) {
      await this.yield(proc);
    }
  }
}
