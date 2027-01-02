import {
  ATOM_FALSE,
  ATOM_OK,
  ATOM_TRUE,
  ATOM_UNDEFINED,
  BeamPid,
  BeamPort,
  BeamRef,
  BeamTerm,
  NIL,
  atom,
  eqExact,
  isAtom,
  isFun,
  isInteger,
  isPid,
  isPort,
  isRef,
  isTuple,
  list,
  listToArray,
  makeFun,
  port,
  tuple
} from "../terms.js";
import { BeamError, BeamFn, BeamVM, tailCall } from "../vm.js";
import { BeamProcess } from "../scheduler.js";

function boolAtom(v: boolean): BeamTerm {
  return v ? ATOM_TRUE : ATOM_FALSE;
}

function charlistToStr(term: BeamTerm): string {
  try {
    return listToArray(term)
      .map((c) => {
        if (!isInteger(c)) throw new BeamError(atom("badarg"));
        return String.fromCodePoint(Number(c));
      })
      .join("");
  } catch {
    throw new BeamError(atom("badarg"));
  }
}

function strToCharlist(s: string): BeamTerm {
  return list(...Array.from(s, (c) => c.codePointAt(0)!));
}

function parseSpawnOpts(
  optsTerm: BeamTerm,
  caller: BeamProcess
): { link: boolean; monitor: boolean } {
  let link = false;
  let monitor = false;
  let opts: BeamTerm[];
  try {
    opts = listToArray(optsTerm);
  } catch {
    throw new BeamError(atom("badarg"));
  }
  for (const opt of opts) {
    if (isAtom(opt)) {
      if (opt.name === "link") link = true;
      else if (opt.name === "monitor") monitor = true;
    } else if (isTuple(opt) && opt.elements.length >= 1 && isAtom(opt.elements[0])) {
      if (opt.elements[0].name === "monitor") monitor = true;
    }
  }
  void caller;
  return { link, monitor };
}

function doSpawnFun(
  vm: BeamVM,
  caller: BeamProcess,
  fun: BeamTerm,
  opts: { link?: boolean; monitor?: boolean }
): BeamTerm {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  const { pid, monitorRef } = vm.scheduler.spawn(
    (child) => vm.callFun(child, fun, []),
    {
      linkTo: opts.link ? caller : undefined,
      monitorBy: opts.monitor ? caller : undefined,
      groupLeader: caller.groupLeaderPid
    }
  );
  return opts.monitor && monitorRef ? tuple(pid, monitorRef) : pid;
}

function doSpawnMfa(
  vm: BeamVM,
  caller: BeamProcess,
  mod: BeamTerm,
  fn: BeamTerm,
  argsList: BeamTerm,
  opts: { link?: boolean; monitor?: boolean }
): BeamTerm {
  if (!isAtom(mod) || !isAtom(fn)) throw new BeamError(atom("badarg"));
  let args: BeamTerm[];
  try {
    args = listToArray(argsList);
  } catch {
    throw new BeamError(atom("badarg"));
  }
  const { pid, monitorRef } = vm.scheduler.spawn(
    (child) => vm.call(child, mod.name, fn.name, args.length, args),
    {
      linkTo: opts.link ? caller : undefined,
      monitorBy: opts.monitor ? caller : undefined,
      groupLeader: caller.groupLeaderPid
    }
  );
  return opts.monitor && monitorRef ? tuple(pid, monitorRef) : pid;
}

// ---- Basic process identity & messaging ----

export const bif_erlang_self_0: BeamFn = (_vm, proc) => proc.pid;
export const bif_erlang_make_ref_0: BeamFn = (vm) => vm.scheduler.makeRef();

function sendToDest(vm: BeamVM, dest: BeamTerm, msg: BeamTerm): BeamTerm {
  if (isPid(dest)) return vm.scheduler.send(dest, msg);
  if (isRef(dest)) return vm.scheduler.send(dest, msg);
  if (isAtom(dest)) {
    const target = vm.scheduler.whereis(dest.name);
    if (!target) throw new BeamError(atom("badarg"), `No process registered as :${dest.name}`);
    return vm.scheduler.send(target, msg);
  }
  if (isTuple(dest) && dest.elements.length === 2 && isAtom(dest.elements[0]) && isAtom(dest.elements[1])) {
    const target = vm.scheduler.whereis(dest.elements[0].name);
    if (target) vm.scheduler.send(target, msg);
    return msg;
  }
  if (isPort(dest)) return msg;
  throw new BeamError(atom("badarg"));
}

