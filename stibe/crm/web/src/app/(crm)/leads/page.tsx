"use client";
import { Suspense, useEffect, useState } from "react"; import { useSearchParams, useRouter } from "next/navigation"; import Link from "next/link";
import dynamic from "next/dynamic";
import { PageHeader, Modal, Field, Table, Pager, ErrorBox, Tabs, PasswordInput } from "@/components/ui"; import { useApi, api, download, SOURCE_LABEL, ago } from "@/lib/api"; import { Upload, Download, Copy, UserPlus, Route, Plus, MessageSquare, Phone, Mail, Sparkles } from "lucide-react";
const AddLead = dynamic(() => import("@/components/AddLead"), { ssr: false });
const LeadDetailsDrawer = dynamic(() => import("@/components/LeadDetailsDrawer"), { ssr: false });
const AV_COLS = ["#15803d", "#b45309", "#1d4ed8", "#7B392D", "#0f766e", "#6d28d9"];
function leadInitials(n?: string) { const p = String(n || "").trim().split(/\s+/).filter(Boolean); return !p.length ? "NA" : p.length === 1 ? p[0].slice(0, 2).toUpperCase() : (p[0][0] + p[p.length - 1][0]).toUpperCase(); }
function leadCol(n?: string) { let h = 0; const s = String(n || "L"); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return AV_COLS[h % AV_COLS.length]; }
function leadAgeDays(d?: string) { if (!d) return "—"; return `${Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86400e3))}d`; }
const PRIO_CLS: Record<string, string> = { urgent: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800", high: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800", medium: "bg-subtle text-foreground border-border", low: "bg-subtle text-muted border-border" };
const SORTS: [string, string][] = [["created_desc", "Created (newest)"], ["created_asc", "Created (oldest)"], ["name_asc", "Lead name A–Z"], ["name_desc", "Lead name Z–A"], ["stage_asc", "Stage (early → late)"], ["stage_desc", "Stage (late → early)"], ["activity_recent", "Last activity (recent)"], ["activity_oldest", "Last activity (oldest)"], ["priority_urgent", "Priority (urgent first)"], ["priority_low", "Priority (low first)"]];
function csvRows(t: string) { const L = t.split(/\r?\n/).filter(Boolean); const h = L[0].split(",").map((x) => x.trim().toLowerCase().replace(/[^a-z]+/g, "_")); return L.slice(1).map((l) => Object.fromEntries(l.split(",").map((v, i) => [h[i], v.replace(/^"|"$/g, "").trim()]))); }
function downloadSampleCsv() {
  const b = new Blob(["name,phone,email,campaign,city,state,board,class_grade\nAarav Nair,+919876500001,aarav@example.com,CBSE Admissions,Kochi,Kerala,CBSE,10th\n"], { type: "text/csv" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "leads-sample.csv"; a.click();
}
function Leads() {
  const sp = useSearchParams(); const router = useRouter(); const [src, setSrc] = useState("all"); const [stage, setStage] = useState(""); const [qs, setQs] = useState(""); const [debouncedQs, setDebouncedQs] = useState(""); const [sort, setSort] = useState("created_desc"); const [page, setPage] = useState(0); const [modal, setModal] = useState(""); const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQs(qs), 250);
    return () => clearTimeout(t);
  }, [qs]);
  const [assigned, setAssigned] = useState(sp.get("assigned") || ""); const [priority, setPriority] = useState("");
  const filterSig = `${src}|${stage}|${debouncedQs}|${sort}|${assigned}|${priority}`;
  const [cursorState, setCursorState] = useState<{ sig: string; list: string[] }>({ sig: filterSig, list: [""] });
  const [knownTotal, setKnownTotal] = useState(0);
  const activeCursors = cursorState.sig === filterSig ? cursorState.list : [""];
  const activePage = cursorState.sig === filterSig ? page : 0;
  const useCursor = sort === "created_desc" && activePage > 0 && Boolean(activeCursors[activePage]);
  const query = new URLSearchParams({ sort, page: useCursor ? "0" : String(activePage), limit: "25", ...(useCursor ? { cursor: activeCursors[activePage] } : {}), ...(debouncedQs && { q: debouncedQs }), ...(stage && { stage }), ...(assigned && { assigned }), ...(priority && { priority }), ...(src === "routed" ? { tab: "routed" } : src !== "all" ? { source: src } : {}) }).toString();
  const leads = useApi<any>("/leads?" + query); const counts = useApi<any>("/leads/counts"); const stages = useApi<any[]>("/settings/stages"); const team = useApi<any>("/team"); const openId = sp.get("lead"); const detail = useApi<any>(openId ? "/leads/" + openId : null);
  const [assignTo, setAssignTo] = useState(""); const [dups, setDups] = useState<any[]>([]); const [route, setRoute] = useState<any>({});
  useEffect(() => { setPage(0); setCursorState({ sig: filterSig, list: [""] }); }, [filterSig]);
  useEffect(() => {
    if (typeof leads.data?.total === "number") setKnownTotal(leads.data.total);
    if (leads.data?.nextCursor) {
      setCursorState((prev) => {
        const list = prev.sig === filterSig ? [...prev.list] : [""];
        if (list[activePage + 1] === leads.data.nextCursor) return prev.sig === filterSig ? prev : { sig: filterSig, list };
        list[activePage + 1] = leads.data.nextCursor;
        return { sig: filterSig, list };
      });
    }
  }, [leads.data, activePage, filterSig]);
  const tabs = [{ id: "all", label: `All ${counts.data?.total ?? ""}` }, ...Object.entries(counts.data?.bySource || {}).map(([s, n]) => ({ id: s, label: `${SOURCE_LABEL[s] || s} ${n}` })), ...(counts.data?.routed ? [{ id: "routed", label: `Routed In ${counts.data.routed}` }] : [])];
  const act = async (fn: () => Promise<any>, ok = "") => { setErr(""); try { await fn(); setMsg(ok); leads.reload(); counts.reload(); detail.reload(); } catch (e: any) { setErr(e.message); } };
  return (<>
    <PageHeader title="Leads" sub={`${(leads.data?.total ?? knownTotal).toLocaleString()} total leads`} actions={<>
      <button className="btn btn-ghost" onClick={() => setModal("assign")}><UserPlus size={14} />Assign All</button><button className="btn btn-ghost" onClick={() => setModal("route")}><Route size={14} />Route Campaign</button>
      <Link href="/messages" className="btn btn-ghost"><MessageSquare size={14} />WhatsApp</Link>
      <button className="btn btn-brand" onClick={() => setModal("add")}><Plus size={14} />Add Lead</button><button className="btn btn-ghost" onClick={() => setModal("import")}><Upload size={14} />Import</button>
      <button className="btn btn-ghost" onClick={async () => { const r = await api("/leads/recompute-scores", { method: "POST" }); setMsg(`Scored ${r.updated} leads`); leads.reload(); }}><Sparkles size={14} />Score Leads</button>
      <button className="btn btn-ghost" onClick={async () => { setDups(await api("/leads/duplicates")); setModal("dup"); }}><Copy size={14} />Duplicates</button><button className="btn btn-ghost" onClick={() => download("/leads/export?" + query, "leads.csv")}><Download size={14} />Export</button></>} />
    <ErrorBox msg={err} />{msg && <p className="mb-3 text-sm text-emerald-700">{msg}</p>}
    <Tabs tabs={tabs} value={src} onChange={setSrc} />
    <div className="mb-3 flex flex-wrap gap-2"><input className="input w-full sm:max-w-xs" placeholder="Search by name, phone, email..." value={qs} onChange={(e) => setQs(e.target.value)} />
      <select className="input w-full sm:max-w-44" value={stage} onChange={(e) => setStage(e.target.value)}><option value="">All stages</option>{stages.data?.map((s) => <option key={s.slug} value={s.slug}>{s.label}</option>)}</select>
      <select className="input w-full sm:max-w-44" value={assigned} onChange={(e) => setAssigned(e.target.value)}><option value="">Anyone</option><option value="unassigned">Unassigned</option>{team.data?.data?.map((u: any) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>
      <select className="input w-full sm:max-w-36" value={priority} onChange={(e) => setPriority(e.target.value)}><option value="">Any priority</option>{["low", "medium", "high", "urgent"].map((p) => <option key={p}>{p}</option>)}</select>
      <select className="input w-full sm:max-w-48" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort leads">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
    <Table cols={["Created", "Lead", "Stage", "Score", "Age", "Source", "Campaign", "Priority", "Assigned", "Last activity"]} loading={leads.loading} empty="No leads match. Add a lead, import a CSV, or connect Meta / WhatsApp / Exotel to start receiving them." onRow={(i) => router.push("/leads?lead=" + leads.data.data[i].id)}
      rows={(leads.data?.data || []).map((l: any) => [
        <span key="c" className="text-xs text-muted">{ago(l.created_at)}</span>,
        <div key="n" className="flex items-start gap-2.5 py-0.5">
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white" style={{ backgroundColor: leadCol(l.name) }}>{leadInitials(l.name)}</span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <b className="text-[13px] font-semibold text-foreground">{l.name || "NO NAME"}</b>
              {Array.isArray(l.tags) && l.tags.slice(0, 2).map((t: string) => <span key={t} className="rounded-md bg-foreground px-1.5 py-0.2 text-[10px] font-semibold text-card">{t}</span>)}
            </div>
            {(l.board || l.class_grade || l.city) && <div className="mt-0.5 text-[11px] text-muted">{[l.board, l.class_grade, l.city].filter(Boolean).join(" · ")}</div>}
            <div className="mt-0.5 flex flex-col gap-0.5 font-mono text-[11px] text-muted">
              {l.phone && <span className="inline-flex items-center gap-1"><Phone size={10} />{l.phone}</span>}
              {l.email && <span className="inline-flex items-center gap-1"><Mail size={10} />{l.email}</span>}
            </div>
          </div>
        </div>,
        <span key="s" className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium" style={{ color: l.stage_color, borderColor: `${l.stage_color || "#71717a"}55`, backgroundColor: `${l.stage_color || "#71717a"}14` }}><span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: l.stage_color || "#71717a" }} />{l.stage_label || l.stage}</span>,
        <span key="sc" className={`inline-block rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${(l.score ?? 0) >= 70 ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : (l.score ?? 0) >= 40 ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300" : "bg-subtle text-muted"}`}>{l.score ?? 0}</span>,
        <span key="a" className="font-mono text-xs text-muted">{leadAgeDays(l.created_at)}</span>,
        <span key="src" className="text-xs text-muted">{SOURCE_LABEL[l.source] || l.source}</span>,
        <span key="cmp" className="text-xs">{l.campaign || "—"}</span>,
        <span key="pr" className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${PRIO_CLS[l.priority || "medium"] || PRIO_CLS.medium}`}>{l.priority || "medium"}</span>,
        l.assignee_name ? <span key="asg" className="inline-flex items-center gap-1.5 text-xs"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white" style={{ backgroundColor: leadCol(l.assignee_name) }}>{leadInitials(l.assignee_name)}</span><span className="truncate max-w-28">{l.assignee_name}</span></span> : <span key="asg" className="text-xs text-muted">—</span>,
        <span key="la" className="text-xs text-muted">{ago(l.last_activity_at)}</span>,
      ])} />
    <Pager page={page} total={leads.data?.total ?? knownTotal} per={25} set={setPage} />
    {openId && detail.data && (
      <LeadDetailsDrawer
        lead={detail.data}
        stages={stages.data || []}
        team={team.data?.data || []}
        onClose={() => router.push("/leads")}
        onRefresh={() => {
          leads.reload();
          counts.reload();
          detail.reload();
        }}
        onNotify={(m) => setMsg(m)}
        onError={(e) => setErr(e)}
      />
    )}
    <AddLead open={modal === "add"} onClose={() => setModal("")} onDone={() => { leads.reload(); counts.reload(); }} />
    <Modal open={modal === "import"} onClose={() => setModal("")} title="Import Leads (CSV)"><p className="mb-3 text-sm text-muted">Columns: name, phone, email, campaign, city, state, board, class_grade. Duplicate phone numbers are skipped.</p><button type="button" onClick={downloadSampleCsv} className="btn btn-ghost mb-3"><Download size={14} />Download sample CSV template</button><input type="file" className="block text-sm" accept=".csv" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; await act(async () => { const r = await api("/leads/import", { method: "POST", body: { rows: csvRows(await f.text()), source: "csv" } }); setMsg(`Imported ${r.imported}, skipped ${r.skipped}`); }); setModal(""); }} /></Modal>
    <Modal open={modal === "dup"} onClose={() => setModal("")} title="Duplicate leads" wide>{dups.length ? dups.map((g) => <div key={g.phone} className="mb-3 rounded-xl border border-border p-3 text-sm"><b className="font-mono">{g.phone}</b> · {g.n} leads{g.leads.map((l: any) => <div key={l.id} className="flex justify-between py-1"><span>{l.name} · {l.stage}</span><button className="text-brand" onClick={() => act(async () => { await api("/leads/duplicates/merge", { method: "POST", body: { primary: l.id, duplicates: g.leads.filter((x: any) => x.id !== l.id).map((x: any) => x.id) } }); setDups(await api("/leads/duplicates")); }, "Merged")}>Keep this</button></div>)}</div>) : <p className="text-sm text-muted">No duplicates found.</p>}</Modal>
    <Modal open={modal === "assign"} onClose={() => setModal("")} title="Assign all filtered leads"><Field label="Agent"><select className="input" value={assignTo} onChange={(e) => setAssignTo(e.target.value)}><option value="">Select…</option>{team.data?.data?.map((u: any) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></Field><button className="btn btn-brand" disabled={!assignTo} onClick={() => act(async () => { const r = await api("/leads/bulk-assign", { method: "POST", body: { filter: Object.fromEntries(new URLSearchParams(query)), assigned_to: assignTo } }); setMsg(`Assigned ${r.updated} leads`); setModal(""); })}>Assign {leads.data?.total ?? 0} leads</button></Modal>
    <Modal open={modal === "route"} onClose={() => setModal("")} title="Route campaign to another workspace"><Field label="Campaign name (exact)"><input className="input" onChange={(e) => setRoute({ ...route, campaign: e.target.value })} /></Field><Field label="Target workspace admin email"><input className="input" onChange={(e) => setRoute({ ...route, email: e.target.value })} /></Field><Field label="Target admin password"><PasswordInput onChange={(e) => setRoute({ ...route, password: e.target.value })} /></Field><button className="btn btn-brand" onClick={() => act(async () => { const r = await api("/leads/route-campaign", { method: "POST", body: route }); setMsg(`Moved ${r.moved} leads`); setModal(""); })}>Route</button></Modal></>);
}
export default function Page() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Leads" sub="Loading leads…" />
          <div className="bento h-80 animate-pulse p-5" />
        </>
      }
    >
      <Leads />
    </Suspense>
  );
}
