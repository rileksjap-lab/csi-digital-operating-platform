"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { apiFetcher, apiPut } from "@/lib/api/fetcher";
import { useAuthStore } from "@/lib/stores/auth.store";
import { STATUS_LABEL, type AppraisalStatus } from "@/lib/kpi/workflow";
import { appraisalTotals, outcomeFor, type ScoredEntry } from "@/lib/kpi/scoring";
import type { CalibrationRow } from "@/lib/repositories/kpi-appraisal.repo";

interface Data {
  cycles: { id: string; name: string; status: "Draft" | "Open" | "Closed" }[];
  cycleId: string | null;
  rows: CalibrationRow[];
}

const TONE: Record<AppraisalStatus, string> = {
  SelfAssessment: "bg-gray-100 text-gray-600",
  SuperiorReview: "bg-blue-50 text-blue-700",
  HODReview: "bg-purple-50 text-purple-700",
  Finalised: "bg-green-50 text-green-700",
  SentToHR: "bg-green-100 text-green-800",
};

const keyOf = (lineId: string | null, itemId: string | null) => (lineId ? `L:${lineId}` : `I:${itemId}`);
const input = "w-full rounded border border-gray-300 px-2 py-1.5 text-sm";

/** The mark that counts in the Final column: the final mark, else the superior's, else the staff member's own. */
function effective(s: CalibrationRow["scores"][number] | undefined): number | null {
  if (!s) return null;
  return s.finalRating ?? s.reviewerRating ?? s.selfRating;
}

/** Points and outcome for one person, with any marks being changed on screen (`changes`) laid over the saved ones. */
function totalsOf(row: CalibrationRow, changes: Record<string, number>) {
  const byKey = new Map(row.scores.map((s) => [keyOf(s.lineId, s.itemId), s]));
  const markAt = (k: string): number | null => (k in changes ? changes[k] : effective(byKey.get(k)));
  const itemEntry = (i: CalibrationRow["items"][number]): ScoredEntry => ({
    weight: i.weight, scaleMax: i.scaleMax, score: i.inputMode === "Certificates" ? row.certScore : markAt(`I:${i.id}`),
  });
  const t = appraisalTotals({
    kra: row.lines.map((l) => ({ weight: l.weight, scaleMax: 5, score: markAt(`L:${l.id}`) })),
    value: row.items.filter((i) => i.section === "Value").map(itemEntry),
    bonus: row.items.filter((i) => i.section === "Bonus").map(itemEntry),
  });
  return { ...t, outcome: outcomeFor(t.total, row.outcomeBands) };
}

