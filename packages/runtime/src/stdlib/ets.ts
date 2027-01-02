import {
  ATOM_FALSE,
  ATOM_TRUE,
  ATOM_UNDEFINED,
  BeamRef,
  BeamTerm,
  BeamTuple,
  NIL,
  atom,
  compareTerm,
  eq,
  eqExact,
  isAtom,
  isCons,
  isInteger,
  isNil,
  isRef,
  isTuple,
  list,
  listToArray,
  normalizeInt,
  toBigInt,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";

type EtsTableType = "set" | "ordered_set" | "bag" | "duplicate_bag";

interface EtsTable {
  readonly id: BeamRef;
  readonly name: string;
  readonly named: boolean;
  readonly type: EtsTableType;
  readonly keypos: number; // 1-based
  readonly access: string;
  readonly ownerId: number;
  rows: BeamTuple[];
}

interface EtsRegistry {
  readonly byId: Map<number, EtsTable>;
  readonly byName: Map<string, EtsTable>;
}

const etsRegistries = /*#__PURE__*/ new WeakMap<BeamVM, EtsRegistry>();

function getRegistry(vm: BeamVM): EtsRegistry {
  let reg = etsRegistries.get(vm);
  if (!reg) {
    reg = { byId: new Map(), byName: new Map() };
    etsRegistries.set(vm, reg);
  }
  return reg;
}

function resolveTable(vm: BeamVM, tabTerm: BeamTerm): EtsTable {
  const reg = getRegistry(vm);
  let tab: EtsTable | undefined;
  if (isRef(tabTerm)) {
    tab = reg.byId.get(tabTerm.id);
  } else if (isAtom(tabTerm)) {
    tab = reg.byName.get(tabTerm.name);
  }
  if (!tab) throw new BeamError(atom("badarg"), "ETS table does not exist");
  return tab;
}

function keyOf(tab: EtsTable, obj: BeamTuple): BeamTerm {
  const idx = tab.keypos - 1;
  if (idx < 0 || idx >= obj.elements.length) {
    throw new BeamError(atom("badarg"), "ETS object tuple shorter than keypos");
  }
  return obj.elements[idx];
}

function keyEq(tab: EtsTable, a: BeamTerm, b: BeamTerm): boolean {
  return tab.type === "ordered_set" ? eq(a, b) : eqExact(a, b);
}

function insertOne(tab: EtsTable, obj: BeamTuple): void {
  const key = keyOf(tab, obj);
  if (tab.type === "set") {
    for (let i = 0; i < tab.rows.length; i++) {
      if (eqExact(keyOf(tab, tab.rows[i]), key)) {
        tab.rows[i] = obj;
        return;
      }
    }
    tab.rows.push(obj);
  } else if (tab.type === "ordered_set") {
    let lo = 0;
    let hi = tab.rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const cmp = compareTerm(keyOf(tab, tab.rows[mid]), key);
      if (cmp < 0) lo = mid + 1;
      else if (cmp > 0) hi = mid;
      else {
        tab.rows[mid] = obj;
        return;
      }
    }
    tab.rows.splice(lo, 0, obj);
  } else if (tab.type === "bag") {
    for (let i = 0; i < tab.rows.length; i++) {
      if (eqExact(tab.rows[i], obj)) return;
    }
    tab.rows.push(obj);
  } else {
    tab.rows.push(obj);
  }
}

function extractInsertObjects(objOrList: BeamTerm): BeamTuple[] {
  if (isTuple(objOrList)) return [objOrList];
  if (isNil(objOrList)) return [];
  if (isCons(objOrList)) {
    return listToArray(objOrList).map((item) => {
      if (!isTuple(item)) throw new BeamError(atom("badarg"));
      return item;
    });
  }
  throw new BeamError(atom("badarg"));
}

