import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

// Rosters typed, pasted from a sheet, or uploaded as .xlsx/.csv all become { name, username } rows.
export type RosterRow = { name: string; username: string };
const USERNAME = /^[A-Za-z0-9._-]+$/;

// One row from its cells, in either order: the cell that looks like a username is the username.
// A header row ("이름", "아이디") gives null.
function rowFromCells(cells: string[]): RosterRow | null {
  const values = cells.map(cell => cell.trim()).filter(Boolean);
  if (!values.length || values.some(value => value.includes("이름")) && values.some(value => value.includes("아이디"))) return null;
  const username = values.find(value => USERNAME.test(value)) ?? "";
  return { name: values.filter(value => value !== username).join(" "), username };
}
const rows = (table: string[][]) => table.map(rowFromCells).filter((row): row is RosterRow => !!row);

// Pasted text: one person per line, cells split by tabs (copied from Excel/Sheets), commas or spaces.
export const parseRoster = (text: string) => rows(text.split(/\r?\n/).map(line => line.split(/[\t,;]+|\s+/)));

// A simple CSV reader (quoted cells allowed) for files saved as .csv.
export function parseCsv(text: string) {
  const table: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === "," || ch === "\t") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); table.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  row.push(cell); table.push(row);
  return rows(table);
}

const xmlText = (value: string) => value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&amp;/g, "&");
const escapeXml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(match => xmlText(match[1])).join("");
const columnIndex = (ref: string) => [...ref.replace(/\d+/g, "")].reduce((sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0) - 1;

// The first sheet of an .xlsx workbook, read straight from its XML parts.
export function parseXlsx(bytes: Uint8Array) {
  const files = unzipSync(bytes);
  const read = (path: string) => files[path] ? strFromU8(files[path]) : "";
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map(match => texts(match[1]));
  const firstSheetId = read("xl/workbook.xml").match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
  const target = firstSheetId && read("xl/_rels/workbook.xml.rels").match(new RegExp(`<Relationship\\b[^>]*Id="${firstSheetId}"[^>]*Target="([^"]+)"`))?.[1];
  const sheetPath = target ? `xl/${target.replace(/^\/?xl\//, "").replace(/^\//, "")}` : Object.keys(files).filter(path => /^xl\/worksheets\/[^/]+\.xml$/.test(path)).sort()[0];
  const sheet = read(sheetPath || "");
  if (!sheet) throw new Error("엑셀 파일에서 시트를 찾지 못했어요.");
  const table = [...sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(rowMatch => {
    const cells: string[] = [];
    for (const cell of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attributes = cell[1]; const body = cell[2] ?? "";
      const ref = attributes.match(/\br="([A-Z]+\d+)"/)?.[1]; const type = attributes.match(/\bt="([^"]+)"/)?.[1];
      const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const value = type === "s" ? shared[Number(raw)] ?? "" : type === "inlineStr" ? texts(body) : xmlText(raw ?? "");
      cells[ref ? columnIndex(ref) : cells.length] = value;
    }
    return Array.from(cells, cell => cell ?? "");
  });
  return rows(table);
}

// A blank roster template: bold 이름 · 아이디 header, wide columns, text-formatted cells so usernames keep leading zeros.
export function rosterTemplate() {
  const header = ["이름", "아이디"].map((label, index) => `<c r="${"AB"[index]}1" t="inlineStr" s="1"><is><t>${escapeXml(label)}</t></is></c>`).join("");
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="명단" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="49" applyNumberFormat="1"/></cellXfs></styleSheet>`),
    "xl/worksheets/sheet1.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="16" customWidth="1" style="2"/><col min="2" max="2" width="24" customWidth="1" style="2"/></cols><sheetData><row r="1">${header}</row></sheetData></worksheet>`),
  };
  return zipSync(files);
}

// Rows from an uploaded file: .xlsx (Excel) or .csv.
export async function readRosterFile(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.csv$/i.test(file.name)) return parseCsv(new TextDecoder().decode(bytes).replace(/^﻿/, ""));
  if (/\.xlsx$/i.test(file.name)) return parseXlsx(bytes);
  throw new Error("엑셀(.xlsx) 또는 CSV 파일을 올려 주세요. 예전 .xls 파일은 엑셀에서 .xlsx로 다시 저장해 주세요.");
}
