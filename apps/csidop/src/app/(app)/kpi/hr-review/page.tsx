"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { apiFetcher } from "@/lib/api/fetcher";
import { useAuthStore } from "@/lib/stores/auth.store";

interface List {
  cycles: { id: string; name: string }[];
  cycle: { id: string; name: string } | null;
  itemCount: number;
  counts: { total: number; open: number; completed: number };
  rows: { id: string; name: string; roleName: string; deptName: string; sentToHrAt: string; hrCompletedAt: string | null; rated: number; hrStatus: "Not started" | "In progress" | "Completed" }[];
}

const TONE = { "Not started": "bg-gray-100 text-gray-600", "In progress": "bg-amber-50 text-amber-800", Completed: "bg-green-50 text-green-700" } as const;

export default function HrReviewListPage() {
  const role = useAuthStore((s) => s.user?.role);
  const [cycleId, setCycleId] = useState<string | null>(null);
  const { data, error } = useSWR<List>(`/api/kpi/hr-review${cycleId ? `?cycleId=${cycleId}` : ""}`, apiFetcher);

  if (role && role !== "HR") return <div className="rounded-lg border border-gray-200 bg-white p-6 text-sm text-gray-500">This page is for HR. The HOD follows HR&apos;s progress in the HR report.</div>;
  if (error) return <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error.message}</div>;
  if (!data) return <div className="py-12 text-center text-sm text-gray-400">Loading…</div>;

  const card = (label: string, value: number, tone = "bg-white border-gray-200") => (
    <div className={`rounded-lg border px-4 py-3 ${tone}`}><div className="text-xs text-gray-500">{label}</div><div className="text-3xl font-semibold text-gray-800">{value}</div></div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-800">KPI HR review</h1>
          <p className="text-sm text-gray-500">Fill in the HR column of each appraisal the HOD has sent to HR.{data.cycle ? ` ${data.cycle.name}.` : ""}</p>
        </div>
        {data.cycles.length > 1 && (
          <select value={data.cycle?.id ?? ""} onChange={(e) => setCycleId(e.target.value)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
            {data.cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
      </div>

      {!data.cycle ? (
        <div className="rounded-lg border border-gray-200 bg-white p-6 text-sm text-gray-500">Nothing has been sent to HR yet. When the HOD sends the final results, they appear here.</div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            {card("Sent to HR", data.counts.total)}
            {card("Waiting for HR", data.counts.open, "bg-amber-50 border-amber-200")}
            {card("Completed", data.counts.completed, "bg-green-50 border-green-200")}
          </div>
          <section className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-gray-100 text-left text-xs text-gray-500">
                  <th className="px-4 py-2">Name</th><th className="px-2 py-2">Role</th><th className="px-2 py-2">Department</th>
                  <th className="px-2 py-2">Sent</th><th className="px-2 py-2">HR review</th><th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id} className="border-b border-gray-50">
                    <td className="px-4 py-2 font-medium text-gray-800">{r.name}</td>
                    <td className="px-2 py-2 text-gray-600">{r.roleName}</td>
                    <td className="px-2 py-2 text-gray-600">{r.deptName}</td>
                    <td className="px-2 py-2 text-gray-600">{new Date(r.sentToHrAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</td>
                    <td className="px-2 py-2"><span className={`rounded-full px-2 py-0.5 text-xs ${TONE[r.hrStatus]}`}>{r.hrStatus}{r.hrStatus === "In progress" ? ` (${r.rated}/${data.itemCount})` : ""}</span></td>
                    <td className="px-4 py-2 text-right">
                      <Link href={`/kpi/hr-review/${r.id}`} className="inline-block rounded bg-primary-600 px-3 py-1 text-xs font-medium text-white hover:bg-primary-700">{r.hrStatus === "Completed" ? "View" : "Open"}</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