export const bif_ets_new_2: BeamFn = (vm, proc, [nameTerm, optsTerm]) => {
  if (!isAtom(nameTerm)) throw new BeamError(atom("badarg"));
  const reg = getRegistry(vm);
  let type: EtsTableType = "set";
  let named = false;
  let keypos = 1;
  let access = "protected";

  if (!isNil(optsTerm)) {
    for (const opt of listToArray(optsTerm)) {
      if (isAtom(opt)) {
        if (opt.name === "set" || opt.name === "ordered_set" || opt.name === "bag" || opt.name === "duplicate_bag") {
          type = opt.name;
        } else if (opt.name === "named_table") {
          named = true;
        } else if (opt.name === "public" || opt.name === "protected" || opt.name === "private") {
          access = opt.name;
        }
      } else if (isTuple(opt) && opt.elements.length === 2 && isAtom(opt.elements[0])) {
        if (opt.elements[0].name === "keypos" && isInteger(opt.elements[1])) {
          keypos = Number(opt.elements[1]);
          if (keypos < 1) throw new BeamError(atom("badarg"));
        }
      }
    }
  }

  if (named && reg.byName.has(nameTerm.name)) {
    throw new BeamError(atom("badarg"), `ETS named table :${nameTerm.name} already exists`);
  }
  const id = vm.scheduler.makeRef();
  const tab: EtsTable = {
    id,
    name: nameTerm.name,
    named,
    type,
    keypos,
    access,
    ownerId: proc.pid.id,
    rows: []
  };
  reg.byId.set(id.id, tab);
  if (named) reg.byName.set(nameTerm.name, tab);
  return named ? nameTerm : id;
};

export const bif_ets_insert_2: BeamFn = (vm, _p, [tabTerm, objOrList]) => {
  const tab = resolveTable(vm, tabTerm);
  const objs = extractInsertObjects(objOrList);
  for (const obj of objs) insertOne(tab, obj);
  return ATOM_TRUE;
};

export const bif_ets_insert_new_2: BeamFn = (vm, _p, [tabTerm, objOrList]) => {
  const tab = resolveTable(vm, tabTerm);
  const objs = extractInsertObjects(objOrList);
  for (const obj of objs) {
    const key = keyOf(tab, obj);
    if (tab.rows.some((r) => keyEq(tab, keyOf(tab, r), key))) {
      return ATOM_FALSE;
    }
  }
  for (const obj of objs) insertOne(tab, obj);
  return ATOM_TRUE;
};

export const bif_ets_lookup_2: BeamFn = (vm, _p, [tabTerm, key]) => {
  const tab = resolveTable(vm, tabTerm);
  if (tab.type === "ordered_set") {
    let lo = 0;
    let hi = tab.rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const cmp = compareTerm(keyOf(tab, tab.rows[mid]), key);
      if (cmp < 0) lo = mid + 1;
      else if (cmp > 0) hi = mid;
      else return list(tab.rows[mid]);
    }
    return NIL;
  }
  const out: BeamTerm[] = [];
  for (const row of tab.rows) {
    if (keyEq(tab, keyOf(tab, row), key)) {
      out.push(row);
      if (tab.type === "set") break;
    }
  }
  return list(...out);
};

export const bif_ets_lookup_element_3: BeamFn = (vm, _p, [tabTerm, key, posTerm]) => {
  const tab = resolveTable(vm, tabTerm);
  if (!isInteger(posTerm)) throw new BeamError(atom("badarg"));
  const idx = Number(posTerm) - 1;
  if (idx < 0) throw new BeamError(atom("badarg"));
  const matches = tab.rows.filter((r) => keyEq(tab, keyOf(tab, r), key));
  if (matches.length === 0) throw new BeamError(atom("badarg"));
  if (tab.type === "set" || tab.type === "ordered_set") {
    if (idx >= matches[0].elements.length) throw new BeamError(atom("badarg"));
    return matches[0].elements[idx];
  }
  return list(
    ...matches.map((r) => {
      if (idx >= r.elements.length) throw new BeamError(atom("badarg"));
      return r.elements[idx];
    })
  );
};

export const bif_ets_lookup_element_4: BeamFn = (vm, proc, [tabTerm, key, posTerm, defaultVal]) => {
  try {
    return bif_ets_lookup_element_3(vm, proc, [tabTerm, key, posTerm]);
  } catch {
    return defaultVal;
  }
};

