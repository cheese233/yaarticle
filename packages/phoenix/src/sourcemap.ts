// Lightweight zero-dependency VLQ SourceMap v3 generator compatible with `astring`.

const VLQ_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function encodeVlq(value: number): string {
  let v = value < 0 ? (-value << 1) + 1 : value << 1;
  let out = "";
  do {
    let digit = v & 0x1f;
    v >>>= 5;
    if (v > 0) digit |= 0x20;
    out += VLQ_CHARS[digit];
  } while (v > 0);
  return out;
}

export class SimpleSourceMap {
  private readonly sources: string[] = [];
  private readonly sourceIndex = new Map<string, number>();
  private readonly lines: Map<number, Array<{ genCol: number; srcIdx: number; origLine: number; origCol: number }>> =
    new Map();
  private maxLine = 0;

  addMapping(mapping: {
    generated: { line: number; column: number };
    original?: { line: number; column: number };
    source?: string;
  }): void {
    if (!mapping.original || !mapping.source) return;
    let srcIdx = this.sourceIndex.get(mapping.source);
    if (srcIdx === undefined) {
      srcIdx = this.sources.length;
      this.sources.push(mapping.source);
      this.sourceIndex.set(mapping.source, srcIdx);
    }
    const genLine = mapping.generated.line;
    if (genLine > this.maxLine) this.maxLine = genLine;
    let arr = this.lines.get(genLine);
    if (!arr) {
      arr = [];
      this.lines.set(genLine, arr);
    }
    arr.push({
      genCol: mapping.generated.column,
      srcIdx,
      origLine: mapping.original.line - 1,
      origCol: mapping.original.column
    });
  }

  hasMappings(): boolean {
    return this.sources.length > 0;
  }

  toJSON(): Record<string, unknown> {
    let prevSrc = 0;
    let prevOrigLine = 0;
    let prevOrigCol = 0;
    const lineStrings: string[] = [];

    for (let line = 1; line <= this.maxLine; line++) {
      const segs = this.lines.get(line);
      if (!segs || segs.length === 0) {
        lineStrings.push("");
        continue;
      }
      let prevGenCol = 0;
      const encodedSegs = segs.map((s) => {
        const chunk =
          encodeVlq(s.genCol - prevGenCol) +
          encodeVlq(s.srcIdx - prevSrc) +
          encodeVlq(s.origLine - prevOrigLine) +
          encodeVlq(s.origCol - prevOrigCol);
        prevGenCol = s.genCol;
        prevSrc = s.srcIdx;
        prevOrigLine = s.origLine;
        prevOrigCol = s.origCol;
        return chunk;
      });
      lineStrings.push(encodedSegs.join(","));
    }

    return {
      version: 3,
      sources: this.sources,
      names: [],
      mappings: lineStrings.join(";")
    };
  }

  toInlineComment(): string {
    if (!this.hasMappings()) return "";
    const json = JSON.stringify(this.toJSON());
    const NodeBuffer = (globalThis as any).Buffer;
    const b64 = NodeBuffer
      ? NodeBuffer.from(json, "utf8").toString("base64")
      : btoa(unescape(encodeURIComponent(json)));
    return `\n//# sourceMappingURL=data:application/json;base64,${b64}`;
  }
}