export const bif_erlang_send_2: BeamFn = (vm, _proc, [dest, msg]) => sendToDest(vm, dest, msg);
export const bif_erlang_send_3: BeamFn = (vm, _proc, [dest, msg, _opts]) => {
  sendToDest(vm, dest, msg);
  return ATOM_OK;
};
export const bif_erlang_bang_2: BeamFn = bif_erlang_send_2;
export const bif_erlang_send_nosuspend_2: BeamFn = (vm, _proc, [dest, msg]) => {
  sendToDest(vm, dest, msg);
  return ATOM_TRUE;
};
export const bif_erlang_send_nosuspend_3: BeamFn = bif_erlang_send_nosuspend_2;

// ---- Spawn family ----

export const bif_erlang_spawn_1: BeamFn = (vm, proc, [fun]) => doSpawnFun(vm, proc, fun, {});
export const bif_erlang_spawn_2: BeamFn = (vm, proc, [_node, fun]) => doSpawnFun(vm, proc, fun, {});
export const bif_erlang_spawn_3: BeamFn = (vm, proc, [m, f, a]) => doSpawnMfa(vm, proc, m, f, a, {});
export const bif_erlang_spawn_4: BeamFn = (vm, proc, [_node, m, f, a]) => doSpawnMfa(vm, proc, m, f, a, {});

export const bif_erlang_spawn_link_1: BeamFn = (vm, proc, [fun]) =>
  doSpawnFun(vm, proc, fun, { link: true });
export const bif_erlang_spawn_link_2: BeamFn = (vm, proc, [_node, fun]) =>
  doSpawnFun(vm, proc, fun, { link: true });
export const bif_erlang_spawn_link_3: BeamFn = (vm, proc, [m, f, a]) =>
  doSpawnMfa(vm, proc, m, f, a, { link: true });
export const bif_erlang_spawn_link_4: BeamFn = (vm, proc, [_node, m, f, a]) =>
  doSpawnMfa(vm, proc, m, f, a, { link: true });

export const bif_erlang_spawn_monitor_1: BeamFn = (vm, proc, [fun]) =>
  doSpawnFun(vm, proc, fun, { monitor: true });
export const bif_erlang_spawn_monitor_2: BeamFn = (vm, proc, [_node, fun]) =>
  doSpawnFun(vm, proc, fun, { monitor: true });
export const bif_erlang_spawn_monitor_3: BeamFn = (vm, proc, [m, f, a]) =>
  doSpawnMfa(vm, proc, m, f, a, { monitor: true });
export const bif_erlang_spawn_monitor_4: BeamFn = (vm, proc, [_node, m, f, a]) =>
  doSpawnMfa(vm, proc, m, f, a, { monitor: true });

export const bif_erlang_spawn_opt_2: BeamFn = (vm, proc, [fun, opts]) =>
  doSpawnFun(vm, proc, fun, parseSpawnOpts(opts, proc));
export const bif_erlang_spawn_opt_3: BeamFn = (vm, proc, [_node, fun, opts]) =>
  doSpawnFun(vm, proc, fun, parseSpawnOpts(opts, proc));
export const bif_erlang_spawn_opt_4: BeamFn = (vm, proc, [m, f, a, opts]) =>
  doSpawnMfa(vm, proc, m, f, a, parseSpawnOpts(opts, proc));
export const bif_erlang_spawn_opt_5: BeamFn = (vm, proc, [_node, m, f, a, opts]) =>
  doSpawnMfa(vm, proc, m, f, a, parseSpawnOpts(opts, proc));

