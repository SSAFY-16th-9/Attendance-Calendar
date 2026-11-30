"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Download, Info, Plus, Upload, Users, X } from "lucide-react";
import { parseRoster, readRosterFile, rosterTemplate, type RosterRow } from "@/lib/roster-file";

type Row = RosterRow & { key: number; problem?: string; result?: "added" | string };
const LIMIT = 60;
let nextKey = 0;
const blank = (count: number): Row[] => Array.from({ length: count }, () => ({ key: nextKey++, name: "", username: "" }));
const filled = (row: Row) => !!(row.name.trim() || row.username.trim());

// Bulk add: type into a name/username table, paste rows copied from Excel, or upload the Excel template.
// "확인하기" checks every row on the server without saving; "N명 추가하기" then adds the rows that passed, one request each.
export default function BulkAddDialog({ open, className, onClose, onAdded }: { open: boolean; className: string; onClose: () => void; onAdded: (count: number, failed: number) => void }) {
  const ref = useRef<HTMLDialogElement>(null); const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<Row[]>(() => blank(5)); const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  useEffect(() => { if (open) { setRows(blank(5)); setChecked(false); setError(""); setNotice(""); ref.current?.showModal(); } else ref.current?.close(); }, [open]);

  const entered = rows.filter(filled);
  const ready = rows.filter(row => filled(row) && checked && !row.problem && !row.result);
  const finished = rows.some(row => row.result);
  // Any edit makes the earlier check stale.
  const change = (next: Row[]) => { setRows(next.length ? next : blank(1)); setChecked(false); setNotice(""); };
  const update = (key: number, field: "name" | "username", value: string) => change(rows.map(row => row.key === key ? { ...row, [field]: value, problem: undefined, result: undefined } : row));
  // Put rows into the table starting at `at`, replacing the blank or overwritten rows and keeping the rest.
  function place(incoming: RosterRow[], at: number) {
    if (!incoming.length) { setError("읽을 수 있는 이름·아이디가 없어요. 첫 줄은 ‘이름 / 아이디’, 둘째 줄부터 한 명씩 적어 주세요."); return; }
    const before = rows.slice(0, at); const after = rows.slice(at + incoming.length).filter(filled);
    const next = [...before, ...incoming.map(row => ({ ...row, key: nextKey++ })), ...after];
    if (next.filter(filled).length > LIMIT) { setError(`한 번에 ${LIMIT}명까지 등록할 수 있어요. 나눠서 올려 주세요.`); return; }
    setError(""); change([...next, ...blank(1)]);
    setNotice(`${incoming.length}명을 표에 넣었어요. 확인한 뒤 ‘확인하기’를 눌러 주세요.`);
  }
  function paste(event: React.ClipboardEvent<HTMLInputElement>, index: number) {
    const text = event.clipboardData.getData("text");
    if (!/[\t\n]/.test(text.trim())) return; // A single value pastes into the cell as usual.
    event.preventDefault(); place(parseRoster(text), index);
  }
  async function upload(file: File | undefined) {
    if (!file) return;
    try { setError(""); place(await readRosterFile(file), rows.filter(filled).length); } catch (e) { setError(e instanceof Error ? e.message : "파일을 읽지 못했어요."); } finally { if (fileRef.current) fileRef.current.value = ""; }
  }
  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([new Uint8Array(rosterTemplate())], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a"); link.href = url; link.download = `명단 양식${className ? ` (${className})` : ""}.xlsx`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function check() {
    const list = rows.filter(filled);
    if (!list.length) { setError("이름과 아이디를 입력해 주세요."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const r = await fetch("/api/admin/members", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ check: list.map(({ name, username }) => ({ name, username })) }) });
      const data = await r.json() as { rows?: { problem: string }[]; error?: string };
      if (!r.ok || !data.rows) throw new Error(data.error || "확인하지 못했어요.");
      const problems = data.rows; let i = 0;
      setRows(rows.filter(filled).map(row => ({ ...row, name: row.name.trim(), username: row.username.trim(), problem: problems[i++].problem, result: undefined })));
      setChecked(true);
    } catch (e) { setError(e instanceof Error ? e.message : "다시 시도해 주세요."); } finally { setBusy(false); }
  }
  async function add() {
    setBusy(true); setError("");
    const next = [...rows]; let added = 0, failed = 0;
    for (const [index, row] of rows.entries()) {
      if (!filled(row) || row.problem || row.result) continue;
      try {
        const r = await fetch("/api/admin/members", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: row.name, username: row.username }) });
        const data = await r.json() as { error?: string };
        next[index] = { ...row, result: r.ok ? "added" : data.error || "추가하지 못했어요." };
      } catch { next[index] = { ...row, result: "연결이 끊겨 추가하지 못했어요." }; }
      if (next[index].result === "added") added++; else failed++;
      setRows([...next]);
    }
    setBusy(false);
    if (added) onAdded(added, failed);
  }

  const status = (row: Row) => row.result === "added" ? <span className="fine-status paid">추가됨</span>
    : row.result ? <span className="bulk-problem">{row.result}</span>
    : !checked || !filled(row) ? null
    : row.problem ? <span className="bulk-problem">{row.problem}</span> : <span className="fine-status paid bulk-ok">추가 가능</span>;
  return <dialog ref={ref} className="modal bulk-modal" aria-labelledby="bulk-title" onCancel={e => { if (busy) e.preventDefault(); else onClose(); }}>
    <div className="modal-header"><div><span className="modal-symbol"><Users size={22} /></span><h2 id="bulk-title">{className ? `${className} ` : ""}단체 등록</h2></div><button className="icon-button" type="button" disabled={busy} onClick={onClose} aria-label="단체 등록 창 닫기"><X size={20} /></button></div>
    <p className="modal-description">표에 이름과 아이디를 한 줄에 한 명씩 입력하세요. 엑셀에서 두 칸을 복사해 표에 붙여넣거나, 양식을 받아 채운 파일을 올려도 돼요. 처음 비밀번호는 각자의 아이디와 같아요.</p>
    <div className="form-body">
      <div className="bulk-tools">
        <button type="button" className="secondary-button" disabled={busy} onClick={downloadTemplate}><Download size={14} />엑셀 양식 받기</button>
        <button type="button" className="secondary-button" disabled={busy || finished} onClick={() => fileRef.current?.click()}><Upload size={14} />엑셀·CSV 파일 올리기</button>
        <input ref={fileRef} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden onChange={e => upload(e.target.files?.[0])} />
        <span>{entered.length}명 입력 · 최대 {LIMIT}명</span>
      </div>
      <div className="bulk-table-wrap"><table className="bulk-table"><thead><tr><th>#</th><th>이름</th><th>아이디</th><th>확인</th><th aria-label="줄 삭제" /></tr></thead><tbody>
        {rows.map((row, index) => <tr key={row.key} className={(checked && row.problem) || (row.result && row.result !== "added") ? "bulk-bad" : row.result === "added" ? "bulk-added" : ""}>
          <td className="bulk-index">{index + 1}</td>
          <td><input aria-label={`${index + 1}번 이름`} value={row.name} maxLength={20} placeholder={index === 0 ? "홍길동" : ""} disabled={busy || !!row.result} onChange={e => update(row.key, "name", e.target.value)} onPaste={e => paste(e, index)} /></td>
          <td><input aria-label={`${index + 1}번 아이디`} value={row.username} maxLength={40} placeholder={index === 0 ? "gildong01" : ""} autoComplete="off" spellCheck={false} disabled={busy || !!row.result} onChange={e => update(row.key, "username", e.target.value)} onPaste={e => paste(e, index)} /></td>
          <td className="bulk-status">{status(row)}</td>
          <td><button type="button" className="bulk-remove" aria-label={`${index + 1}번 줄 삭제`} disabled={busy || !!row.result} onClick={() => change(rows.filter(item => item.key !== row.key))}><X size={14} /></button></td>
        </tr>)}
      </tbody></table></div>
      {!finished && rows.length < LIMIT && <button type="button" className="bulk-add-row" disabled={busy} onClick={() => change([...rows, ...blank(1)])}><Plus size={14} />줄 추가</button>}
      {checked && !finished && <p className="field-help">추가 가능 {ready.length}명 · 확인 필요 {entered.length - ready.length}명. 빨간 줄을 고치면 다시 확인해야 해요.</p>}
      {finished && <p className="field-help">{rows.filter(row => row.result === "added").length}명 추가 완료{rows.some(row => row.result && row.result !== "added") ? " · 빨간 줄은 추가되지 않았어요" : ""}.</p>}
      {notice && <p className="member-notice bulk-notice" role="status"><Check size={15} />{notice}</p>}
      {error && <p className="form-error" role="alert"><Info size={15} />{error}</p>}
    </div>
    <div className="modal-footer"><span>관리자 전용</span><div>
      {finished ? <button className="primary-button" type="button" onClick={onClose}><Check size={15} />닫기</button>
        : checked && ready.length ? <button className="primary-button" type="button" disabled={busy} onClick={add}>{busy ? "추가 중…" : `${ready.length}명 추가하기`}</button>
        : <button className="primary-button" type="button" disabled={busy || !entered.length} onClick={check}>{busy ? "확인 중…" : "확인하기"}</button>}
    </div></div>
  </dialog>;
}
