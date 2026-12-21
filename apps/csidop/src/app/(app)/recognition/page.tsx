"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { apiFetcher } from "@/lib/api/fetcher";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MEDAL: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };

interface Line { code: string; label: string; points: number; monthlyCap: number | null; monthCount: number; monthPoints: number; monthCapped: boolean; yearCount: number; yearPoints: number }
interface BadgeP { code: string; name: string; description: string; emoji: string; scope: "month" | "year"; count: number; threshold: number; earned: boolean; times: number }
interface Entry { rank: number; staffId: string; name: string; points: number; badges: number; isMe: boolean }
interface Data {
  enabled: boolean;
  canSetup: boolean;
  period: { year: number; month: number; startsFrom?: string | null };
  topN?: number;
  participants?: number;
  me?: { staffId: string; name: string | null; isSelf: boolean; monthPoints: number; yearPoints: number; monthRank: number | null; yearRank: number | null; breakdown: Line[]; badges: BadgeP[] } | null;
  topMonth?: Entry[];
  topYear?: Entry[];
  fullMonth?: Entry[];
  fullYear?: Entry[];
  people?: { staffId: string; name: string }[];
}
interface Config {
  setting: { enabled: boolean; topN: number; startsFrom: string | null; liveSince: string | null };
  canEdit: boolean;
  rules: { code: string; label: string; description: string; points: number; monthlyCap: number | null; active: boolean }[];
  badges: { code: string; name: string; description: string; emoji: string; ruleCode: string; threshold: number; scope: "month" | "year"; active: boolean }[];
}

const card = "rounded-lg border border-gray-200 bg-white";

export default function RecognitionPage() {
  const [period, setPeriod] = useState<{ year: number; month: number } | null>(null);
  const [current, setCurrent] = useState<{ year: number; month: number } | null>(null);
  const [viewing, setViewing] = useState<string>("");
  const [tab, setTab] = useState<"mine" | "setup">("mine");

  const key = `/api/recognition${period ? `?year=${period.year}&month=${period.month}` : ""}${viewing ? `${period ? "&" : "?"}staffId=${viewing}` : ""}`;
  const { data, error } = useSWR<Data>(key, apiFetcher, { keepPreviousData: true });

  useEffect(() => {
    if (data && !current) setCurrent({ year: data.period.year, month: data.period.month });
    if (data && !period) setPeriod({ year: data.period.year, month: data.period.month });
  }, [data, current, period]);

  if (error) return <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error.message}</div>;
  if (!data || !period) return <div className="py-12 text-center text-sm text-gray-400">Loading…</div>;

  const isManager = !!data.people; // only the HOD and SVP receive the person list
  const atCurrent = !!current && period.year === current.year && period.month === current.month;
  const shift = (delta: number) => {
    const idx = period.year * 12 + (period.month - 1) + delta;
    setPeriod({ year: Math.floor(idx / 12), month: (idx % 12) + 1 });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-800">Recognition</h1>
          <p className="text-sm text-gray-500">Points, badges and a monthly leaderboard. Recognition only: it does not change KPI appraisal marks.</p>
        </div>
        {tab === "mine" && (data.enabled || isManager) && (
          <div className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-1 py-1">
            <button onClick={() => shift(-1)} className="rounded px-3 py-1 text-sm text-gray-600 hover:bg-gray-100" aria-label="Previous month">‹</button>
            <span className="min-w-[8.5rem] text-center text-sm font-medium text-gray-800">{MONTHS[period.month - 1]} {period.year}</span>
            <button onClick={() => shift(1)} disabled={atCurrent} className="rounded px-3 py-1 text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-30" aria-label="Next month">›</button>
          </div>
        )}
      </div>

      {isManager && (
        <div className="flex gap-2">
          {(["mine", "setup"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`rounded-lg border px-4 py-2 text-sm font-medium ${tab === t ? "border-primary-600 bg-primary-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"}`}>
              {t === "mine" ? "Results" : "Setup"}
            </button>
          ))}
        </div>
      )}

      {!data.enabled && (
        <p className="rounded bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {isManager
            ? "Recognition is switched off, so staff cannot see it yet. Check the rules in Setup, then switch it on."
            : "Recognition has not been switched on yet."}
        </p>
      )}

      {tab === "setup" && isManager ? <Setup onChanged={() => void 0} /> : data.enabled || isManager ? (
        <Results data={data} period={period} isManager={isManager} viewing={viewing} setViewing={setViewing} />
      ) : null}
    </div>
  );
}

