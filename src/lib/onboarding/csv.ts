// Comma-separated text -> header + rows, like Python's csv.DictReader over utf-8-sig text
// (the hackathon importer, apps/api imports.parse_csv). Quoted fields may hold commas, quotes ("")
// and line breaks. Keys and values are trimmed. Blank lines are dropped.

export type ParsedCsv = { columns: string[]; rows: Record<string, string>[] };

function records(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        field += c;
      }
      i += 1;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      row.push(field);
      out.push(row);
      row = [];
      field = "";
      if (c === "\r" && text[i + 1] === "\n") i += 1;
    } else field += c;
    i += 1;
  }
  if (field !== "" || row.length) {
    row.push(field);
    out.push(row);
  }
  return out;
}

export function parseCsv(input: string): ParsedCsv {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const all = records(text).filter((r) => r.some((v) => v.trim() !== ""));
  if (!all.length) return { columns: [], rows: [] };
  const header = all[0].map((c) => c.trim());
  const columns = header.filter((c) => c !== "");
  const rows = all.slice(1).map((r) => {
    const o: Record<string, string> = {};
    header.forEach((col, j) => {
      if (col !== "") o[col] = (r[j] ?? "").trim();
    });
    return o;
  });
  return { columns, rows };
}