export const bif_ets_member_2: BeamFn = (vm, _p, [tabTerm, key]) => {
  const tab = resolveTable(vm, tabTerm);
  return tab.rows.some((r) => keyEq(tab, keyOf(tab, r), key)) ? ATOM_TRUE : ATOM_FALSE;
};

export const bif_ets_delete_1: BeamFn = (vm, _p, [tabTerm]) => {
  const tab = resolveTable(vm, tabTerm);
  const reg = getRegistry(vm);
  reg.byId.delete(tab.id.id);
  if (tab.named) reg.byName.delete(tab.name);
  tab.rows = [];
  return ATOM_TRUE;
};

export const bif_ets_delete_2: BeamFn = (vm, _p, [tabTerm, key]) => {
  const tab = resolveTable(vm, tabTerm);
  tab.rows = tab.rows.filter((r) => !keyEq(tab, keyOf(tab, r), key));
  return ATOM_TRUE;
};

export const bif_ets_delete_object_2: BeamFn = (vm, _p, [tabTerm, obj]) => {
  const tab = resolveTable(vm, tabTerm);
  tab.rows = tab.rows.filter((r) => !eqExact(r, obj));
  return ATOM_TRUE;
};

export const bif_ets_delete_all_objects_1: BeamFn = (vm, _p, [tabTerm]) => {
  const tab = resolveTable(vm, tabTerm);
  tab.rows = [];
  return ATOM_TRUE;
};

export const bif_ets_tab2list_1: BeamFn = (vm, _p, [tabTerm]) => {
  const tab = resolveTable(vm, tabTerm);
  return list(...tab.rows);
};

const END_OF_TABLE = /*#__PURE__*/ atom("$end_of_table");

export const bif_ets_first_1: BeamFn = (vm, _p, [tabTerm]) => {
  const tab = resolveTable(vm, tabTerm);
  if (tab.rows.length === 0) return END_OF_TABLE;
  return keyOf(tab, tab.rows[0]);
};

export const bif_ets_last_1: BeamFn = (vm, _p, [tabTerm]) => {
  const tab = resolveTable(vm, tabTerm);
  if (tab.rows.length === 0) return END_OF_TABLE;
  return keyOf(tab, tab.rows[tab.rows.length - 1]);
};

export const bif_ets_next_2: BeamFn = (vm, _p, [tabTerm, key]) => {
  const tab = resolveTable(vm, tabTerm);
  if (tab.type === "ordered_set") {
    for (let i = 0; i < tab.rows.length; i++) {
      const k = keyOf(tab, tab.rows[i]);
      if (compareTerm(k, key) > 0) return k;
    }
    return END_OF_TABLE;
  }
  for (let i = 0; i < tab.rows.length; i++) {
    if (keyEq(tab, keyOf(tab, tab.rows[i]), key)) {
      for (let j = i + 1; j < tab.rows.length; j++) {
        const nk = keyOf(tab, tab.rows[j]);
        if (!keyEq(tab, nk, key)) return nk;
      }
      return END_OF_TABLE;
    }
  }
  throw new BeamError(atom("badarg"));
};

export const bif_ets_prev_2: BeamFn = (vm, _p, [tabTerm, key]) => {
  const tab = resolveTable(vm, tabTerm);
  if (tab.type === "ordered_set") {
    for (let i = tab.rows.length - 1; i >= 0; i--) {
      const k = keyOf(tab, tab.rows[i]);
      if (compareTerm(k, key) < 0) return k;
    }
    return END_OF_TABLE;
  }
  for (let i = tab.rows.length - 1; i >= 0; i--) {
    if (keyEq(tab, keyOf(tab, tab.rows[i]), key)) {
      for (let j = i - 1; j >= 0; j--) {
        const pk = keyOf(tab, tab.rows[j]);
        if (!keyEq(tab, pk, key)) return pk;
      }
      return END_OF_TABLE;
    }
  }
  throw new BeamError(atom("badarg"));
};