function spawnRequestHelper(vm: BeamVM, proc: BeamProcess, pid: BeamPid): BeamRef {
  const reqId = vm.scheduler.makeRef();
  proc.enqueue(tuple(atom("spawn_reply"), reqId, atom("ok"), pid));
  return reqId;
}

export const bif_erlang_spawn_request_1: BeamFn = (vm, proc, [fun]) =>
  spawnRequestHelper(vm, proc, doSpawnFun(vm, proc, fun, {}) as BeamPid);
export const bif_erlang_spawn_request_2: BeamFn = (vm, proc, [a1, a2]) => {
  if (isFun(a1)) {
    const pid = doSpawnFun(vm, proc, a1, parseSpawnOpts(a2, proc));
    return spawnRequestHelper(vm, proc, isTuple(pid) ? (pid.elements[0] as BeamPid) : (pid as BeamPid));
  }
  return spawnRequestHelper(vm, proc, doSpawnFun(vm, proc, a2, {}) as BeamPid);
};
export const bif_erlang_spawn_request_3: BeamFn = (vm, proc, [a1, a2, a3]) => {
  if (isAtom(a1) && isAtom(a2)) {
    return spawnRequestHelper(vm, proc, doSpawnMfa(vm, proc, a1, a2, a3, {}) as BeamPid);
  }
  const pid = doSpawnFun(vm, proc, a2, parseSpawnOpts(a3, proc));
  return spawnRequestHelper(vm, proc, isTuple(pid) ? (pid.elements[0] as BeamPid) : (pid as BeamPid));
};
export const bif_erlang_spawn_request_4: BeamFn = (vm, proc, [a1, a2, a3, a4]) => {
  if (isAtom(a1) && isAtom(a2) && isAtom(a3)) {
    return spawnRequestHelper(vm, proc, doSpawnMfa(vm, proc, a2, a3, a4, {}) as BeamPid);
  }
  const pid = doSpawnMfa(vm, proc, a1, a2, a3, parseSpawnOpts(a4, proc));
  return spawnRequestHelper(vm, proc, isTuple(pid) ? (pid.elements[0] as BeamPid) : (pid as BeamPid));
};
export const bif_erlang_spawn_request_5: BeamFn = (vm, proc, [_node, m, f, a, opts]) => {
  const pid = doSpawnMfa(vm, proc, m, f, a, parseSpawnOpts(opts, proc));
  return spawnRequestHelper(vm, proc, isTuple(pid) ? (pid.elements[0] as BeamPid) : (pid as BeamPid));
};
export const bif_erlang_spawn_request_abandon_1: BeamFn = (_vm, _p, [ref]) => {
  if (!isRef(ref)) throw new BeamError(atom("badarg"));
  return ATOM_FALSE;
};

// ---- Links, Monitors, Aliases ----

export const bif_erlang_link_1: BeamFn = (vm, proc, [pid]) => {
  if (isPort(pid)) return ATOM_TRUE;
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  const ok = vm.scheduler.link(proc, pid);
  if (!ok) throw new BeamError(atom("noproc"));
  return ATOM_TRUE;
};

// OTP 29: link/2 with options
export const bif_erlang_link_2: BeamFn = (vm, proc, [pid, _opts]) => {
  return bif_erlang_link_1(vm, proc, [pid]);
};

export const bif_erlang_unlink_1: BeamFn = (vm, proc, [pid]) => {
  if (isPid(pid)) vm.scheduler.unlink(proc, pid);
  return ATOM_TRUE;
};

export const bif_erlang_monitor_2: BeamFn = (vm, proc, [type, item]) => {
  return bif_erlang_monitor_3(vm, proc, [type, item, NIL]);
};

