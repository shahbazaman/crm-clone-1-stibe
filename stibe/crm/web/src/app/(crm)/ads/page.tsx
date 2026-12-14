"use client";
import { useState } from "react";
import Link from "next/link";
import { Target, Zap, TrendingUp, AlertCircle } from "lucide-react";
import { PageHeader, Tabs, Card, Kpi, Table, Empty, RangeBar, rq, ErrorBox, Loading } from "@/components/ui";
import { useApi, api, fdate, inr } from "@/lib/api";

const T = ["Overview", "Campaigns", "Autopilot", "A/B", "Scale", "NL rules", "Attribution", "Benchmarks", "Governance", "Allocator", "Holdout", "Audiences", "Activity", "Approval"];

export default function Ads() {
  const [t, setT] = useState("Overview");
  const [range, setRange] = useState("30d");
  const [err, setErr] = useState("");
  const [rule, setRule] = useState("");
  const [nl, setNl] = useState<any>(null);
  const r = rq(range);

  const sum = useApi<any>("/ads/summary?" + r);
  const camps = useApi<any[]>(t === "Campaigns" || t === "Overview" ? "/ads/campaigns" : null);
  const auto = useApi<any>(t === "Autopilot" ? "/ads/autopilot" : null);
  const attr = useApi<any>(t === "Attribution" ? "/ads/attribution?" + r : null);
  const drafts = useApi<any[]>(t === "Approval" ? "/ads/drafts" : null);
  const act = useApi<any>(t === "Activity" ? "/ads/activity" : null);
  const bm = useApi<any[]>(t === "Benchmarks" ? "/ads/benchmarks" : null);
  const ab = useApi<any[]>(t === "A/B" ? "/ads/ab-tests" : null);
  const ho = useApi<any[]>(t === "Holdout" ? "/ads/holdouts" : null);
  const au = useApi<any[]>(t === "Audiences" ? "/ads/audiences" : null);

  const status = async (id: string, s: string) => {
    try {
      await api(`/ads/campaigns/${id}/status`, { method: "POST", body: { status: s } });
      camps.reload();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const s = sum.data;
  const activeCount = (camps.data || []).filter((c) => c.status === "ACTIVE").length;
  const totalCount = (camps.data || []).length;

  return (
    <div className="space-y-4 pb-4">
      <PageHeader
        title="Ads Manager"
        sub="Campaigns, ad sets, and ads — pause, resume, and review creatives"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {s && !s.balance?.available && (
              <span className="chip text-amber-700 dark:text-amber-300">Balance: Unavailable</span>
            )}
            <Link href="/ads/create" className="btn btn-brand">
              Post an Ad
            </Link>
          </div>
        }
      />
      <ErrorBox msg={err} />

      {/* Boss Mode Ads Pulse Card matching reference HTML */}
      <section className="bento animate-bento-reveal overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <Zap size={16} className="text-brand" />
            <h3 className="text-sm font-bold">Boss Mode</h3>
            <span className="chip">Ads pulse</span>
          </div>
          <p className="text-[11px] text-muted">Spend · leads · CPR · ROAS · top &amp; worst — one-tap pause</p>
        </div>
        <div className="grid grid-cols-2 gap-2.5 p-4 sm:grid-cols-5">
          <div className="rounded-xl border border-border bg-subtle/40 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-muted">Spend</div>
            <div className="mt-0.5 font-mono text-base font-bold">{s?.connected ? inr(s.spend) : "₹0"}</div>
          </div>
          <div className="rounded-xl border border-border bg-subtle/40 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-muted">Leads</div>
            <div className="mt-0.5 font-mono text-base font-bold">{s?.connected ? s.leads ?? 0 : 0}</div>
          </div>
          <div className="rounded-xl border border-border bg-subtle/40 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-muted">CPR</div>
            <div className="mt-0.5 font-mono text-base font-bold">{s?.cpl ? inr(s.cpl) : "—"}</div>
          </div>
          <div className="rounded-xl border border-border bg-subtle/40 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-muted">ROAS (30d)</div>
            <div className="mt-0.5 font-mono text-base font-bold">{s?.roas ? s.roas.toFixed(2) + "x" : "—"}</div>
            <div className="text-[11px] text-muted">{s?.wonDeals ?? 0} won · {inr(s?.revenue ?? 0)}</div>
          </div>
          <div className="rounded-xl border border-border bg-subtle/40 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-muted">Live</div>
            <div className="mt-0.5 font-mono text-base font-bold">{activeCount}</div>
            <div className="text-[11px] text-muted">of {totalCount} campaigns</div>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2 px-4 pb-4 sm:grid-cols-2">
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5">
            <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <TrendingUp size={13} /> Top ad
            </div>
            <p className="text-sm text-muted">
              {s?.top ? `${s.top.campaign_name} — ${inr(s.top.spend)} spend` : "No ads with spend yet"}
            </p>
          </div>
          <div className="rounded-xl border border-red-500/20 bg-red-500/5 px-3 py-2.5">
            <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-300">
              <AlertCircle size={13} /> Needs attention
            </div>
            <p className="text-sm text-muted">No ads with spend yet</p>
          </div>
        </div>
      </section>

      {/* 6 Summary Stat Tiles */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <div className="bento bento-interactive p-3"><div className="font-mono text-base font-bold">{s?.connected ? inr(s.spend) : "₹0"}</div><div className="text-[11px] text-muted">Total Spend</div></div>
        <div className="bento bento-interactive p-3"><div className="font-mono text-base font-bold text-blue-600">{s?.connected ? s.leads ?? 0 : 0}</div><div className="text-[11px] text-muted">Total Leads</div></div>
        <div className="bento bento-interactive p-3"><div className="font-mono text-base font-bold text-emerald-600">{s?.connected ? s.messages ?? 0 : 0}</div><div className="text-[11px] text-muted">Total Messages</div></div>
        <div className="bento bento-interactive p-3"><div className="font-mono text-base font-bold">{s?.cpl ? inr(s.cpl) : "₹0"}</div><div className="text-[11px] text-muted">Avg CPL</div></div>
        <div className="bento bento-interactive p-3"><div className="font-mono text-base font-bold">{s?.cpm ? inr(s.cpm) : "₹0"}</div><div className="text-[11px] text-muted">Avg CPM</div></div>
        <div className="bento bento-interactive p-3"><div className="font-mono text-base font-bold">{activeCount}<span className="text-xs font-normal text-muted">/{totalCount}</span></div><div className="text-[11px] text-muted">Active Campaigns</div></div>
      </div>

      <Tabs tabs={T.map((x) => ({ id: x, label: x }))} value={t} onChange={setT} />
      <RangeBar value={range} onChange={setRange} options={["today", "yesterday", "7d", "30d", "month", "90d", "all"]} />

      {t === "Overview" &&
        (!s ? (
          <Loading />
        ) : !s.connected ? (
          <Card>
            <Empty text="No Meta ad account connected." cta="Settings → Facebook / Meta" />
          </Card>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <Kpi dark label="Spend" value={inr(s.spend)} />
              <Kpi label="Leads" value={s.leads ?? "—"} />
              <Kpi label="Messages" value={s.messages ?? "—"} />
              <Kpi label="Cost / lead" value={s.cpl ? inr(s.cpl) : "—"} />
              <Kpi label="CPM" value={s.cpm ? inr(s.cpm) : "—"} />
              <Kpi label="ROAS" value={s.roas ? s.roas.toFixed(2) + "x" : "—"} />
            </div>
            {s.error && <ErrorBox msg={s.error} />}
          </>
        ))}

      {t === "Campaigns" && (
        <Table
          cols={["Campaign", "Objective", "Status", "Budget", ""]}
          empty="No campaigns (or Meta not connected)."
          rows={(camps.data || []).map((c) => [
            c.name,
            c.objective,
            <span key="s" className="chip">{c.status}</span>,
            c.daily_budget ? inr(c.daily_budget / 100) + "/day" : "—",
            c.status === "ACTIVE" ? (
              <button key="b" className="btn btn-ghost" onClick={() => status(c.id, "PAUSED")}>Pause</button>
            ) : (
              <button key="b" className="btn btn-ghost" onClick={() => status(c.id, "ACTIVE")}>Resume</button>
            ),
          ])}
        />
      )}
      {t === "Autopilot" && auto.data && (
        <Card title="Ads Autopilot">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={auto.data.rule.enabled}
                onChange={(e) =>
                  api("/ads/autopilot", { method: "PUT", body: { enabled: e.target.checked, config: auto.data.rule.config } })
                    .then(auto.reload)
                    .catch((x) => setErr(x.message))
                }
              />
              Enable autopilot (admin only)
            </label>
            <button
              type="button"
              className="btn btn-brand text-xs"
              onClick={() => api("/ads/autopilot/run", { method: "POST" }).then(() => auto.reload()).catch((x) => setErr(x.message))}
            >
              Run now
            </button>
          </div>
          <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              type="number"
              className="input text-xs"
              placeholder="Max spend w/ 0 leads (₹)"
              value={auto.data.rule.config?.max_spend_zero_leads ?? ""}
              onChange={(e) =>
                api("/ads/autopilot", {
                  method: "PUT",
                  body: { enabled: auto.data.rule.enabled, config: { ...(auto.data.rule.config || {}), max_spend_zero_leads: Number(e.target.value) || 0 } },
                }).then(auto.reload)
              }
            />
            <input
              type="number"
              className="input text-xs"
              placeholder="Max CPR threshold (₹)"
              value={auto.data.rule.config?.max_cpr ?? ""}
              onChange={(e) =>
                api("/ads/autopilot", {
                  method: "PUT",
                  body: { enabled: auto.data.rule.enabled, config: { ...(auto.data.rule.config || {}), max_cpr: Number(e.target.value) || 0 } },
                }).then(auto.reload)
              }
            />
            <label className="flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-xs">
              <input
                type="checkbox"
                checked={Boolean(auto.data.rule.config?.auto_pause)}
                onChange={(e) =>
                  api("/ads/autopilot", {
                    method: "PUT",
                    body: { enabled: auto.data.rule.enabled, config: { ...(auto.data.rule.config || {}), auto_pause: e.target.checked } },
                  }).then(auto.reload)
                }
              />
              Auto-pause underperforming ad sets
            </label>
          </div>
          <Table cols={["When", "Action"]} empty="No autopilot events." rows={auto.data.events.map((e: any) => [fdate(e.created_at), e.action])} />
        </Card>
      )}
      {t === "NL rules" && (
        <Card title="Natural-language rules (dry-run)">
          <div className="flex flex-wrap gap-2">
            <input className="input flex-1" placeholder="Pause any ad set that spent over ₹500 with zero leads" value={rule} onChange={(e) => setRule(e.target.value)} />
            <button className="btn btn-brand" onClick={async () => { try { setNl(await api("/ads/nl-rules/parse", { method: "POST", body: { text: rule } })); } catch (e: any) { setErr(e.message); } }}>Preview</button>
          </div>
          {nl && <><pre className="mt-3 overflow-auto rounded-xl bg-subtle p-3 text-xs">{JSON.stringify(nl.parsed, null, 2)}</pre><p className="mt-2 text-sm">{nl.matches.length} ad sets match (nothing paused — dry run).</p></>}
        </Card>
      )}
      {t === "Attribution" && attr.data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi label="Meta leads" value={attr.data.adLeads} />
          <Kpi label="Won deals" value={attr.data.wonDeals} />
          <Kpi label="Revenue" value={inr(attr.data.revenue)} />
          <Kpi label="ROAS" value={attr.data.roas ? attr.data.roas.toFixed(2) + "x" : "—"} />
        </div>
      )}
      {t === "Approval" && (
        <Table
          cols={["Created", "By", "Name", "Status", ""]}
          empty="No ad drafts in approval queue."
          rows={(drafts.data || []).map((d) => [
            fdate(d.created_at), d.creator, d.payload?.name || "—", d.status,
            d.status === "pending" ? (
              <span key="a" className="flex gap-2">
                <button className="text-emerald-700" onClick={() => api(`/ads/drafts/${d.id}/review`, { method: "POST", body: { approve: true } }).then(drafts.reload)}>Approve</button>
                <button className="text-red-600" onClick={() => api(`/ads/drafts/${d.id}/review`, { method: "POST", body: { approve: false } }).then(drafts.reload)}>Reject</button>
              </span>
            ) : d.status === "approved" ? (
              <button key="p" className="text-brand" onClick={() => api(`/ads/drafts/${d.id}/publish`, { method: "POST" }).then(drafts.reload).catch((x) => setErr(x.message))}>Publish (paused)</button>
            ) : "",
          ])}
        />
      )}
      {t === "Activity" && <Table cols={["When", "User", "Action", "Entity"]} empty="No ad activity." rows={(act.data?.data || []).map((e: any) => [fdate(e.created_at), e.user_name, e.action, e.entity])} />}
      {t === "Benchmarks" && <Table cols={["Category", "CPR", "CTR", "Sample"]} empty="No benchmark data collected yet." rows={(bm.data || []).map((b) => [b.category, b.cpr, b.ctr, b.sample])} />}
      {t === "A/B" && <Table cols={["Test", "Status", "Winner"]} empty="No A/B tests." rows={(ab.data || []).map((a) => [a.name, a.status, a.winner || "—"])} />}
      {t === "Scale" && <Card title="Scale winning ads"><Empty text="Connect Meta Ads to identify winning ad sets for scaling." /></Card>}
      {t === "Governance" && <Card title="Multi-account governance"><Empty text="Configure role permissions and spend caps for ad accounts." /></Card>}
      {t === "Allocator" && <Card title="Predictive budget allocator"><Empty text="Connect Meta Ads and conversion history to generate budget allocation splits." /></Card>}
      {t === "Holdout" && <Table cols={["Experiment", "Status"]} empty="No holdout experiments." rows={(ho.data || []).map((a) => [a.name, a.status])} />}
      {t === "Audiences" && <Table cols={["Kind", "Meta audience", "Size"]} empty="No CRM seed audiences synced." rows={(au.data || []).map((a) => [a.kind, a.meta_audience_id, a.size])} />}
    </div>
  );
}
