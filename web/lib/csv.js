// อ่าน/เขียน CSV ให้เข้ากันได้กับ pandas และ csv module ของ Python

function quote(v) {
  if (v === null || v === undefined || (typeof v === "number" && Number.isNaN(v))) return "";
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(header, rows) {
  const lines = [header.map(quote).join(",")];
  for (const r of rows) lines.push(r.map(quote).join(","));
  return lines.join("\r\n") + "\r\n";
}

function splitLine(line) {
  const out = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
      } else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

// คืนค่า { header: [...], rows: [[...]] } โดยแปลงคอลัมน์ตัวเลขเป็น number
export function parseCSV(text) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.length > 0);
  if (!lines.length) return { header: [], rows: [] };
  const header = splitLine(lines[0]);
  const rows = lines.slice(1).map((l) =>
    splitLine(l).map((v) => {
      if (v === "") return NaN;
      const n = Number(v);
      return Number.isNaN(n) ? v : n;
    })
  );
  return { header, rows };
}

// ตารางแบบคอลัมน์ { cols: {name: array}, header, length }
export function toTable(parsed) {
  const cols = {};
  parsed.header.forEach((h, j) => (cols[h] = parsed.rows.map((r) => r[j])));
  return { header: parsed.header, cols, length: parsed.rows.length };
}

export function tableToCSV(table) {
  const rows = [];
  for (let i = 0; i < table.length; i++) rows.push(table.header.map((h) => table.cols[h][i]));
  return toCSV(table.header, rows);
}

export function cloneTable(t) {
  const cols = {};
  for (const h of t.header) cols[h] = t.cols[h].slice();
  return { header: t.header.slice(), cols, length: t.length };
}