export const bif_erlang_monitor_3: BeamFn = (vm, proc, [type, item, optsTerm]) => {
  if (!isAtom(type)) throw new BeamError(atom("badarg"));
  let tag: BeamTerm | undefined;
  let opts: BeamTerm[];
  try {
    opts = listToArray(optsTerm);
  } catch {
    throw new BeamError(atom("badarg"));
  }
  for (const o of opts) {
    if (isTuple(o) && o.elements.length === 2 && isAtom(o.elements[0]) && o.elements[0].name === "tag") {
      tag = o.elements[1];
    }
  }
  if (type.name === "process") {
    let targetPid: BeamPid | undefined;
    if (isPid(item)) targetPid = item;
    else if (isAtom(item)) targetPid = vm.scheduler.whereis(item.name);
    else if (isTuple(item) && item.elements.length === 2 && isAtom(item.elements[0])) {
      targetPid = vm.scheduler.whereis(item.elements[0].name);
    } else {
      throw new BeamError(atom("badarg"));
    }
    if (!targetPid) {
      const ref = vm.scheduler.makeRef();
      proc.enqueue(tuple(tag ?? atom("DOWN"), ref, atom("process"), item, atom("noproc")));
      return ref;
    }
    return vm.scheduler.monitor(proc, targetPid, tag);
  }
  return vm.scheduler.makeRef();
};

export const bif_erlang_demonitor_1: BeamFn = (vm, proc, [ref]) => {
  if (!isRef(ref)) throw new BeamError(atom("badarg"));
  vm.scheduler.demonitor(ref, false, proc);
  return ATOM_TRUE;
};

export const bif_erlang_demonitor_2: BeamFn = (vm, proc, [ref, optsTerm]) => {
  if (!isRef(ref)) throw new BeamError(atom("badarg"));
  let flush = false;
  let info = false;
  for (const o of listToArray(optsTerm)) {
    if (isAtom(o) && o.name === "flush") flush = true;
    else if (isAtom(o) && o.name === "info") info = true;
    else throw new BeamError(atom("badarg"));
  }
  const existed = vm.scheduler.demonitor(ref, flush, proc);
  return info ? boolAtom(existed) : ATOM_TRUE;
};

export const bif_erlang_alias_0: BeamFn = (vm, proc) => vm.scheduler.createAlias(proc);
export const bif_erlang_alias_1: BeamFn = (vm, proc, [_opts]) => vm.scheduler.createAlias(proc);

export const bif_erlang_unalias_1: BeamFn = (vm, _proc, [ref]) => {
  if (!isRef(ref)) throw new BeamError(atom("badarg"));
  return boolAtom(vm.scheduler.unalias(ref));
};

// ---- Process Registry ----

export const bif_erlang_register_2: BeamFn = (vm, _p, [name, pid]) => {
  if (!isAtom(name) || name.name === "undefined" || !isPid(pid)) {
    throw new BeamError(atom("badarg"));
  }
  if (!vm.scheduler.registerName(name.name, pid)) {
    throw new BeamError(atom("badarg"));
  }
  return ATOM_TRUE;
};

export const bif_erlang_unregister_1: BeamFn = (vm, _p, [name]) => {
  if (!isAtom(name)) throw new BeamError(atom("badarg"));
  if (!vm.scheduler.unregisterName(name.name)) {
    throw new BeamError(atom("badarg"));
  }
  return ATOM_TRUE;
};

export const bif_erlang_whereis_1: BeamFn = (vm, _p, [name]) => {
  if (!isAtom(name)) throw new BeamError(atom("badarg"));
  return vm.scheduler.whereis(name.name) ?? ATOM_UNDEFINED;
};

export const bif_erlang_registered_0: BeamFn = (vm) =>
  list(...vm.scheduler.registeredNames().map(atom));

// ---- Process Inspection & Scheduling ----

export const bif_erlang_is_process_alive_1: BeamFn = (vm, _p, [pid]) => {
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  return boolAtom(vm.scheduler.isAlive(pid));
};

export const bif_erlang_processes_0: BeamFn = (vm) => list(...vm.scheduler.listProcesses());

// OTP 28/29: processes_iterator/0 & processes_next/1
export const bif_erlang_processes_iterator_0: BeamFn = (vm) => {
  return tuple(atom("$processes_iterator"), list(...vm.scheduler.listProcesses()));
};