function Results({ data, period, isManager, viewing, setViewing }: {
  data: Data; period: { year: number; month: number }; isManager: boolean; viewing: string; setViewing: (id: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const me = data.me;
  const monthName = `${MONTHS[period.month - 1]} ${period.year}`;
  const earned = me?.badges.filter((b) => b.earned).length ?? 0;

  const big = (label: string, value: string, sub?: string, tone = "bg-white border-gray-200") => (
    <div className={`rounded-lg border px-5 py-4 ${tone}`}>
      <div className="text-xs text-gray-500">{label}</div>
      <div className="text-4xl font-semibold text-gray-800">{value}</div>
      {sub && <div className="mt-1 text-xs text-gray-500">{sub}</div>}
    </div>
  );

  return (
    <>
      {isManager && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-500">Showing the results of</span>
          <select value={viewing} onChange={(e) => setViewing(e.target.value)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
            <option value="">Pick a person…</option>
            {data.people!.map((p) => <option key={p.staffId} value={p.staffId}>{p.name}</option>)}
          </select>
          <span className="text-xs text-gray-400">The HOD and SVP are not ranked.</span>
        </div>
      )}

      {me ? (
        <>
          {!me.isSelf && <p className="text-sm font-medium text-gray-700">{me.name}</p>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {big(`Points in ${MONTHS[period.month - 1]}`, String(me.monthPoints), undefined, "bg-green-50 border-green-200")}
            {big(`Points in ${period.year}`, String(me.yearPoints))}
            {big("Rank this month", me.monthRank ? `#${me.monthRank}` : "–", me.monthRank ? `of ${data.participants} people` : "No points yet")}
            {big("Badges earned", String(earned), `${me.badges.length} to collect`)}
          </div>
        </>
      ) : (
        <p className="rounded border border-gray-200 bg-white px-4 py-3 text-sm text-gray-500">
          {isManager ? "Pick a person above to see their points and badges." : "You are not part of the ranking."}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Board title={monthName} entries={showAll ? data.fullMonth ?? [] : data.topMonth ?? []} />
        <Board title={`${period.year} so far`} entries={showAll ? data.fullYear ?? [] : data.topYear ?? []} />
      </div>
      <div className="-mt-2 flex items-center justify-between text-xs text-gray-500">
        <span>Showing the top {data.topN}{data.topN ? " (people with equal points share a rank)" : ""}. Only people with points are listed.</span>
        {isManager && <button onClick={() => setShowAll((v) => !v)} className="link-action">{showAll ? "Show top only" : "Show everyone"}</button>}
      </div>

      {me && (
        <section className={`${card} overflow-x-auto`}>
          <div className="border-b border-gray-100 px-5 py-3"><h2 className="text-sm font-semibold text-gray-800">How the points were earned</h2></div>
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left text-xs text-gray-500">
                <th className="px-5 py-2">What</th><th className="px-2 py-2 text-right">Worth</th>
                <th className="px-2 py-2 text-right">{MONTHS[period.month - 1]}</th><th className="px-2 py-2 text-right">Points</th>
                <th className="px-2 py-2 text-right">Year</th><th className="px-5 py-2 text-right">Points</th>
              </tr>
            </thead>
            <tbody>
              {me.breakdown.map((l) => (
                <tr key={l.code} className={`border-b border-gray-50 ${l.monthCount === 0 && l.yearCount === 0 ? "opacity-40" : ""}`}>
                  <td className="px-5 py-2 text-gray-800">{l.label}</td>
                  <td className="px-2 py-2 text-right text-gray-500">{l.points}{l.monthlyCap !== null ? <span className="text-xs"> (max {l.monthlyCap}/mo)</span> : null}</td>
                  <td className="px-2 py-2 text-right">{l.monthCount}</td>
                  <td className="px-2 py-2 text-right font-medium">{l.monthPoints}{l.monthCapped && <span title="The monthly maximum for this item was reached" className="ml-1 rounded bg-amber-50 px-1 text-xs text-amber-700">max</span>}</td>
                  <td className="px-2 py-2 text-right">{l.yearCount}</td>
                  <td className="px-5 py-2 text-right font-medium">{l.yearPoints}</td>
                </tr>
              ))}
              <tr className="bg-gray-50 font-semibold text-gray-800">
                <td className="px-5 py-2" colSpan={3}>Total</td><td className="px-2 py-2 text-right">{me.monthPoints}</td>
                <td className="px-2 py-2" /><td className="px-5 py-2 text-right">{me.yearPoints}</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}

      {me && me.badges.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-gray-800">Badges</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {me.badges.map((b) => {
              const pct = Math.min(100, Math.round((b.count / b.threshold) * 100));
              return (
                <div key={b.code} className={`rounded-lg border px-4 py-3 ${b.earned ? "border-green-200 bg-green-50" : "border-gray-200 bg-white"}`}>
                  <div className="flex items-center gap-2">
                    <span className={`text-2xl ${b.earned ? "" : "opacity-40 grayscale"}`}>{b.emoji}</span>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-gray-800">{b.name}</div>
                      <div className="text-[11px] text-gray-500">{b.scope === "month" ? "Earned per month" : "Earned per year"}</div>
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-gray-600">{b.description}</p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-gray-200">
                    <div className={`h-full ${b.earned ? "bg-green-500" : "bg-primary-500"}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-gray-500">
                    <span>{b.count} / {b.threshold}</span>
                    <span>{b.earned ? (b.scope === "month" && b.times > 1 ? `Earned in ${b.times} months` : "Earned") : ""}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

function Board({ title, entries }: { title: string; entries: Entry[] }) {
  return (
    <section className={card}>
      <div className="border-b border-gray-100 px-5 py-3"><h2 className="text-sm font-semibold text-gray-800">Leaderboard · {title}</h2></div>
      {entries.length === 0 ? (
        <p className="px-5 py-6 text-center text-sm text-gray-400">No points yet.</p>
      ) : (
        <ul className="divide-y divide-gray-50">
          {entries.map((e) => (
            <li key={e.staffId} className={`flex items-center gap-3 px-5 py-2.5 text-sm ${e.isMe ? "bg-primary-50" : ""}`}>
              <span className="w-8 text-center text-lg">{MEDAL[e.rank] ?? <span className="text-sm text-gray-500">{e.rank}</span>}</span>
              <span className="min-w-0 flex-1 truncate text-gray-800">{e.name}{e.isMe && <span className="ml-2 rounded bg-primary-100 px-1.5 text-xs text-primary-700">You</span>}</span>
              {e.badges > 0 && <span className="text-xs text-gray-500" title="Badges earned">🏅 {e.badges}</span>}
              <span className="w-14 text-right font-semibold text-gray-800">{e.points}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Setup (the HOD edits; the SVP can read) ────────────────────────────────

function Setup({ onChanged }: { onChanged: () => void }) {
  const { data, error, mutate } = useSWR<Config>("/api/recognition/config", apiFetcher);
  const [setting, setSetting] = useState<Config["setting"] | null>(null);
  const [rules, setRules] = useState<Config["rules"]>([]);
  const [badges, setBadges] = useState<Config["badges"]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (data) { setSetting(data.setting); setRules(data.rules); setBadges(data.badges); }
  }, [data]);

  if (error) return <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error.message}</div>;
  if (!data || !setting) return <div className="py-8 text-center text-sm text-gray-400">Loading…</div>;
  const edit = data.canEdit;

  async function post(body: unknown) {
    const res = await fetch("/api/recognition/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => null);
    if (!json?.success) throw new Error(json?.error?.message ?? "Could not save");
  }

  async function save() {
    setBusy(true); setMsg(null);
    try {
      const original = data!;
      await post({ op: "setting.save", enabled: setting!.enabled, topN: setting!.topN, startsFrom: setting!.startsFrom || null });
      for (const r of rules) {
        const o = original.rules.find((x) => x.code === r.code)!;
        if (o.points !== r.points || o.monthlyCap !== r.monthlyCap || o.active !== r.active) {
          await post({ op: "rule.save", code: r.code, points: r.points, monthlyCap: r.monthlyCap, active: r.active });
        }
      }
      for (const b of badges) {
        const o = original.badges.find((x) => x.code === b.code)!;
        if (o.threshold !== b.threshold || o.active !== b.active) await post({ op: "badge.save", code: b.code, threshold: b.threshold, active: b.active });
      }
      await mutate();
      onChanged();
      setMsg({ kind: "ok", text: "Saved. The new rules apply straight away." });
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof Error ? e.message : "Could not save" });
    }
    setBusy(false);
  }

  const num = "w-20 rounded border border-gray-300 px-2 py-1 text-right text-sm disabled:bg-gray-50";
  const setRule = (code: string, patch: Partial<Config["rules"][number]>) => setRules((rs) => rs.map((r) => (r.code === code ? { ...r, ...patch } : r)));
  const setBadge = (code: string, patch: Partial<Config["badges"][number]>) => setBadges((bs) => bs.map((b) => (b.code === code ? { ...b, ...patch } : b)));

  return (
    <div className="space-y-6">
      {!edit && <p className="rounded bg-gray-50 px-4 py-3 text-sm text-gray-600">You can read the rules. Only the HOD can change them.</p>}

      <section className={`${card} px-5 py-4`}>
        <h2 className="mb-3 text-sm font-semibold text-gray-800">General</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" disabled={!edit} checked={setting.enabled} onChange={(e) => setSetting({ ...setting, enabled: e.target.checked })} className="mt-1 h-4 w-4" />
            <span><span className="font-medium text-gray-800">Recognition is on</span><br /><span className="text-xs text-gray-500">When off, staff cannot see this page.</span></span>
          </label>
          <label className="text-sm">
            <span className="font-medium text-gray-800">Leaderboard size</span>
            <select disabled={!edit} value={setting.topN} onChange={(e) => setSetting({ ...setting, topN: Number(e.target.value) })} className="mt-1 block rounded border border-gray-300 px-2 py-1.5 text-sm disabled:bg-gray-50">
              {[3, 5, 10, 15, 20].map((n) => <option key={n} value={n}>Top {n}</option>)}
            </select>
            <span className="text-xs text-gray-500">Everyone sees only the top of the board. People with equal points share a rank.</span>
          </label>
          <label className="text-sm">
            <span className="font-medium text-gray-800">Count events from</span>
            <input type="date" disabled={!edit} value={setting.startsFrom ?? ""} onChange={(e) => setSetting({ ...setting, startsFrom: e.target.value || null })} className="mt-1 block rounded border border-gray-300 px-2 py-1.5 text-sm disabled:bg-gray-50" />
            <span className="text-xs text-gray-500">Empty = from 1 January of each year. Use 1 Jan 2027 for a fresh start.</span>
          </label>
        </div>
        <p className="mt-3 text-xs text-gray-500">
          {data.setting.liveSince
            ? `Recognition went live on ${data.setting.liveSince}. Effort on days before that counts however late it was entered; from that day on it must be logged within 3 days.`
            : "Until you switch Recognition on, effort counts on any day it was logged. From the day you switch it on, effort must be logged within 3 days of the work."}
        </p>
      </section>

      <section className={`${card} overflow-x-auto`}>
        <div className="border-b border-gray-100 px-5 py-3"><h2 className="text-sm font-semibold text-gray-800">What earns points</h2></div>
        <table className="w-full min-w-[640px] text-sm">
          <thead><tr className="border-b border-gray-100 text-left text-xs text-gray-500">
            <th className="px-5 py-2">Event</th><th className="px-2 py-2 text-right">Points each</th><th className="px-2 py-2 text-right">Max points a month</th><th className="px-5 py-2 text-center">On</th>
          </tr></thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.code} className="border-b border-gray-50 align-top">
                <td className="px-5 py-2"><div className="font-medium text-gray-800">{r.label}</div><div className="text-xs text-gray-500">{r.description}</div></td>
                <td className="px-2 py-2 text-right"><input type="number" min={0} max={1000} disabled={!edit} value={r.points} onChange={(e) => setRule(r.code, { points: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className={num} /></td>
                <td className="px-2 py-2 text-right"><input type="number" min={0} disabled={!edit} placeholder="none" value={r.monthlyCap ?? ""} onChange={(e) => setRule(r.code, { monthlyCap: e.target.value === "" ? null : Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className={num} /></td>
                <td className="px-5 py-2 text-center"><input type="checkbox" disabled={!edit} checked={r.active} onChange={(e) => setRule(r.code, { active: e.target.checked })} className="h-4 w-4" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={`${card} overflow-x-auto`}>
        <div className="border-b border-gray-100 px-5 py-3"><h2 className="text-sm font-semibold text-gray-800">Badges</h2></div>
        <table className="w-full min-w-[640px] text-sm">
          <thead><tr className="border-b border-gray-100 text-left text-xs text-gray-500">
            <th className="px-5 py-2">Badge</th><th className="px-2 py-2 text-right">Needs this many</th><th className="px-2 py-2">Within</th><th className="px-5 py-2 text-center">On</th>
          </tr></thead>
          <tbody>
            {badges.map((b) => (
              <tr key={b.code} className="border-b border-gray-50 align-top">
                <td className="px-5 py-2"><div className="font-medium text-gray-800">{b.emoji} {b.name}</div><div className="text-xs text-gray-500">{b.description}</div></td>
                <td className="px-2 py-2 text-right"><input type="number" min={1} disabled={!edit} value={b.threshold} onChange={(e) => setBadge(b.code, { threshold: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} className={num} /></td>
                <td className="px-2 py-2 text-gray-600">{b.scope === "month" ? "one month" : "the year"}</td>
                <td className="px-5 py-2 text-center"><input type="checkbox" disabled={!edit} checked={b.active} onChange={(e) => setBadge(b.code, { active: e.target.checked })} className="h-4 w-4" /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-gray-100 px-5 py-3 text-xs text-gray-500">Badges count the real number of events, not the points, so a monthly maximum never stops someone earning one.</p>
      </section>

      {msg && <p className={`rounded px-4 py-3 text-sm ${msg.kind === "ok" ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}
      {edit && <button onClick={save} disabled={busy} className="rounded bg-primary-600 px-5 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-40">{busy ? "Saving…" : "Save changes"}</button>}
    </div>
  );
}