function applyCounterOp(tab: EtsTable, elems: BeamTerm[], op: BeamTerm): BeamTerm {
  let pos: number;
  let incr: bigint;
  let threshold: bigint | null = null;
  let setVal: bigint | null = null;
  if (isInteger(op)) {
    pos = tab.keypos + 1;
    incr = toBigInt(op);
  } else if (isTuple(op) && (op.elements.length === 2 || op.elements.length === 4)) {
    if (!isInteger(op.elements[0]) || !isInteger(op.elements[1])) throw new BeamError(atom("badarg"));
    pos = Number(op.elements[0]);
    incr = toBigInt(op.elements[1]);
    if (op.elements.length === 4) {
      if (!isInteger(op.elements[2]) || !isInteger(op.elements[3])) throw new BeamError(atom("badarg"));
      threshold = toBigInt(op.elements[2]);
      setVal = toBigInt(op.elements[3]);
    }
  } else {
    throw new BeamError(atom("badarg"));
  }
  const idx = pos - 1;
  if (idx < 0 || idx >= elems.length || !isInteger(elems[idx])) throw new BeamError(atom("badarg"));
  let next = toBigInt(elems[idx]) + incr;
  if (threshold !== null && setVal !== null) {
    if ((incr >= 0n && next > threshold) || (incr < 0n && next < threshold)) {
      next = setVal;
    }
  }
  const norm = normalizeInt(next);
  elems[idx] = norm;
  return norm;
}

export const bif_ets_update_counter_3: BeamFn = (vm, _p, [tabTerm, key, updateOp]) => {
  const tab = resolveTable(vm, tabTerm);
  const rowIdx = tab.rows.findIndex((r) => keyEq(tab, keyOf(tab, r), key));
  if (rowIdx < 0) throw new BeamError(atom("badarg"));
  const elems = [...tab.rows[rowIdx].elements];
  if (isCons(updateOp) || isNil(updateOp)) {
    const ops = listToArray(updateOp);
    const res = ops.map((op) => applyCounterOp(tab, elems, op));
    tab.rows[rowIdx] = tuple(...elems);
    return list(...res);
  }
  const res = applyCounterOp(tab, elems, updateOp);
  tab.rows[rowIdx] = tuple(...elems);
  return res;
};

export const bif_ets_update_counter_4: BeamFn = (vm, proc, [tabTerm, key, updateOp, defaultObj]) => {
  const tab = resolveTable(vm, tabTerm);
  const rowIdx = tab.rows.findIndex((r) => keyEq(tab, keyOf(tab, r), key));
  if (rowIdx < 0) {
    if (!isTuple(defaultObj)) throw new BeamError(atom("badarg"));
    const copy = [...defaultObj.elements];
    copy[tab.keypos - 1] = key;
    insertOne(tab, tuple(...copy));
  }
  return bif_ets_update_counter_3(vm, proc, [tabTerm, key, updateOp]);
};

export const bif_ets_update_element_3: BeamFn = (vm, _p, [tabTerm, key, spec]) => {
  const tab = resolveTable(vm, tabTerm);
  const rowIdx = tab.rows.findIndex((r) => keyEq(tab, keyOf(tab, r), key));
  if (rowIdx < 0) return ATOM_FALSE;
  const specs = isTuple(spec) ? [spec] : listToArray(spec);
  const elems = [...tab.rows[rowIdx].elements];
  for (const s of specs) {
    if (!isTuple(s) || s.elements.length !== 2 || !isInteger(s.elements[0])) {
      throw new BeamError(atom("badarg"));
    }
    const idx = Number(s.elements[0]) - 1;
    if (idx < 0 || idx >= elems.length || idx === tab.keypos - 1) {
      throw new BeamError(atom("badarg"));
    }
    elems[idx] = s.elements[1];
  }
  tab.rows[rowIdx] = tuple(...elems);
  return ATOM_TRUE;
};

export const bif_ets_take_2: BeamFn = (vm, _p, [tabTerm, key]) => {
  const tab = resolveTable(vm, tabTerm);
  const taken: BeamTuple[] = [];
  const kept: BeamTuple[] = [];
  for (const row of tab.rows) {
    if (keyEq(tab, keyOf(tab, row), key)) taken.push(row);
    else kept.push(row);
  }
  tab.rows = kept;
  return list(...taken);
};