export const bif_erlang_processes_next_1: BeamFn = (_vm, _p, [iter]) => {
  if (!isTuple(iter) || iter.elements.length !== 2 || !eqExact(iter.elements[0], atom("$processes_iterator"))) {
    throw new BeamError(atom("badarg"));
  }
  const rem = iter.elements[1];
  if (rem === NIL) return atom("none");
  if (typeof rem === "object" && rem !== null && rem.tag === "cons") {
    return tuple(rem.head, tuple(atom("$processes_iterator"), rem.tail));
  }
  return atom("none");
};

function singleProcessInfo(target: BeamProcess, key: string): BeamTerm {
  switch (key) {
    case "registered_name":
      return target.registeredName
        ? tuple(atom("registered_name"), atom(target.registeredName))
        : NIL;
    case "status":
      return tuple(atom("status"), atom(target.suspended ? "suspended" : "running"));
    case "message_queue_len":
      return tuple(atom("message_queue_len"), target.mailbox.length);
    case "messages":
      return tuple(atom("messages"), list(...target.mailbox));
    case "links":
      return tuple(
        atom("links"),
        list(...[...target.links].map((id) => Object.freeze({ tag: "pid" as const, id })))
      );
    case "dictionary":
      return tuple(atom("dictionary"), list(...target.dict.map(([k, v]) => tuple(k, v))));
    case "trap_exit":
      return tuple(atom("trap_exit"), boolAtom(target.trapExit));
    case "priority":
      return tuple(atom("priority"), atom(target.priority));
    case "group_leader":
      return tuple(atom("group_leader"), target.groupLeaderPid);
    case "reductions":
      return tuple(atom("reductions"), target.totalReductions);
    case "memory":
      return tuple(atom("memory"), 2048);
    case "heap_size":
      return tuple(atom("heap_size"), 233);
    case "stack_size":
      return tuple(atom("stack_size"), 8);
    case "current_function":
      return tuple(atom("current_function"), tuple(atom("erlang"), atom("process_info"), 2));
    case "initial_call":
      return tuple(atom("initial_call"), tuple(atom("erlang"), atom("apply"), 2));
    default:
      return tuple(atom(key), ATOM_UNDEFINED);
  }
}

export const bif_erlang_process_info_1: BeamFn = (vm, _p, [pid]) => {
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  const target = vm.scheduler.getProcess(pid);
  if (!target || !target.alive) return ATOM_UNDEFINED;
  const items: BeamTerm[] = [
    singleProcessInfo(target, "status"),
    singleProcessInfo(target, "message_queue_len"),
    singleProcessInfo(target, "links"),
    singleProcessInfo(target, "dictionary"),
    singleProcessInfo(target, "trap_exit"),
    singleProcessInfo(target, "priority"),
    singleProcessInfo(target, "group_leader"),
    singleProcessInfo(target, "reductions"),
    singleProcessInfo(target, "heap_size"),
    singleProcessInfo(target, "stack_size")
  ];
  if (target.registeredName) {
    items.unshift(tuple(atom("registered_name"), atom(target.registeredName)));
  }
  return list(...items);
};

export const bif_erlang_process_info_2: BeamFn = (vm, _p, [pid, itemSpec]) => {
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  const target = vm.scheduler.getProcess(pid);
  if (!target || !target.alive) return ATOM_UNDEFINED;
  if (isAtom(itemSpec)) {
    return singleProcessInfo(target, itemSpec.name);
  }
  const keys = listToArray(itemSpec);
  return list(
    ...keys.map((k) => {
      if (!isAtom(k)) throw new BeamError(atom("badarg"));
      return singleProcessInfo(target, k.name);
    })
  );
};

export const bif_erlang_process_flag_2: BeamFn = (_vm, proc, [flag, val]) => {
  if (!isAtom(flag)) throw new BeamError(atom("badarg"));
  switch (flag.name) {
    case "trap_exit": {
      if (!isAtom(val) || (val.name !== "true" && val.name !== "false")) {
        throw new BeamError(atom("badarg"));
      }
      const prev = proc.trapExit;
      proc.trapExit = val.name === "true";
      return boolAtom(prev);
    }
    case "priority": {
      if (!isAtom(val) || !["low", "normal", "high", "max"].includes(val.name)) {
        throw new BeamError(atom("badarg"));
      }
      const prev = proc.priority;
      proc.priority = val.name as typeof proc.priority;
      return atom(prev);
    }
    default:
      return ATOM_FALSE;
  }
};

