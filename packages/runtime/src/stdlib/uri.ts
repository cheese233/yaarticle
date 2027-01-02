import {
  ATOM_ERROR,
  ATOM_NIL,
  ATOM_OK,
  ATOM_TRUE,
  BeamMap,
  BeamTerm,
  NIL,
  atom,
  beamMap,
  binaryFromString,
  binaryToString,
  isAtom,
  isBinary,
  isCons,
  isFun,
  isInteger,
  isMap,
  isNil,
  isTuple,
  list,
  listToArray,
  mapGet,
  mapPut,
  tuple
} from "../terms.js";
import { BeamError, BeamExtension, BeamFn, BeamVM } from "../vm.js";
import { bif_Elixir_String_Chars_to_string_1 } from "../kernel/convert.js";

const DEFAULT_PORTS: Record<string, number> = {
  http: 80,
  https: 443,
  ws: 80,
  wss: 443,
  ftp: 21,
  sftp: 22,
  tftp: 69
};

interface ParsedUri {
  scheme: string | null;
  userinfo: string | null;
  host: string | null;
  port: number | null;
  path: string | null;
  query: string | null;
  fragment: string | null;
  authority: string | null;
}

// RFC 3986 parser backed by standard regex + WHATWG URL normalization where applicable
const RFC3986_RE = /^(?:([a-zA-Z][a-zA-Z0-9+.-]*):)?(?:\/\/([^/?#]*))?([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/;

function parseUriString(str: string): ParsedUri {
  const m = RFC3986_RE.exec(str);
  if (!m) {
    return { scheme: null, userinfo: null, host: null, port: null, path: null, query: null, fragment: null, authority: null };
  }
  const scheme = m[1] !== undefined ? m[1].toLowerCase() : null;
  const authority = m[2] !== undefined ? m[2] : null;
  const path = m[3] !== undefined && m[3] !== "" ? m[3] : null;
  const query = m[4] !== undefined ? m[4] : null;
  const fragment = m[5] !== undefined ? m[5] : null;

  let userinfo: string | null = null;
  let host: string | null = null;
  let port: number | null = null;

  if (authority !== null) {
    let rest = authority;
    const atIdx = rest.lastIndexOf("@");
    if (atIdx >= 0) {
      userinfo = rest.slice(0, atIdx);
      rest = rest.slice(atIdx + 1);
    }
    if (rest.startsWith("[")) {
      const closeBracket = rest.indexOf("]");
      if (closeBracket >= 0) {
        host = rest.slice(1, closeBracket);
        const after = rest.slice(closeBracket + 1);
        if (after.startsWith(":") && after.length > 1) {
          const p = Number(after.slice(1));
          if (Number.isInteger(p) && p >= 0) port = p;
        }
      } else {
        host = rest;
      }
    } else {
      const colonIdx = rest.lastIndexOf(":");
      if (colonIdx >= 0) {
        host = rest.slice(0, colonIdx);
        const portStr = rest.slice(colonIdx + 1);
        if (portStr.length > 0 && /^\d+$/.test(portStr)) {
          port = Number(portStr);
        }
      } else {
        host = rest;
      }
    }
  }
  if (port === null && scheme !== null && scheme in DEFAULT_PORTS) {
    port = DEFAULT_PORTS[scheme];
  }
  return { scheme, userinfo, host, port, path, query, fragment, authority };
}

function toUriStruct(u: ParsedUri): BeamMap {
  const s = (v: string | null): BeamTerm => (v === null ? ATOM_NIL : binaryFromString(v));
  return beamMap([
    [atom("__struct__"), atom("Elixir.URI")],
    [atom("scheme"), s(u.scheme)],
    [atom("userinfo"), s(u.userinfo)],
    [atom("host"), s(u.host)],
    [atom("port"), u.port === null ? ATOM_NIL : u.port],
    [atom("path"), s(u.path)],
    [atom("query"), s(u.query)],
    [atom("fragment"), s(u.fragment)],
    [atom("authority"), s(u.authority)]
  ]);
}

function fromUriStruct(m: BeamMap): ParsedUri {
  const strOrNull = (key: string): string | null => {
    const v = mapGet(m, atom(key));
    return v && isBinary(v) ? binaryToString(v) : null;
  };
  const portVal = mapGet(m, atom("port"));
  return {
    scheme: strOrNull("scheme"),
    userinfo: strOrNull("userinfo"),
    host: strOrNull("host"),
    port: portVal !== undefined && isInteger(portVal) ? Number(portVal) : null,
    path: strOrNull("path"),
    query: strOrNull("query"),
    fragment: strOrNull("fragment"),
    authority: strOrNull("authority")
  };
}

function uriToString(u: ParsedUri): string {
  let out = "";
  if (u.scheme !== null) out += `${u.scheme}:`;
  if (u.host !== null || u.userinfo !== null) {
    out += "//";
    if (u.userinfo !== null) out += `${u.userinfo}@`;
    if (u.host !== null) {
      out += u.host.includes(":") && !u.host.startsWith("[") ? `[${u.host}]` : u.host;
    }
    if (u.port !== null && (u.scheme === null || DEFAULT_PORTS[u.scheme] !== u.port)) {
      out += `:${u.port}`;
    }
  }
  if (u.path !== null) out += u.path;
  if (u.query !== null) out += `?${u.query}`;
  if (u.fragment !== null) out += `#${u.fragment}`;
  return out;
}

function toUriTerm(term: BeamTerm): ParsedUri {
  if (isMap(term)) return fromUriStruct(term);
  if (isBinary(term)) return parseUriString(binaryToString(term));
  throw new BeamError(atom("badarg"));
}

function encodeWwwForm(s: string): string {
  return encodeURIComponent(s)
    .replace(/%20/g, "+")
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function decodeWwwForm(s: string): string {
  return decodeURIComponent(s.replace(/\+/g, "%20"));
}

// ---- Elixir `URI` exports ----

export const bif_Elixir_URI_parse_1: BeamFn = (_vm, _p, [uri]) => {
  if (isMap(uri)) return uri;
  if (!isBinary(uri)) throw new BeamError(atom("badarg"));
  return toUriStruct(parseUriString(binaryToString(uri)));
};

export const bif_Elixir_URI_new_1: BeamFn = (_vm, _p, [uri]) => {
  if (isMap(uri)) return tuple(ATOM_OK, uri);
  if (!isBinary(uri)) throw new BeamError(atom("badarg"));
  const str = binaryToString(uri);
  if (/[\s<>"{}|\\^`]/.test(str)) {
    const bad = str.match(/[\s<>"{}|\\^`]/)![0];
    return tuple(
      ATOM_ERROR,
      beamMap([
        [atom("__struct__"), atom("Elixir.URI.Error")],
        [atom("__exception__"), ATOM_TRUE],
        [atom("action"), atom("parse")],
        [atom("reason"), atom("invalid_uri")],
        [atom("part"), binaryFromString(bad)]
      ])
    );
  }
  return tuple(ATOM_OK, toUriStruct(parseUriString(str)));
};

export const bif_Elixir_URI_new_bang_1: BeamFn = (vm, p, [uri]) => {
  const res = bif_Elixir_URI_new_1(vm, p, [uri]) as { elements: readonly BeamTerm[] };
  if (res.elements[0] === ATOM_OK) return res.elements[1];
  throw new BeamError(res.elements[1]);
};

export const bif_Elixir_URI_to_string_1: BeamFn = (_vm, _p, [uri]) => {
  return binaryFromString(uriToString(toUriTerm(uri)));
};

export const bif_Elixir_URI_merge_2: BeamFn = (_vm, _p, [baseTerm, relTerm]) => {
  const baseStr = uriToString(toUriTerm(baseTerm));
  const relStr = uriToString(toUriTerm(relTerm));
  try {
    const merged = new URL(relStr, baseStr);
    return toUriStruct(parseUriString(merged.href));
  } catch {
    throw new BeamError(atom("badarg"), "cannot merge relative URI without absolute base");
  }
};

export const bif_Elixir_URI_encode_query_1: BeamFn = (vm, p, [enumerable]) =>
  bif_Elixir_URI_encode_query_2(vm, p, [enumerable, atom("www_form")]);

export const bif_Elixir_URI_encode_query_2: BeamFn = (vm, p, [enumerable, encMode]) => {
  const useRfc3986 = isAtom(encMode) && encMode.name === "rfc3986";
  const encodeFn = (s: string) => (useRfc3986 ? encodeURIComponent(s) : encodeWwwForm(s));
  const entries: Array<[BeamTerm, BeamTerm]> = isMap(enumerable)
    ? [...enumerable.entries] as Array<[BeamTerm, BeamTerm]>
    : listToArray(enumerable).map((it) => {
        if (!isTuple(it) || it.elements.length !== 2) throw new BeamError(atom("badarg"));
        return [it.elements[0], it.elements[1]] as [BeamTerm, BeamTerm];
      });
  const parts = entries.map(([k, v]) => {
    const ks = binaryToString(bif_Elixir_String_Chars_to_string_1(vm, p, [k]) as any);
    const vs = binaryToString(bif_Elixir_String_Chars_to_string_1(vm, p, [v]) as any);
    return `${encodeFn(ks)}=${encodeFn(vs)}`;
  });
  return binaryFromString(parts.join("&"));
};

function decodeQueryPairs(queryStr: string, rfc3986: boolean): Array<[string, string]> {
  if (queryStr.length === 0) return [];
  const dec = rfc3986 ? decodeURIComponent : decodeWwwForm;
  return queryStr.split("&").map((pair) => {
    const eqIdx = pair.indexOf("=");
    if (eqIdx < 0) return [dec(pair), ""];
    return [dec(pair.slice(0, eqIdx)), dec(pair.slice(eqIdx + 1))];
  });
}

export const bif_Elixir_URI_decode_query_1: BeamFn = (vm, p, [q]) =>
  bif_Elixir_URI_decode_query_3(vm, p, [q, beamMap([]), atom("www_form")]);

export const bif_Elixir_URI_decode_query_2: BeamFn = (vm, p, [q, map]) =>
  bif_Elixir_URI_decode_query_3(vm, p, [q, map, atom("www_form")]);

export const bif_Elixir_URI_decode_query_3: BeamFn = (_vm, _p, [qTerm, mapTerm, encMode]) => {
  if (!isBinary(qTerm) || !isMap(mapTerm)) throw new BeamError(atom("badarg"));
  const rfc3986 = isAtom(encMode) && encMode.name === "rfc3986";
  let acc: BeamMap = mapTerm;
  for (const [k, v] of decodeQueryPairs(binaryToString(qTerm), rfc3986)) {
    acc = mapPut(acc, binaryFromString(k), binaryFromString(v));
  }
  return acc;
};

export const bif_Elixir_URI_query_decoder_1: BeamFn = (_vm, _p, [qTerm]) => {
  if (!isBinary(qTerm)) throw new BeamError(atom("badarg"));
  return list(
    ...decodeQueryPairs(binaryToString(qTerm), false).map(([k, v]) =>
      tuple(binaryFromString(k), binaryFromString(v))
    )
  );
};

export const bif_Elixir_URI_encode_1: BeamFn = (_vm, _p, [strTerm]) => {
  if (!isBinary(strTerm)) throw new BeamError(atom("badarg"));
  return binaryFromString(encodeURI(binaryToString(strTerm)));
};

export const bif_Elixir_URI_encode_2: BeamFn = (vm, proc, [strTerm, pred]) => {
  if (!isBinary(strTerm) || !isFun(pred)) throw new BeamError(atom("badarg"));
  const bytes = strTerm.bytes;
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    const keep = vm.callFunMaybeAsync(proc, pred, [b]);
    if (keep === ATOM_TRUE) {
      out += String.fromCharCode(b);
    } else {
      out += `%${b.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }
  return binaryFromString(out);
};

export const bif_Elixir_URI_decode_1: BeamFn = (_vm, _p, [strTerm]) => {
  if (!isBinary(strTerm)) throw new BeamError(atom("badarg"));
  try {
    return binaryFromString(decodeURIComponent(binaryToString(strTerm)));
  } catch {
    throw new BeamError(atom("badarg"), "malformed URI");
  }
};

export const bif_Elixir_URI_encode_www_form_1: BeamFn = (_vm, _p, [strTerm]) => {
  if (!isBinary(strTerm)) throw new BeamError(atom("badarg"));
  return binaryFromString(encodeWwwForm(binaryToString(strTerm)));
};

export const bif_Elixir_URI_decode_www_form_1: BeamFn = (_vm, _p, [strTerm]) => {
  if (!isBinary(strTerm)) throw new BeamError(atom("badarg"));
  try {
    return binaryFromString(decodeWwwForm(binaryToString(strTerm)));
  } catch {
    throw new BeamError(atom("badarg"), "malformed www-form URI");
  }
};

export const bif_Elixir_URI_default_port_1: BeamFn = (_vm, _p, [schemeTerm]) => {
  if (!isBinary(schemeTerm)) throw new BeamError(atom("badarg"));
  const p = DEFAULT_PORTS[binaryToString(schemeTerm).toLowerCase()];
  return p !== undefined ? p : ATOM_NIL;
};

export const bif_Elixir_URI_append_query_2: BeamFn = (_vm, _p, [uriTerm, queryTerm]) => {
  if (!isMap(uriTerm) || !isBinary(queryTerm)) throw new BeamError(atom("badarg"));
  const existing = mapGet(uriTerm, atom("query"));
  const extra = binaryToString(queryTerm);
  const next =
    existing && isBinary(existing) && existing.bytes.length > 0
      ? `${binaryToString(existing)}&${extra}`
      : extra;
  return mapPut(uriTerm, atom("query"), binaryFromString(next));
};

export const bif_Elixir_URI_append_path_2: BeamFn = (_vm, _p, [uriTerm, pathTerm]) => {
  if (!isMap(uriTerm) || !isBinary(pathTerm)) throw new BeamError(atom("badarg"));
  const extra = binaryToString(pathTerm);
  if (!extra.startsWith("/")) {
    throw new BeamError(atom("badarg"), 'path must start with "/"');
  }
  const existing = mapGet(uriTerm, atom("path"));
  const base = existing && isBinary(existing) ? binaryToString(existing).replace(/\/+$/, "") : "";
  return mapPut(uriTerm, atom("path"), binaryFromString(base + extra));
};

// ---- Erlang `:uri_string` exports ----

export const bif_uri_string_parse_1: BeamFn = (_vm, _p, [uriTerm]) => {
  if (!isBinary(uriTerm)) throw new BeamError(atom("badarg"));
  const u = parseUriString(binaryToString(uriTerm));
  const entries: [BeamTerm, BeamTerm][] = [];
  if (u.scheme !== null) entries.push([atom("scheme"), binaryFromString(u.scheme)]);
  if (u.userinfo !== null) entries.push([atom("userinfo"), binaryFromString(u.userinfo)]);
  if (u.host !== null) entries.push([atom("host"), binaryFromString(u.host)]);
  if (u.port !== null) entries.push([atom("port"), u.port]);
  entries.push([atom("path"), binaryFromString(u.path ?? "")]);
  if (u.query !== null) entries.push([atom("query"), binaryFromString(u.query)]);
  if (u.fragment !== null) entries.push([atom("fragment"), binaryFromString(u.fragment)]);
  return beamMap(entries);
};

export const bif_uri_string_recompose_1: BeamFn = (_vm, _p, [mapTerm]) => {
  if (!isMap(mapTerm)) throw new BeamError(atom("badarg"));
  return binaryFromString(uriToString(fromUriStruct(mapTerm)));
};

export const bif_uri_string_compose_query_1: BeamFn = (_vm, _p, [pairsTerm]) => {
  const pairs = listToArray(pairsTerm);
  const parts = pairs.map((p) => {
    if (!isTuple(p) || p.elements.length !== 2) throw new BeamError(atom("badarg"));
    const k = isBinary(p.elements[0]) ? binaryToString(p.elements[0]) : "";
    if (p.elements[1] === ATOM_TRUE) return encodeWwwForm(k);
    const v = isBinary(p.elements[1]) ? binaryToString(p.elements[1]) : "";
    return `${encodeWwwForm(k)}=${encodeWwwForm(v)}`;
  });
  return binaryFromString(parts.join("&"));
};

export const bif_uri_string_dissect_query_1: BeamFn = (_vm, _p, [qTerm]) => {
  if (!isBinary(qTerm)) throw new BeamError(atom("badarg"));
  const str = binaryToString(qTerm);
  if (str.length === 0) return NIL;
  const items = str.split("&").map((pair) => {
    const eqIdx = pair.indexOf("=");
    if (eqIdx < 0) return tuple(binaryFromString(decodeWwwForm(pair)), ATOM_TRUE);
    return tuple(
      binaryFromString(decodeWwwForm(pair.slice(0, eqIdx))),
      binaryFromString(decodeWwwForm(pair.slice(eqIdx + 1)))
    );
  });
  return list(...items);
};

export const bif_uri_string_normalize_1: BeamFn = (_vm, _p, [uriTerm]) => {
  if (!isBinary(uriTerm)) throw new BeamError(atom("badarg"));
  const s = binaryToString(uriTerm);
  try {
    return binaryFromString(new URL(s).href);
  } catch {
    return binaryFromString(uriToString(parseUriString(s)));
  }
};

export function createStdlibUriExtension(): BeamExtension {
  return {
    name: "@beam-vm/runtime:stdlib-uri",
    setup(vm: BeamVM) {
      vm.registerBifs("Elixir.URI", {
        "parse/1": bif_Elixir_URI_parse_1,
        "new/1": bif_Elixir_URI_new_1,
        "new!/1": bif_Elixir_URI_new_bang_1,
        "to_string/1": bif_Elixir_URI_to_string_1,
        "merge/2": bif_Elixir_URI_merge_2,
        "encode_query/1": bif_Elixir_URI_encode_query_1,
        "encode_query/2": bif_Elixir_URI_encode_query_2,
        "decode_query/1": bif_Elixir_URI_decode_query_1,
        "decode_query/2": bif_Elixir_URI_decode_query_2,
        "decode_query/3": bif_Elixir_URI_decode_query_3,
        "query_decoder/1": bif_Elixir_URI_query_decoder_1,
        "encode/1": bif_Elixir_URI_encode_1,
        "encode/2": bif_Elixir_URI_encode_2,
        "decode/1": bif_Elixir_URI_decode_1,
        "encode_www_form/1": bif_Elixir_URI_encode_www_form_1,
        "decode_www_form/1": bif_Elixir_URI_decode_www_form_1,
        "default_port/1": bif_Elixir_URI_default_port_1,
        "append_query/2": bif_Elixir_URI_append_query_2,
        "append_path/2": bif_Elixir_URI_append_path_2
      });
      vm.registerBifs("uri_string", {
        "parse/1": bif_uri_string_parse_1,
        "recompose/1": bif_uri_string_recompose_1,
        "compose_query/1": bif_uri_string_compose_query_1,
        "dissect_query/1": bif_uri_string_dissect_query_1,
        "normalize/1": bif_uri_string_normalize_1
      });
    }
  };
}
