import {
  ATOM_FALSE,
  ATOM_OK,
  ATOM_TRUE,
  ATOM_UNDEFINED,
  BeamTerm,
  NIL,
  atom,
  binary,
  binaryFromString,
  isAtom,
  isBinary,
  isInteger,
  isPid,
  isPort,
  isRef,
  list,
  tuple
} from "../terms.js";
import { BeamError, BeamFn } from "../vm.js";

const NONODE = /*#__PURE__*/ atom("nonode@nohost");
let nodeCookie = /*#__PURE__*/ atom("nocookie");

function boolAtom(v: boolean): BeamTerm {
  return v ? ATOM_TRUE : ATOM_FALSE;
}

// ---- Module / Code Management ----

export const bif_erlang_function_exported_3: BeamFn = (vm, _p, [mod, fn, arity]) => {
  if (!isAtom(mod) || !isAtom(fn) || !isInteger(arity)) {
    throw new BeamError(atom("badarg"));
  }
  return boolAtom(vm.hasExportedFunction(mod.name, fn.name, Number(arity)));
};

export const bif_erlang_module_loaded_1: BeamFn = (vm, _p, [mod]) => {
  if (!isAtom(mod)) throw new BeamError(atom("badarg"));
  return boolAtom(vm.hasModule(mod.name));
};

export const bif_erlang_loaded_0: BeamFn = (vm) => list(...vm.loadedModules().map(atom));
export const bif_erlang_pre_loaded_0: BeamFn = () => list(atom("erlang"));

export const bif_erlang_delete_module_1: BeamFn = (vm, _p, [mod]) => {
  if (!isAtom(mod)) throw new BeamError(atom("badarg"));
  return vm.deleteModule(mod.name) ? ATOM_TRUE : ATOM_UNDEFINED;
};

export const bif_erlang_purge_module_1: BeamFn = (_vm, _p, [mod]) => {
  if (!isAtom(mod)) throw new BeamError(atom("badarg"));
  return ATOM_TRUE;
};

export const bif_erlang_check_old_code_1: BeamFn = (_vm, _p, [mod]) => {
  if (!isAtom(mod)) throw new BeamError(atom("badarg"));
  return ATOM_FALSE;
};

export const bif_erlang_check_process_code_2: BeamFn = (_vm, _p, [pid, mod]) => {
  if (!isPid(pid) || !isAtom(mod)) throw new BeamError(atom("badarg"));
  return ATOM_FALSE;
};

export const bif_erlang_check_process_code_3: BeamFn = (_vm, _p, [pid, mod, _opts]) => {
  if (!isPid(pid) || !isAtom(mod)) throw new BeamError(atom("badarg"));
  return ATOM_FALSE;
};

export const bif_erlang_load_module_2: BeamFn = (_vm, _p, [mod, _bin]) => {
  if (!isAtom(mod)) throw new BeamError(atom("badarg"));
  return tuple(atom("module"), mod);
};

export const bif_erlang_prepare_loading_2: BeamFn = (_vm, _p, [mod, _bin]) => {
  if (!isAtom(mod)) throw new BeamError(atom("badarg"));
  return tuple(atom("prepared"), mod);
};

export const bif_erlang_finish_loading_1: BeamFn = () => ATOM_OK;
export const bif_erlang_has_prepared_code_on_load_1: BeamFn = () => ATOM_FALSE;
export const bif_erlang_call_on_load_function_1: BeamFn = () => ATOM_OK;
export const bif_erlang_finish_after_on_load_2: BeamFn = () => ATOM_TRUE;

export const bif_erlang_load_nif_2: BeamFn = () =>
  tuple(atom("error"), tuple(atom("load_failed"), binaryFromString("NIFs not supported in JS runtime")));

export const bif_erlang_get_module_info_1: BeamFn = (vm, _p, [mod]) => {
  if (!isAtom(mod)) throw new BeamError(atom("badarg"));
  const exports = vm
    .getModuleFunctions(mod.name)
    .map(([f, a]) => tuple(atom(f), a));
  return list(
    tuple(atom("module"), mod),
    tuple(atom("exports"), list(...exports)),
    tuple(atom("attributes"), NIL),
    tuple(atom("compile"), NIL)
  );
};

export const bif_erlang_get_module_info_2: BeamFn = (vm, _p, [mod, key]) => {
  if (!isAtom(mod) || !isAtom(key)) throw new BeamError(atom("badarg"));
  switch (key.name) {
    case "module":
      return mod;
    case "exports":
      return list(...vm.getModuleFunctions(mod.name).map(([f, a]) => tuple(atom(f), a)));
    case "attributes":
    case "compile":
      return NIL;
    case "md5":
      return binary(new Uint8Array(16));
    default:
      throw new BeamError(atom("badarg"));
  }
};