export const bif_erlang_process_flag_3: BeamFn = (vm, _proc, [pid, flag, val]) => {
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  const target = vm.scheduler.getProcess(pid);
  if (!target || !target.alive) throw new BeamError(atom("badarg"));
  return bif_erlang_process_flag_2(vm, target, [flag, val]);
};

export const bif_erlang_process_display_2: BeamFn = (_vm, _p, [pid, _type]) => {
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  return ATOM_TRUE;
};

export const bif_erlang_group_leader_0: BeamFn = (_vm, proc) => proc.groupLeaderPid;

export const bif_erlang_group_leader_2: BeamFn = (vm, _proc, [glPid, pid]) => {
  if (!isPid(glPid) || !isPid(pid)) throw new BeamError(atom("badarg"));
  const target = vm.scheduler.getProcess(pid);
  if (!target) throw new BeamError(atom("badarg"));
  target.groupLeaderPid = glPid;
  return ATOM_TRUE;
};

export const bif_erlang_suspend_process_1: BeamFn = (vm, _p, [pid]) => {
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  vm.scheduler.getProcess(pid)?.suspend();
  return ATOM_TRUE;
};

export const bif_erlang_suspend_process_2: BeamFn = bif_erlang_suspend_process_1;

export const bif_erlang_resume_process_1: BeamFn = (vm, _p, [pid]) => {
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  vm.scheduler.getProcess(pid)?.resume();
  return ATOM_TRUE;
};

export const bif_erlang_yield_0: BeamFn = async (vm, proc) => {
  await vm.scheduler.yield(proc);
  return ATOM_TRUE;
};

export const bif_erlang_hibernate_0: BeamFn = async (vm, proc) => {
  await vm.scheduler.yield(proc);
  return ATOM_OK;
};

export const bif_erlang_hibernate_3: BeamFn = async (vm, proc, [m, f, a]) => {
  if (!isAtom(m) || !isAtom(f)) throw new BeamError(atom("badarg"));
  const args = listToArray(a);
  if (proc.mailbox.length === 0) {
    await proc.waitForMessage("infinity");
  }
  return tailCall(m.name, f.name, args.length, args);
};

export const bif_erlang_bump_reductions_1: BeamFn = (_vm, proc, [n]) => {
  if (!isInteger(n)) throw new BeamError(atom("badarg"));
  const amt = Math.max(0, Math.min(Number(n), 4000));
  proc.reductions -= amt;
  proc.totalReductions += amt;
  return ATOM_TRUE;
};

export const bif_erlang_garbage_collect_0: BeamFn = () => ATOM_TRUE;
export const bif_erlang_garbage_collect_1: BeamFn = () => ATOM_TRUE;
export const bif_erlang_garbage_collect_2: BeamFn = () => ATOM_TRUE;
export const bif_erlang_garbage_collect_message_area_0: BeamFn = () => ATOM_FALSE;
export const bif_erlang_gather_gc_info_result_1: BeamFn = () => ATOM_OK;

// ---- Process Dictionary ----

export const bif_erlang_get_0: BeamFn = (_vm, proc) =>
  list(...proc.dict.map(([k, v]) => tuple(k, v)));

export const bif_erlang_get_1: BeamFn = (_vm, proc, [key]) => proc.dictGet(key);

export const bif_erlang_put_2: BeamFn = (_vm, proc, [key, val]) => proc.dictPut(key, val);

export const bif_erlang_erase_0: BeamFn = (_vm, proc) =>
  list(...proc.dictEraseAll().map(([k, v]) => tuple(k, v)));

export const bif_erlang_erase_1: BeamFn = (_vm, proc, [key]) => proc.dictErase(key);

export const bif_erlang_get_keys_0: BeamFn = (_vm, proc) =>
  list(...proc.dict.map(([k]) => k));

export const bif_erlang_get_keys_1: BeamFn = (_vm, proc, [val]) =>
  list(...proc.dict.filter(([, v]) => eqExact(v, val)).map(([k]) => k));

