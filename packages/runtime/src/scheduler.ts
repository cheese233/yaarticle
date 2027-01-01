import { BeamPid, BeamRef, BeamTerm } from "./terms.js";

const DEFAULT_REDUCTIONS = 2000;

export class BeamProcess {
  readonly pid: BeamPid;
  readonly mailbox: BeamTerm[] = [];
  scanIndex = 0;
  reductions = DEFAULT_REDUCTIONS;
  alive = true;
  private waiter: (() => void) | null = null;

  constructor(id: number) {
    this.pid = Object.freeze({ tag: "pid", id });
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
  private readonly processes = new Map<number, BeamProcess>();
  private yieldCounter = 0;

  makeRef(): BeamRef {
    return Object.freeze({ tag: "ref", id: this.nextRef++ });
  }

  createProcess(): BeamProcess {
    const proc = new BeamProcess(this.nextPid++);
    this.processes.set(proc.pid.id, proc);
    return proc;
  }

  getProcess(pid: BeamPid): BeamProcess | undefined {
    return this.processes.get(pid.id);
  }

  spawn(entry: (proc: BeamProcess) => Promise<BeamTerm>): BeamPid {
    const proc = this.createProcess();
    void (async () => {
      try {
        await entry(proc);
      } catch (err) {
        // In MVP (no link/monitor), log unhandled process crash
        console.error(`[BEAM Process ${proc.pid.id} crashed]`, err);
      } finally {
        proc.alive = false;
        this.processes.delete(proc.pid.id);
      }
    })();
    return proc.pid;
  }

  async runAndAwait(entry: (proc: BeamProcess) => Promise<BeamTerm>): Promise<BeamTerm> {
    const proc = this.createProcess();
    try {
      return await entry(proc);
    } finally {
      proc.alive = false;
      this.processes.delete(proc.pid.id);
    }
  }

  send(pid: BeamPid, msg: BeamTerm): BeamTerm {
    const proc = this.processes.get(pid.id);
    if (proc && proc.alive) {
      proc.enqueue(msg);
    }
    return msg;
  }

  async yield(proc: BeamProcess): Promise<void> {
    proc.reductions = DEFAULT_REDUCTIONS;
    this.yieldCounter++;
    // Yield to macrotask periodically so browser paint / DOM events are never starved
    if (this.yieldCounter % 8 === 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    } else {
      await Promise.resolve();
    }
  }

  async maybeYield(proc: BeamProcess): Promise<void> {
    proc.reductions--;
    if (proc.reductions <= 0) {
      await this.yield(proc);
    }
  }
}