export const bif_ets_info_1: BeamFn = (vm, _p, [tabTerm]) => {
  const reg = getRegistry(vm);
  const tab = isRef(tabTerm)
    ? reg.byId.get(tabTerm.id)
    : isAtom(tabTerm)
      ? reg.byName.get(tabTerm.name)
      : undefined;
  if (!tab) return ATOM_UNDEFINED;
  return list(
    tuple(atom("id"), tab.id),
    tuple(atom("name"), atom(tab.name)),
    tuple(atom("named_table"), tab.named ? ATOM_TRUE : ATOM_FALSE),
    tuple(atom("type"), atom(tab.type)),
    tuple(atom("keypos"), tab.keypos),
    tuple(atom("size"), tab.rows.length),
    tuple(atom("protection"), atom(tab.access)),
    tuple(atom("owner"), Object.freeze({ tag: "pid" as const, id: tab.ownerId })),
    tuple(atom("memory"), tab.rows.length * 16 + 300)
  );
};

export const bif_ets_info_2: BeamFn = (vm, _p, [tabTerm, itemTerm]) => {
  if (!isAtom(itemTerm)) throw new BeamError(atom("badarg"));
  const reg = getRegistry(vm);
  const tab = isRef(tabTerm)
    ? reg.byId.get(tabTerm.id)
    : isAtom(tabTerm)
      ? reg.byName.get(tabTerm.name)
      : undefined;
  if (!tab) return ATOM_UNDEFINED;
  switch (itemTerm.name) {
    case "id": return tab.id;
    case "name": return atom(tab.name);
    case "named_table": return tab.named ? ATOM_TRUE : ATOM_FALSE;
    case "type": return atom(tab.type);
    case "keypos": return tab.keypos;
    case "size": return tab.rows.length;
    case "protection": return atom(tab.access);
    case "owner": return Object.freeze({ tag: "pid" as const, id: tab.ownerId });
    case "memory": return tab.rows.length * 16 + 300;
    default: return ATOM_UNDEFINED;
  }
};

export const bif_ets_whereis_1: BeamFn = (vm, _p, [nameTerm]) => {
  if (!isAtom(nameTerm)) throw new BeamError(atom("badarg"));
  const tab = getRegistry(vm).byName.get(nameTerm.name);
  return tab ? tab.id : ATOM_UNDEFINED;
};

export const bif_ets_all_0: BeamFn = (vm) => {
  const reg = getRegistry(vm);
  const out: BeamTerm[] = [];
  for (const tab of reg.byId.values()) {
    out.push(tab.named ? atom(tab.name) : tab.id);
  }
  return list(...out);
};

export function createStdlibEtsExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-ets",
    setup(vm: BeamVM) {
      vm.registerBifs("ets", {
        "new/2": bif_ets_new_2,
        "insert/2": bif_ets_insert_2,
        "insert_new/2": bif_ets_insert_new_2,
        "lookup/2": bif_ets_lookup_2,
        "lookup_element/3": bif_ets_lookup_element_3,
        "lookup_element/4": bif_ets_lookup_element_4,
        "member/2": bif_ets_member_2,
        "delete/1": bif_ets_delete_1,
        "delete/2": bif_ets_delete_2,
        "delete_object/2": bif_ets_delete_object_2,
        "delete_all_objects/1": bif_ets_delete_all_objects_1,
        "tab2list/1": bif_ets_tab2list_1,
        "first/1": bif_ets_first_1,
        "next/2": bif_ets_next_2,
        "last/1": bif_ets_last_1,
        "prev/2": bif_ets_prev_2,
        "update_counter/3": bif_ets_update_counter_3,
        "update_counter/4": bif_ets_update_counter_4,
        "update_element/3": bif_ets_update_element_3,
        "take/2": bif_ets_take_2,
        "info/1": bif_ets_info_1,
        "info/2": bif_ets_info_2,
        "whereis/1": bif_ets_whereis_1,
        "all/0": bif_ets_all_0
      });
    }
  };
}