export const bif_erlang_module_info_0: BeamFn = (vm, proc) =>
  bif_erlang_get_module_info_1(vm, proc, [atom("erlang")]);

export const bif_erlang_module_info_1: BeamFn = (vm, proc, [key]) =>
  bif_erlang_get_module_info_2(vm, proc, [atom("erlang"), key]);

// ---- Single-Node Distribution Primitives ----

export const bif_erlang_node_0: BeamFn = () => NONODE;

export const bif_erlang_node_1: BeamFn = (_vm, _p, [arg]) => {
  if (!isPid(arg) && !isPort(arg) && !isRef(arg)) {
    throw new BeamError(atom("badarg"));
  }
  return NONODE;
};

export const bif_erlang_nodes_0: BeamFn = () => NIL;
export const bif_erlang_nodes_1: BeamFn = (_vm, _p, [arg]) => {
  if (isAtom(arg) && (arg.name === "this" || arg.name === "known")) return list(NONODE);
  return NIL;
};
export const bif_erlang_nodes_2: BeamFn = bif_erlang_nodes_1;
export const bif_erlang_is_alive_0: BeamFn = () => ATOM_FALSE;
export const bif_erlang_disconnect_node_1: BeamFn = () => atom("ignored");
export const bif_erlang_monitor_node_2: BeamFn = () => ATOM_TRUE;
export const bif_erlang_monitor_node_3: BeamFn = () => ATOM_TRUE;
export const bif_erlang_dmonitor_node_3: BeamFn = () => ATOM_TRUE;

export const bif_erlang_get_cookie_0: BeamFn = () => nodeCookie;
export const bif_erlang_get_cookie_1: BeamFn = () => nodeCookie;

export const bif_erlang_set_cookie_1: BeamFn = (_vm, _p, [c]) => {
  if (!isAtom(c)) throw new BeamError(atom("badarg"));
  nodeCookie = c;
  return ATOM_TRUE;
};

export const bif_erlang_set_cookie_2: BeamFn = (_vm, _p, [_node, c]) => {
  if (!isAtom(c)) throw new BeamError(atom("badarg"));
  nodeCookie = c;
  return ATOM_TRUE;
};

export const bif_erlang_setnode_2: BeamFn = () => ATOM_TRUE;
export const bif_erlang_setnode_3: BeamFn = () => ATOM_TRUE;

export const bif_erlang_dist_ctrl_get_data_1: BeamFn = () => atom("none");
export const bif_erlang_dist_ctrl_get_data_notification_1: BeamFn = () => ATOM_OK;
export const bif_erlang_dist_ctrl_get_opt_2: BeamFn = () => ATOM_FALSE;
export const bif_erlang_dist_ctrl_input_handler_2: BeamFn = () => ATOM_OK;
export const bif_erlang_dist_ctrl_put_data_2: BeamFn = () => ATOM_OK;
export const bif_erlang_dist_ctrl_set_opt_3: BeamFn = () => ATOM_FALSE;
export const bif_erlang_dist_get_stat_1: BeamFn = () => tuple(ATOM_OK, 0, 0, 0);

// ---- Ports (Lightweight Virtual Ports) ----

export const bif_erlang_open_port_2: BeamFn = (vm, proc) => vm.scheduler.createPort(proc.pid);
export const bif_erlang_ports_0: BeamFn = (vm) => list(...vm.scheduler.listPorts());

export const bif_erlang_port_close_1: BeamFn = (vm, _p, [p]) => {
  if (!isPort(p)) throw new BeamError(atom("badarg"));
  if (!vm.scheduler.closePort(p.id)) throw new BeamError(atom("badarg"));
  return ATOM_TRUE;
};

export const bif_erlang_port_command_2: BeamFn = (_vm, _p, [p, _data]) => {
  if (!isPort(p)) throw new BeamError(atom("badarg"));
  return ATOM_TRUE;
};

export const bif_erlang_port_command_3: BeamFn = bif_erlang_port_command_2;

export const bif_erlang_port_connect_2: BeamFn = (vm, _p, [p, pid]) => {
  if (!isPort(p) || !isPid(pid)) throw new BeamError(atom("badarg"));
  const entry = vm.scheduler.getPort(p.id);
  if (!entry) throw new BeamError(atom("badarg"));
  entry.owner = pid;
  return ATOM_TRUE;
};

export const bif_erlang_port_control_3: BeamFn = (_vm, _p, [p, _op, _data]) => {
  if (!isPort(p)) throw new BeamError(atom("badarg"));
  return binary(new Uint8Array(0));
};