function Marks({ max, value, original, self, superior, disabled, onPick }: {
  max: number; value: number | null; original: number | null; self: number | null; superior: number | null; disabled: boolean; onPick: (n: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex flex-wrap gap-1" role="group">
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => {
          const on = value === n;
          const changed = on && original !== n;
          return (
            <button
              key={n} type="button" disabled={disabled} onClick={() => onPick(n)} aria-pressed={on}
              className={`h-7 min-w-[28px] rounded border px-1.5 text-xs font-medium disabled:cursor-default ${
                on ? (changed ? "border-amber-500 bg-amber-500 text-white" : "border-primary-600 bg-primary-600 text-white") : "border-gray-300 bg-white text-gray-700 enabled:hover:bg-gray-50"
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>
      <span className="text-xs text-gray-400">Self {self ?? "–"} · Superior {superior ?? "–"}</span>
    </div>
  );
}

export default function CalibrationPage() {
  const [cycleId, setCycleId] = useState<string | null>(null);
  const { data, error, mutate } = useSWR<Data>(`/api/kpi/calibration${cycleId ? `?cycleId=${cycleId}` : ""}`, apiFetcher);
  const me = useAuthStore((s) => s.user);
  const [openId, setOpenId] = useState<string | null>(null);
  const [changes, setChanges] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "adjustable" | "sent">("all");

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.rows ?? []).filter((r) => {
      if (q && !`${r.staffName} ${r.roleName} ${r.subTeam ?? ""}`.toLowerCase().includes(q)) return false;
      if (filter === "adjustable") return r.canEdit;
      if (filter === "sent") return r.status === "SentToHR";
      return true;
    });
  }, [data, search, filter]);

  if (error) return <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error.message}</div>;
  if (!data) return <div className="py-12 text-center text-sm text-gray-400">Loading…</div>;

  const isSvp = me?.kpiRole === "SVP";
  const changedCount = Object.keys(changes).length;

  function toggle(id: string) {
    setMessage(null);
    if (openId === id) { setOpenId(null); setChanges({}); setReason(""); return; }
    setOpenId(id); setChanges({}); setReason("");
  }

  function pick(row: CalibrationRow, key: string, n: number) {
    const byKey = new Map(row.scores.map((s) => [keyOf(s.lineId, s.itemId), s]));
    const original = effective(byKey.get(key));
    setMessage(null);
    setChanges((c) => {
      const next = { ...c };
      if (n === original) delete next[key]; else next[key] = n;
      return next;
    });
  }

  async function save(row: CalibrationRow) {
    if (changedCount === 0) return;
    if (reason.trim().length < 5) { setMessage({ kind: "error", text: "Please give a reason for the change. It is kept on record and shown to the HOD and HR, not to the staff member." }); return; }
    const byKey = new Map(row.scores.map((s) => [keyOf(s.lineId, s.itemId), s]));
    const scores = Object.entries(changes).map(([k, rating]) => ({
      ...(k[0] === "L" ? { lineId: k.slice(2) } : { itemId: k.slice(2) }),
      rating, comment: byKey.get(k)?.finalComment ?? null,
    }));
    setBusy(true); setMessage(null);
    try {
      await apiPut(`/api/kpi/appraisals/${row.id}/scores`, { scores, stage: "final", reason: reason.trim() });
      setMessage({ kind: "ok", text: `Saved ${scores.length} change${scores.length === 1 ? "" : "s"} for ${row.staffName}. The score has been recalculated.` });
      setChanges({}); setReason("");
      await mutate();
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "Could not save" });
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-800">Calibration</h1>
          <p className="text-sm text-gray-500">Every staff member&apos;s marks on one screen.{" "}
            {isSvp
              ? "Open a person to raise or lower their Final marks. Self and superior marks stay as the original record."
              : "View only. The SVP adjusts the Final marks here."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data.cycles.length > 1 && (
            <select value={data.cycleId ?? ""} onChange={(e) => { setCycleId(e.target.value); setOpenId(null); setChanges({}); }} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
              {data.cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <Link href="/kpi/appraisals" className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">All appraisals</Link>
        </div>
      </div>

      {isSvp && (
        <div className="rounded border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
          As the SVP you have the final say, until a person&apos;s appraisal is sent to HR. Every change needs a reason, and each changed mark is recorded with the old and new mark.
          The staff member does not see the change or the reason; the HOD and HR do. Marks can be changed here once the HOD review has started.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or role" className="w-64 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm" />
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
          <option value="all">Everyone</option>
          <option value="adjustable">Can be adjusted now</option>
          <option value="sent">Sent to HR</option>
        </select>
        <span className="text-xs text-gray-400">{rows.length} of {data.rows.length}</span>
      </div>

      {message && (
        <div className={`rounded border px-4 py-3 text-sm ${message.kind === "ok" ? "border-green-200 bg-green-50 text-green-800" : "border-red-200 bg-red-50 text-red-700"}`}>{message.text}</div>
      )}

      {data.rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-300 px-4 py-10 text-center text-sm text-gray-400">No appraisals in this cycle yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-xs text-gray-500">
                <th className="px-4 py-2">Name</th><th className="px-2 py-2">Role</th><th className="px-2 py-2">Status</th>
                <th className="px-2 py-2 text-right">KRA /60</th><th className="px-2 py-2 text-right">HR /40</th><th className="px-2 py-2 text-right">Bonus /20</th>
                <th className="px-2 py-2 text-right">Total /120</th><th className="px-2 py-2">Outcome</th><th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const open = openId === r.id;
                const t = totalsOf(r, open ? changes : {});
                const editing = open && r.canEdit;
                const byKey = new Map(r.scores.map((s) => [keyOf(s.lineId, s.itemId), s]));
                const row = (k: string) => byKey.get(k);
                const markNow = (k: string) => (k in changes ? changes[k] : effective(row(k)));
                return (
                  <Fragment key={r.id}>
                    <tr className={`border-b border-gray-50 ${open ? "bg-gray-50" : ""}`}>
                      <td className="px-4 py-2 font-medium text-gray-800">
                        {r.staffName}
                        {r.changeCount > 0 && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-normal text-amber-800" title="Marks changed by the SVP">{r.changeCount} changed</span>}
                      </td>
                      <td className="px-2 py-2 text-gray-600">{r.roleName}{r.subTeam ? ` · ${r.subTeam}` : ""}</td>
                      <td className="px-2 py-2"><span className={`rounded-full px-2 py-0.5 text-xs ${TONE[r.status]}`}>{STATUS_LABEL[r.status]}</span></td>
                      <td className="px-2 py-2 text-right text-gray-700">{t.kra}</td>
                      <td className="px-2 py-2 text-right text-gray-700">{t.value}</td>
                      <td className="px-2 py-2 text-right text-gray-700">{t.bonus}</td>
                      <td className={`px-2 py-2 text-right font-semibold ${open && changedCount > 0 ? "text-amber-700" : "text-gray-800"}`}>{t.total}</td>
                      <td className="px-2 py-2 text-xs text-gray-600">{t.outcome ?? "–"}</td>
                      <td className="whitespace-nowrap px-4 py-2 text-right">
                        <button onClick={() => toggle(r.id)} className={`rounded border px-3 py-1 text-xs font-medium ${open ? "border-slate-700 bg-slate-700 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"}`}>
                          {open ? "Close" : r.canEdit ? "Adjust" : "View"}
                        </button>
                      </td>
                    </tr>
                    {open && (
                      <tr className="border-b border-gray-100 bg-gray-50">
                        <td colSpan={9} className="px-4 pb-4 pt-1">
                          {!r.canEdit && (
                            <p className="mb-3 rounded border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600">
                              {r.status === "SentToHR"
                                ? "This appraisal has been sent to HR, so its marks are locked."
                                : isSvp
                                  ? `Marks can be changed here once the HOD review has started. This one is at "${STATUS_LABEL[r.status]}". You can still open the appraisal itself.`
                                  : "View only."}
                              {" "}<Link href={`/kpi/appraisals/${r.id}`} className="font-medium text-primary-700 underline">Open the appraisal</Link>
                            </p>
                          )}
                          <div className="grid gap-6 lg:grid-cols-2">
                            <div>
                              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">A. KRA, departmental (1 to 5)</h3>
                              <ul className="space-y-2">
                                {r.lines.map((l) => {
                                  const k = `L:${l.id}`;
                                  return (
                                    <li key={l.id} className="rounded border border-gray-200 bg-white px-3 py-2">
                                      <p className="mb-1 text-sm text-gray-800">{l.lineNo}. {l.name} <span className="text-xs text-gray-400">{l.weight}%</span></p>
                                      <Marks max={5} value={markNow(k)} original={effective(row(k))} self={row(k)?.selfRating ?? null} superior={row(k)?.reviewerRating ?? null} disabled={!editing || busy} onPick={(n) => pick(r, k, n)} />
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                            <div>
                              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">B and C. HR items and bonus</h3>
                              <ul className="space-y-2">
                                {r.items.map((i) => {
                                  const k = `I:${i.id}`;
                                  return (
                                    <li key={i.id} className="rounded border border-gray-200 bg-white px-3 py-2">
                                      <p className="mb-1 text-sm text-gray-800">{i.itemNo}. {i.name} <span className="text-xs text-gray-400">{i.section}</span></p>
                                      {i.inputMode === "Certificates" ? (
                                        <p className="text-xs text-gray-500">Calculated from the certificate list: {r.certScore} / {i.scaleMax}. Change certificates in the appraisal itself.</p>
                                      ) : (
                                        <Marks max={i.scaleMax} value={markNow(k)} original={effective(row(k))} self={row(k)?.selfRating ?? null} superior={row(k)?.reviewerRating ?? null} disabled={!editing || busy} onPick={(n) => pick(r, k, n)} />
                                      )}
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>
                          </div>

                          {editing && (
                            <div className="mt-4 rounded border border-slate-200 bg-white px-4 py-3">
                              <p className="text-sm text-gray-700">
                                {changedCount === 0 ? "Pick a different mark to change it." : <>You are changing <span className="font-semibold">{changedCount}</span> mark{changedCount === 1 ? "" : "s"}. New total <span className="font-semibold">{t.total}</span> / 120{t.outcome ? `, ${t.outcome}` : ""}.</>}
                              </p>
                              <label className="mt-2 block text-xs font-medium text-slate-700">
                                Reason for the change (required)
                                <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy || changedCount === 0} className={`${input} mt-1 font-normal`} placeholder="Why are you changing these marks?" />
                              </label>
                              <div className="mt-3 flex gap-2">
                                <button onClick={() => save(r)} disabled={busy || changedCount === 0} className="rounded bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-40">
                                  {busy ? "Saving…" : "Save changes"}
                                </button>
                                <button onClick={() => { setChanges({}); setReason(""); setMessage(null); }} disabled={busy || changedCount === 0} className="rounded border border-gray-300 bg-white px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-40">Undo changes</button>
                                <Link href={`/kpi/appraisals/${r.id}`} className="ml-auto self-center text-xs font-medium text-primary-700 underline">Open the full appraisal</Link>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