// ---- PID / Ref / Port / Fun conversions & introspection ----

export const bif_erlang_pid_to_list_1: BeamFn = (_vm, _p, [pid]) => {
  if (!isPid(pid)) throw new BeamError(atom("badarg"));
  return strToCharlist(`<0.${pid.id}.0>`);
};

export const bif_erlang_list_to_pid_1: BeamFn = (_vm, _p, [l]) => {
  const s = charlistToStr(l);
  const m = /^<\d+\.(\d+)\.\d+>$/.exec(s);
  if (!m) throw new BeamError(atom("badarg"));
  return Object.freeze({ tag: "pid" as const, id: Number(m[1]) });
};

export const bif_erlang_ref_to_list_1: BeamFn = (_vm, _p, [ref]) => {
  if (!isRef(ref)) throw new BeamError(atom("badarg"));
  return strToCharlist(`#Ref<0.0.0.${ref.id}>`);
};

export const bif_erlang_list_to_ref_1: BeamFn = (_vm, _p, [l]) => {
  const s = charlistToStr(l);
  const m = /^#Ref<\d+\.\d+\.\d+\.(\d+)>$/.exec(s);
  if (!m) throw new BeamError(atom("badarg"));
  return Object.freeze({ tag: "ref" as const, id: Number(m[1]) });
};

export const bif_erlang_port_to_list_1: BeamFn = (_vm, _p, [p]) => {
  if (!isPort(p)) throw new BeamError(atom("badarg"));
  return strToCharlist(`#Port<0.${p.id}>`);
};

export const bif_erlang_list_to_port_1: BeamFn = (_vm, _p, [l]) => {
  const s = charlistToStr(l);
  const m = /^#Port<\d+\.(\d+)>$/.exec(s);
  if (!m) throw new BeamError(atom("badarg"));
  return port(Number(m[1])) as BeamPort;
};

export const bif_erlang_make_fun_3: BeamFn = (_vm, _p, [mod, fn, arity]) => {
  if (!isAtom(mod) || !isAtom(fn) || !isInteger(arity) || Number(arity) < 0) {
    throw new BeamError(atom("badarg"));
  }
  return makeFun(mod.name, fn.name, Number(arity), [], true);
};

export const bif_erlang_fun_to_list_1: BeamFn = (_vm, _p, [fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  return strToCharlist(`#Fun<${fun.module}.${fun.name}.${fun.arity}>`);
};

export const bif_erlang_fun_info_1: BeamFn = (_vm, _p, [fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  return list(
    tuple(atom("module"), atom(fun.module)),
    tuple(atom("name"), atom(fun.name)),
    tuple(atom("arity"), fun.arity),
    tuple(atom("env"), list(...fun.env)),
    tuple(atom("type"), atom(fun.external ? "external" : "local"))
  );
};

export const bif_erlang_fun_info_2: BeamFn = (_vm, _p, [fun, item]) => {
  if (!isFun(fun) || !isAtom(item)) throw new BeamError(atom("badarg"));
  switch (item.name) {
    case "module":
      return tuple(atom("module"), atom(fun.module));
    case "name":
      return tuple(atom("name"), atom(fun.name));
    case "arity":
      return tuple(atom("arity"), fun.arity);
    case "env":
      return tuple(atom("env"), list(...fun.env));
    case "type":
      return tuple(atom("type"), atom(fun.external ? "external" : "local"));
    case "pid":
      return tuple(atom("pid"), ATOM_UNDEFINED);
    case "index":
      return tuple(atom("index"), 0);
    case "uniq":
      return tuple(atom("uniq"), 0);
    case "new_index":
      return tuple(atom("new_index"), 0);
    case "new_uniq":
      return tuple(atom("new_uniq"), ATOM_UNDEFINED);
    default:
      throw new BeamError(atom("badarg"));
  }
};

export const bif_erlang_fun_info_mfa_1: BeamFn = (_vm, _p, [fun]) => {
  if (!isFun(fun)) throw new BeamError(atom("badarg"));
  return tuple(atom(fun.module), atom(fun.name), fun.arity);
};