export const bif_erlang_port_call_2: BeamFn = (_vm, _p, [p, _data]) => {
  if (!isPort(p)) throw new BeamError(atom("badarg"));
  return ATOM_OK;
};

export const bif_erlang_port_call_3: BeamFn = (_vm, _p, [p, _op, _data]) => {
  if (!isPort(p)) throw new BeamError(atom("badarg"));
  return ATOM_OK;
};

export const bif_erlang_port_get_data_1: BeamFn = (vm, _p, [p]) => {
  if (!isPort(p)) throw new BeamError(atom("badarg"));
  const entry = vm.scheduler.getPort(p.id);
  if (!entry) throw new BeamError(atom("badarg"));
  return entry.data;
};

export const bif_erlang_port_set_data_2: BeamFn = (vm, _p, [p, data]) => {
  if (!isPort(p)) throw new BeamError(atom("badarg"));
  const entry = vm.scheduler.getPort(p.id);
  if (!entry) throw new BeamError(atom("badarg"));
  entry.data = data;
  return ATOM_TRUE;
};

export const bif_erlang_port_info_1: BeamFn = (vm, _p, [p]) => {
  if (!isPort(p)) throw new BeamError(atom("badarg"));
  const entry = vm.scheduler.getPort(p.id);
  if (!entry) return ATOM_UNDEFINED;
  return list(
    tuple(atom("id"), p.id),
    tuple(atom("connected"), entry.owner),
    tuple(atom("links"), NIL),
    tuple(atom("input"), 0),
    tuple(atom("output"), 0)
  );
};

export const bif_erlang_port_info_2: BeamFn = (vm, _p, [p, item]) => {
  if (!isPort(p) || !isAtom(item)) throw new BeamError(atom("badarg"));
  const entry = vm.scheduler.getPort(p.id);
  if (!entry) return ATOM_UNDEFINED;
  switch (item.name) {
    case "id":
      return tuple(atom("id"), p.id);
    case "connected":
      return tuple(atom("connected"), entry.owner);
    default:
      return tuple(item, ATOM_UNDEFINED);
  }
};

// ---- System Info, Memory, Statistics, Tracing, Packet Decode ----

export const bif_erlang_system_info_1: BeamFn = (vm, _p, [item]) => {
  if (!isAtom(item)) throw new BeamError(atom("badarg"));
  switch (item.name) {
    case "otp_release":
      return list(...Array.from("29", (c) => c.charCodeAt(0)));
    case "version":
      return list(...Array.from("17.1.3", (c) => c.charCodeAt(0)));
    case "system_architecture":
      return list(...Array.from("beam-js-esnext", (c) => c.charCodeAt(0)));
    case "schedulers":
    case "schedulers_online":
    case "logical_processors":
    case "logical_processors_online":
    case "logical_processors_available":
      return 1;
    case "wordsize":
      return 8;
    case "endian":
      return atom("little");
    case "process_count":
      return vm.scheduler.listProcesses().length;
    case "process_limit":
      return 1048576;
    case "port_count":
      return vm.scheduler.listPorts().length;
    case "port_limit":
      return 65536;
    case "atom_limit":
      return 1048576;
    case "smp_support":
    case "threads":
      return ATOM_FALSE;
    case "time_correction":
      return ATOM_TRUE;
    case "time_warp_mode":
      return atom("no_time_warp");
    case "os_type":
      return tuple(atom("unix"), atom("js"));
    default:
      return ATOM_UNDEFINED;
  }
};

export const bif_erlang_system_flag_2: BeamFn = (_vm, _p, [flag, _val]) => {
  if (!isAtom(flag)) throw new BeamError(atom("badarg"));
  return ATOM_FALSE;
};

export const bif_erlang_system_monitor_0: BeamFn = () => ATOM_UNDEFINED;
export const bif_erlang_system_monitor_1: BeamFn = () => ATOM_UNDEFINED;
export const bif_erlang_system_monitor_2: BeamFn = () => ATOM_UNDEFINED;
export const bif_erlang_system_profile_0: BeamFn = () => ATOM_UNDEFINED;
export const bif_erlang_system_profile_2: BeamFn = () => ATOM_UNDEFINED;

export const bif_erlang_statistics_1: BeamFn = (vm, _p, [item]) => {
  if (!isAtom(item)) throw new BeamError(atom("badarg"));
  const elapsed = Date.now() - vm.scheduler.startedAtMs;
  switch (item.name) {
    case "wall_clock":
    case "runtime":
      return tuple(elapsed, elapsed);
    case "reductions":
      return tuple(vm.scheduler.totalReductions, vm.scheduler.totalReductions);
    case "run_queue":
    case "total_run_queue_lengths":
      return 0;
    case "garbage_collection":
      return tuple(0, 0, 0);
    case "io":
      return tuple(tuple(atom("input"), 0), tuple(atom("output"), 0));
    default:
      return 0;
  }
};

