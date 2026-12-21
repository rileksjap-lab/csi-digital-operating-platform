"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { apiFetcher } from "@/lib/api/fetcher";
import { useAuthStore } from "@/lib/stores/auth.store";
import { componentPoints, outcomeFor } from "@/lib/kpi/scoring";

interface Item {
  id: string; itemNo: number; section: "Value" | "Bonus"; name: string; description: string | null; weight: number; scaleMax: number;
  inputMode: string; bands: Record<string, string>; hodScore: number | null; hrRating: number | null; hrComment: string | null;
}
interface Review {
  id: string;
  staff: { name: string; roleName: string; subTeam: string | null };
  deptName: string;
  cycle: { name: string };
  sentToHrAt: string; completedAt: string | null; completedBy: string | null; locked: boolean;
  items: Item[];
  certs: { id: string; name: string; yearLabel: string | null; category: string }[];
  componentMax: { value: number; bonus: number };
  totals: { hod: { value: number; bonus: number }; hr: { value: number; bonus: number }; kra: number; current: number; currentOutcome: string | null };
  outcomeBands: { minScore: number; outcome: string }[];
}

const num = (n: number) => Math.round(n * 10) / 10;

export default function HrReviewFormPage() {
  const { id } = useParams<{ id: string }>();
  const role = useAuthStore((s) => s.user?.role);
  const { data, error, mutate } = useSWR<Review>(`/api/kpi/hr-review/${id}`, apiFetcher, { revalidateOnFocus: false });
  const [ratings, setRatings] = useState<Record<string, number | null>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string; list?: string[] } | null>(null);

  useEffect(() => {
    if (!data) return;
    setRatings(Object.fromEntries(data.items.map((i) => [i.id, i.hrRating])));
    setComments(Object.fromEntries(data.items.map((i) => [i.id, i.hrComment ?? ""])));
    setDirty(false);
  }, [data]);

  // HR's points as the person types, with the same formula the server uses.
  const live = useMemo(() => {
    if (!data) return { value: 0, bonus: 0, rated: 0 };
    const entries = (section: Item["section"]) => data.items.filter((i) => i.section === section).map((i) => ({ weight: i.weight, scaleMax: i.scaleMax, score: ratings[i.id] ?? null }));
    return {
      value: componentPoints(entries("Value"), data.componentMax.value),
      bonus: componentPoints(entries("Bonus"), data.componentMax.bonus),
      rated: data.items.filter((i) => ratings[i.id] != null).length,
    };
  }, [data, ratings]);

  if (role && role !== "HR") return <div className="rounded-lg border border-gray-200 bg-white p-6 text-sm text-gray-500">This page is for HR.</div>;
  if (error) return <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error.message}</div>;
  if (!data) return <div className="py-12 text-center text-sm text-gray-400">Loading…</div>;

  const d = data;
  const locked = d.locked;
  const allRated = live.rated === d.items.length;
  // What the final result becomes when HR completes: the KRA points stay, HR's marks replace the HOD's for the 17 items.
  const newTotal = Math.round((d.totals.kra + live.value + live.bonus) * 100) / 100;
  const newOutcome = outcomeFor(newTotal, d.outcomeBands);

  async function save(): Promise<boolean> {
    setBusy(true); setMsg(null);
    const body = { ratings: d.items.map((i) => ({ itemId: i.id, rating: ratings[i.id] ?? null, comment: comments[i.id]?.trim() ? comments[i.id].trim() : null })) };
    const res = await fetch(`/api/kpi/hr-review/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => null);
    setBusy(false);
    if (json?.success) { await mutate(); setMsg({ kind: "ok", text: "Saved. You can come back and continue later." }); return true; }
    setMsg({ kind: "error", text: json?.error?.message ?? "Could not save", list: (json?.error?.errors ?? []).map((e: { message: string }) => e.message) });
    return false;
  }

  async function complete() {
    if (dirty && !(await save())) { setConfirming(false); return; }
    setBusy(true); setMsg(null);
    const res = await fetch(`/api/kpi/hr-review/${id}/complete`, { method: "POST" });
    const json = await res.json().catch(() => null);
    setBusy(false); setConfirming(false);
    if (json?.success) { await mutate(); setMsg({ kind: "ok", text: "HR review completed. Your marks now replace the HOD's marks in the final result." }); }
    else setMsg({ kind: "error", text: json?.error?.message ?? "Could not complete", list: (json?.error?.errors ?? []).map((e: { message: string }) => e.message) });
  }

  const section = (title: string, items: Item[], max: number, hodPts: number, hrPts: number) => (
    <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 bg-gray-50 px-5 py-3">
        <h2 className="text-sm font-semibold text-gray-800">{title}</h2>
        <span className="text-xs text-gray-600">HOD&apos;s marks {num(hodPts)} / {max} &nbsp;·&nbsp; HR&apos;s marks (these count) <strong>{num(hrPts)}</strong> / {max}</span>
      </div>
      <div className="divide-y divide-gray-100">
        {items.map((i) => (
          <div key={i.id} className="grid gap-3 px-5 py-3 md:grid-cols-[1fr_auto]">
            <div className="min-w-0">
              <p className="text-sm font-medium text-gray-800">{i.itemNo}. {i.name} <span className="font-normal text-gray-500">· {i.weight}%</span></p>
              {i.description && <p className="mt-0.5 text-xs text-gray-500">{i.description}</p>}
              {i.inputMode === "Certificates" && (
                <p className="mt-1 text-xs text-gray-600">Certifications listed: {d.certs.length === 0 ? "none" : d.certs.map((c) => `${c.name}${c.yearLabel ? ` (${c.yearLabel})` : ""}`).join("; ")}</p>
              )}
              {Object.keys(i.bands).length > 0 && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs text-primary-700">Rating guide</summary>
                  <ul className="mt-1 space-y-0.5 text-xs text-gray-600">
                    {Object.keys(i.bands).sort((a, b) => Number(b.match(/\d+/)?.[0] ?? 0) - Number(a.match(/\d+/)?.[0] ?? 0)).map((k) => <li key={k}><strong>{k}</strong>: {i.bands[k]}</li>)}
                  </ul>
                </details>
              )}
              <input value={comments[i.id] ?? ""} onChange={(e) => { setComments((c) => ({ ...c, [i.id]: e.target.value })); setDirty(true); }} disabled={locked || busy} maxLength={1000}
                placeholder="HR comment (optional)" className="mt-2 w-full rounded border border-gray-200 px-2 py-1 text-xs disabled:bg-gray-50" />
            </div>
            <div className="flex items-start gap-4 md:justify-end">
              <div className="text-center">
                <div className="text-[11px] text-gray-500">HOD</div>
                <div className="mt-1 rounded bg-gray-100 px-3 py-1.5 text-sm font-medium text-gray-700">{i.hodScore ?? "–"} <span className="text-xs text-gray-500">/ {i.scaleMax}</span></div>
              </div>
              <div className="text-center">
                <div className="text-[11px] text-gray-500">HR</div>
                <select value={ratings[i.id] ?? ""} disabled={locked || busy} onChange={(e) => { setRatings((r) => ({ ...r, [i.id]: e.target.value === "" ? null : Number(e.target.value) })); setDirty(true); }}
                  aria-label={`HR rating for item ${i.itemNo}`} className="mt-1 w-24 rounded border border-gray-300 px-2 py-1.5 text-sm disabled:bg-gray-50">
                  <option value="">–</option>
                  {Array.from({ length: i.scaleMax }, (_, k) => k + 1).map((n) => <option key={n} value={n}>{n} / {i.scaleMax}</option>)}
                </select>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <div className="space-y-5">
      <div>
        <Link href="/kpi/hr-review" className="link-action text-xs">← All appraisals</Link>
        <h1 className="text-xl font-semibold text-gray-800">{d.staff.name}</h1>
        <p className="text-sm text-gray-500">{d.staff.roleName} · {d.deptName} · {d.cycle.name} · sent to HR {new Date(d.sentToHrAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</p>
      </div>

      {locked && (
        <div className="rounded border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          Completed{d.completedBy ? ` by ${d.completedBy}` : ""}{d.completedAt ? ` on ${new Date(d.completedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}. Your marks are now the ones used in the result (total {num(d.totals.current)} / 120). It is locked. If something must change, ask the HOD to reopen it.
          <div className="mt-2">
            <a href={`/api/kpi/hr-review/${id}/pdf`} className="inline-block rounded bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700">Download PDF form (print)</a>
          </div>
        </div>
      )}
      <p className="rounded border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        Rate every item yourself ({d.items.length} items). The HOD&apos;s mark is shown for reference only. <strong>When you complete the review, your marks replace the HOD&apos;s marks</strong> for these items in the final KPI result (the KRA points stay as they are), so the total and outcome change.
      </p>

      {section("Section 1: Individual evaluation (HR)", d.items.filter((i) => i.section === "Value"), d.componentMax.value, d.totals.hod.value, live.value)}
      {section("Section 2: Bonus marks", d.items.filter((i) => i.section === "Bonus"), d.componentMax.bonus, d.totals.hod.bonus, live.bonus)}

      {msg && (
        <div className={`rounded px-4 py-3 text-sm ${msg.kind === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {msg.text}
          {msg.list && msg.list.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs">{msg.list.slice(0, 20).map((m, k) => <li key={k}>{m}</li>)}</ul>}
        </div>
      )}

      {!locked && (
        <div className="sticky bottom-0 -mx-4 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur lg:-mx-6 lg:px-6">
          {confirming ? (
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-sm text-gray-800">
                <p>Complete the HR review for {d.staff.name}? Your marks will replace the HOD&apos;s marks and the review will be locked.</p>
                <p className="mt-1 text-xs text-gray-600">Total {num(d.totals.current)} → <strong>{num(newTotal)}</strong> / 120{newOutcome && newOutcome !== d.totals.currentOutcome ? <> · outcome changes to <strong>{newOutcome}</strong></> : null}</p>
              </div>
              <button onClick={complete} disabled={busy} className="rounded bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-40">{busy ? "Working…" : "Yes, complete"}</button>
              <button onClick={() => setConfirming(false)} disabled={busy} className="rounded border border-gray-300 bg-white px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-gray-600">{live.rated} of {d.items.length} items rated{dirty ? " · unsaved changes" : ""}</span>
              <div className="flex gap-2">
                <button onClick={() => void save()} disabled={busy || !dirty} className="rounded border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40">Save</button>
                <button onClick={() => setConfirming(true)} disabled={busy || !allRated} title={allRated ? "" : "Rate every item first"} className="rounded bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-40">Complete review</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