export const bif_erlang_memory_0: BeamFn = () =>
  list(
    tuple(atom("total"), 0),
    tuple(atom("processes"), 0),
    tuple(atom("system"), 0),
    tuple(atom("atom"), 0),
    tuple(atom("binary"), 0),
    tuple(atom("code"), 0),
    tuple(atom("ets"), 0)
  );

export const bif_erlang_memory_1: BeamFn = (_vm, _p, [type]) => {
  if (isAtom(type)) return 0;
  return NIL;
};

export const bif_erlang_alloc_info_1: BeamFn = () => ATOM_UNDEFINED;
export const bif_erlang_alloc_sizes_1: BeamFn = () => NIL;
export const bif_erlang_format_cpu_topology_1: BeamFn = () => ATOM_UNDEFINED;
export const bif_erlang_set_cpu_topology_1: BeamFn = () => ATOM_UNDEFINED;

// Tracing & DTrace stubs (single-node lightweight)
export const bif_erlang_trace_3: BeamFn = () => 0;
export const bif_erlang_trace_delivered_1: BeamFn = (vm, proc, [_tracee]) => {
  const ref = vm.scheduler.makeRef();
  proc.enqueue(tuple(atom("trace_delivered"), proc.pid, ref));
  return ref;
};
export const bif_erlang_trace_info_2: BeamFn = (_vm, _p, [_t, item]) =>
  tuple(item, ATOM_UNDEFINED);
export const bif_erlang_trace_pattern_2: BeamFn = () => 0;
export const bif_erlang_trace_pattern_3: BeamFn = () => 0;
export const bif_erlang_seq_trace_2: BeamFn = () => ATOM_FALSE;
export const bif_erlang_seq_trace_info_1: BeamFn = () => NIL;
export const bif_erlang_seq_trace_print_1: BeamFn = () => ATOM_FALSE;
export const bif_erlang_seq_trace_print_2: BeamFn = () => ATOM_FALSE;

let dtTag: BeamTerm = ATOM_UNDEFINED;
export const bif_erlang_dt_put_tag_1: BeamFn = (_vm, _p, [tag]) => {
  const prev = dtTag;
  dtTag = tag;
  return prev;
};
export const bif_erlang_dt_get_tag_0: BeamFn = () => dtTag;
export const bif_erlang_dt_get_tag_data_0: BeamFn = () => dtTag;
export const bif_erlang_dt_restore_tag_1: BeamFn = (_vm, _p, [tag]) => {
  dtTag = tag;
  return ATOM_TRUE;
};
export const bif_erlang_dt_spread_tag_1: BeamFn = () => tuple(ATOM_FALSE, dtTag);
export const bif_erlang_dt_append_vm_tag_data_1: BeamFn = (_vm, _p, [d]) => d;
export const bif_erlang_dt_prepend_vm_tag_data_1: BeamFn = (_vm, _p, [d]) => d;

export const bif_erlang_decode_packet_3: BeamFn = (_vm, _p, [type, bin, _opts]) => {
  if (!isBinary(bin)) throw new BeamError(atom("badarg"));
  if (isAtom(type) && type.name === "raw") {
    return tuple(ATOM_OK, bin, binary(new Uint8Array(0)));
  }
  if (isAtom(type) && type.name === "line") {
    const idx = bin.bytes.indexOf(10); // '\n'
    if (idx < 0) return tuple(atom("more"), ATOM_UNDEFINED);
    return tuple(
      ATOM_OK,
      binary(bin.bytes.subarray(0, idx + 1)),
      binary(bin.bytes.subarray(idx + 1))
    );
  }
  if (isInteger(type) && (type === 1 || type === 2 || type === 4)) {
    const hdr = Number(type);
    if (bin.bytes.length < hdr) return tuple(atom("more"), ATOM_UNDEFINED);
    const dv = new DataView(bin.bytes.buffer, bin.bytes.byteOffset, bin.bytes.byteLength);
    const len = hdr === 1 ? dv.getUint8(0) : hdr === 2 ? dv.getUint16(0, false) : dv.getUint32(0, false);
    if (bin.bytes.length < hdr + len) return tuple(atom("more"), hdr + len);
    return tuple(
      ATOM_OK,
      binary(bin.bytes.subarray(hdr, hdr + len)),
      binary(bin.bytes.subarray(hdr + len))
    );
  }
  return tuple(atom("error"), atom("badarg"));
};

export const bif_erlang_match_spec_test_3: BeamFn = () =>
  tuple(ATOM_OK, ATOM_FALSE, NIL, NIL);
