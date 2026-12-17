"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  Upload,
  Download,
  Copy,
  UserPlus,
  Route,
  Plus,
  MessageSquare,
  Phone,
  Mail,
  Sparkles,
  Folder,
  FolderOpen,
  LayoutList,
  ChevronRight,
  ArrowLeft,
} from "lucide-react";
import { PageHeader, Modal, Field, Table, Pager, ErrorBox, Tabs, PasswordInput } from "@/components/ui";
import { useApi, api, download, SOURCE_LABEL, ago } from "@/lib/api";
import FilterBuilder, { ColumnFilterRow, FilterColumnOption } from "@/components/FilterBuilder";

const AddLead = dynamic(() => import("@/components/AddLead"), { ssr: false });
const LeadDetailsDrawer = dynamic(() => import("@/components/LeadDetailsDrawer"), { ssr: false });

const AV_COLS = ["#15803d", "#b45309", "#1d4ed8", "#7B392D", "#0f766e", "#6d28d9"];
const CAT_COLORS = ["#3b82f6", "#10b981", "#8b5cf6", "#f59e0b", "#ec4899", "#06b6d4", "#6366f1"];
function leadInitials(n?: string) {
  const p = String(n || "").trim().split(/\s+/).filter(Boolean);
  return !p.length ? "NA" : p.length === 1 ? p[0].slice(0, 2).toUpperCase() : (p[0][0] + p[p.length - 1][0]).toUpperCase();
}
function leadCol(n?: string) {
  let h = 0;
  const s = String(n || "L");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AV_COLS[h % AV_COLS.length];
}
function leadAgeDays(d?: string) {
  if (!d) return "—";
  return `${Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86400e3))}d`;
}
const PRIO_CLS: Record<string, string> = {
  urgent: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800",
  high: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800",
  medium: "bg-subtle text-foreground border-border",
  low: "bg-subtle text-muted border-border",
};
const SORTS: [string, string][] = [
  ["created_desc", "Created (newest)"],
  ["created_asc", "Created (oldest)"],
  ["name_asc", "Lead name A–Z"],
  ["name_desc", "Lead name Z–A"],
  ["stage_asc", "Stage (early → late)"],
  ["stage_desc", "Stage (late → early)"],
  ["activity_recent", "Last activity (recent)"],
  ["activity_oldest", "Last activity (oldest)"],
  ["priority_urgent", "Priority (urgent first)"],
  ["priority_low", "Priority (low first)"],
];
function csvRows(t: string) {
  const L = t.split(/\r?\n/).filter(Boolean);
  const h = L[0].split(",").map((x) => x.trim().toLowerCase().replace(/[^a-z]+/g, "_"));
  return L.slice(1).map((l) => Object.fromEntries(l.split(",").map((v, i) => [h[i], v.replace(/^"|"$/g, "").trim()])));
}
function downloadSampleCsv() {
  const b = new Blob(["name,phone,email,campaign,category,sub_category,city,state,board,class_grade\nAarav Nair,+919876500001,aarav@example.com,Europe Summer 2026,Global Visa,Tourist Visa,Kochi,Kerala,CBSE,10th\n"], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(b);
  a.download = "leads-sample.csv";
  a.click();
}

function Leads() {
  const sp = useSearchParams();
  const router = useRouter();
  const [src, setSrc] = useState("all");
  const [stage, setStage] = useState("");
  const [qs, setQs] = useState("");
  const [debouncedQs, setDebouncedQs] = useState("");
  const [sort, setSort] = useState("created_desc");
  const [page, setPage] = useState(0);
  const [modal, setModal] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  // Category -> Sub-category -> Leads drilldown
  const [viewMode, setViewMode] = useState<"list" | "categories">("list");
  const [selCategory, setSelCategory] = useState<string | null>(null);
  const [selSubCategory, setSelSubCategory] = useState<string | null>(null);
  const [catForm, setCatForm] = useState({ category: "", sub_category: "", color: "#3b82f6" });

  // Frappe-style compact dynamic column filters
  const [filterOpen, setFilterOpen] = useState(false);
  const [colFilters, setColFilters] = useState<ColumnFilterRow[]>([]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQs(qs), 250);
    return () => clearTimeout(t);
  }, [qs]);
  const [assigned, setAssigned] = useState(sp.get("assigned") || "");
  const [priority, setPriority] = useState("");
  const activeColFilters = colFilters.filter((f) => f.op === "empty" || f.op === "not_empty" || f.value.trim() !== "");
  const activeFiltersJson = activeColFilters.length ? JSON.stringify(activeColFilters) : "";
  const filterSig = `${src}|${stage}|${debouncedQs}|${sort}|${assigned}|${priority}|${selCategory}|${selSubCategory}|${activeFiltersJson}`;
  const [cursorState, setCursorState] = useState<{ sig: string; list: string[] }>({ sig: filterSig, list: [""] });
  const [knownTotal, setKnownTotal] = useState(0);
  const activeCursors = cursorState.sig === filterSig ? cursorState.list : [""];
  const activePage = cursorState.sig === filterSig ? page : 0;
  const useCursor = sort === "created_desc" && activePage > 0 && Boolean(activeCursors[activePage]);

  const query = new URLSearchParams({
    sort,
    page: useCursor ? "0" : String(activePage),
    limit: "25",
    ...(useCursor ? { cursor: activeCursors[activePage] } : {}),
    ...(debouncedQs && { q: debouncedQs }),
    ...(stage && { stage }),
    ...(assigned && { assigned }),
    ...(priority && { priority }),
    ...(selCategory && { category: selCategory }),
    ...(selSubCategory && { sub_category: selSubCategory }),
    ...(activeFiltersJson && { filters: activeFiltersJson }),
    ...(src === "routed" ? { tab: "routed" } : src !== "all" ? { source: src } : {}),
  }).toString();

  const leads = useApi<any>("/leads?" + query);
  const counts = useApi<any>("/leads/counts");
  const catTree = useApi<any>("/leads/categories");
  const stages = useApi<any[]>("/settings/stages");
  const team = useApi<any>("/team");
  const openId = sp.get("lead");
  const detail = useApi<any>(openId ? "/leads/" + openId : null);
  const [assignTo, setAssignTo] = useState("");
  const [dups, setDups] = useState<any[]>([]);
  const [route, setRoute] = useState<any>({});

  useEffect(() => {
    setPage(0);
    setCursorState({ sig: filterSig, list: [""] });
  }, [filterSig]);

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

  const tabs = [
    { id: "all", label: `All ${counts.data?.total ?? ""}` },
    ...Object.entries(counts.data?.bySource || {}).map(([s, n]) => ({ id: s, label: `${SOURCE_LABEL[s] || s} ${n}` })),
    ...(counts.data?.routed ? [{ id: "routed", label: `Routed In ${counts.data.routed}` }] : []),
  ];

  const filterColumns: FilterColumnOption[] = [
    { key: "name", label: "Lead Name", type: "text" },
    { key: "phone", label: "Phone", type: "text" },
    { key: "email", label: "Email", type: "text" },
    { key: "stage", label: "Stage", type: "select", options: (stages.data || []).map((s: any) => ({ value: s.slug, label: s.label })) },
    { key: "score", label: "Score", type: "num" },
    {
      key: "source",
      label: "Source",
      type: "select",
      options: [
        { value: "facebook", label: "Meta / Facebook" },
        { value: "instagram", label: "Instagram" },
        { value: "whatsapp", label: "WhatsApp" },
        { value: "web_form", label: "Web Form" },
        { value: "inbound_call", label: "Inbound Call" },
        { value: "manual", label: "Manual" },
        { value: "csv", label: "CSV" },
      ],
    },
    { key: "campaign", label: "Campaign", type: "text" },
    { key: "ad_set", label: "Ad Set", type: "text" },
    { key: "category", label: "Department / Category", type: "text" },
    { key: "sub_category", label: "Sub-category", type: "text" },
    {
      key: "priority",
      label: "Priority",
      type: "select",
      options: ["low", "medium", "high", "urgent"].map((p) => ({ value: p, label: p })),
    },
    {
      key: "assigned_to",
      label: "Assigned Counselor",
      type: "select",
      options: (team.data?.data || []).map((u: any) => ({ value: u.id, label: u.full_name })),
    },
    { key: "city", label: "City", type: "text" },
    { key: "state", label: "State", type: "text" },
    { key: "board", label: "Board", type: "text" },
    { key: "class_grade", label: "Class / Grade", type: "text" },
    { key: "created_at", label: "Created Date", type: "date" },
    { key: "last_activity_at", label: "Last Activity Date", type: "date" },
  ];

  const act = async (fn: () => Promise<any>, ok = "") => {
    setErr("");
    try {
      await fn();
      setMsg(ok);
      leads.reload();
      counts.reload();
      catTree.reload();
      detail.reload();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const categoriesList: any[] = catTree.data?.categories || [];
  const activeCategoryObj = selCategory ? categoriesList.find((c) => c.category === selCategory) : null;
  const showDrilldownCards = viewMode === "categories" && (!selCategory || (selCategory !== "__uncategorized__" && !selSubCategory));

  return (
    <>
      <PageHeader
        title="Leads"
        sub={`${(leads.data?.total ?? 0).toLocaleString()} total leads`}
        actions={
          <>
            <button className="btn btn-ghost" onClick={() => setModal("assign")}>
              <UserPlus size={14} />Assign All
            </button>
            <button className="btn btn-ghost" onClick={() => setModal("route")}>
              <Route size={14} />Route Campaign
            </button>
            <Link href="/messages" className="btn btn-ghost">
              <MessageSquare size={14} />Messages
            </Link>
            <button className="btn btn-brand" onClick={() => setModal("add")}>
              <Plus size={14} />Add Lead
            </button>
            <button className="btn btn-ghost" onClick={() => setModal("import")}>
              <Upload size={14} />Import
            </button>
            <button
              className="btn btn-ghost"
              onClick={async () => {
                const r = await api("/leads/recompute-scores", { method: "POST" });
                setMsg(`Scored ${r.updated} leads`);
                leads.reload();
              }}
            >
              <Sparkles size={14} />Score Leads
            </button>
            <button
              className="btn btn-ghost"
              onClick={async () => {
                setDups(await api("/leads/duplicates"));
                setModal("dup");
              }}
            >
              <Copy size={14} />Duplicates
            </button>
            <button className="btn btn-ghost" onClick={() => download("/leads/export?" + query, "leads.csv")}>
              <Download size={14} />Export
            </button>
          </>
        }
      />

      <ErrorBox msg={err} />
      {msg && <p className="mb-3 text-sm text-emerald-700 dark:text-emerald-400">{msg}</p>}

      {/* View Mode Switcher + Source Tabs */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-full border border-border bg-card p-1 shadow-xs">
          <button
            type="button"
            onClick={() => {
              setViewMode("list");
              setSelCategory(null);
              setSelSubCategory(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
              viewMode === "list" ? "bg-foreground text-card shadow-xs" : "text-muted hover:text-foreground"
            }`}
          >
            <LayoutList size={13} /> List View
          </button>
          <button
            type="button"
            onClick={() => setViewMode("categories")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
              viewMode === "categories" ? "bg-foreground text-card shadow-xs" : "text-muted hover:text-foreground"
            }`}
          >
            <Folder size={13} /> Categories
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === "categories" && (
            <button type="button" onClick={() => setModal("new_category")} className="btn btn-ghost min-h-[34px] text-xs">
              <Plus size={13} /> New Category / Sub-category
            </button>
          )}
        </div>
      </div>

      {/* Category -> Sub-category Drilldown View */}
      {viewMode === "categories" && (
        <div className="mb-4 space-y-3">
          {/* Breadcrumb navigation */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setSelCategory(null);
                setSelSubCategory(null);
              }}
              className={`rounded-lg px-2 py-1 font-semibold transition ${
                !selCategory ? "bg-foreground text-card" : "text-muted hover:bg-subtle hover:text-foreground"
              }`}
            >
              All Departments
            </button>
            {selCategory && (
              <>
                <ChevronRight size={13} className="text-muted" />
                <button
                  type="button"
                  onClick={() => setSelSubCategory(null)}
                  className={`rounded-lg px-2 py-1 font-semibold transition ${
                    !selSubCategory ? "bg-foreground text-card" : "text-muted hover:bg-subtle hover:text-foreground"
                  }`}
                >
                  {selCategory === "__uncategorized__" ? "Uncategorized" : selCategory}
                </button>
              </>
            )}
            {selSubCategory && (
              <>
                <ChevronRight size={13} className="text-muted" />
                <span className="rounded-lg bg-foreground px-2 py-1 font-semibold text-card">
                  {selSubCategory === "__general__" ? "General" : selSubCategory}
                </span>
              </>
            )}
            {selCategory && (
              <button
                type="button"
                onClick={() => {
                  if (selSubCategory) setSelSubCategory(null);
                  else setSelCategory(null);
                }}
                className="ml-auto inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium hover:bg-subtle"
              >
                <ArrowLeft size={12} /> Back
              </button>
            )}
          </div>

          {/* Level 1: Department Categories */}
          {!selCategory && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {categoriesList.map((cat, idx) => {
                const col = cat.color || CAT_COLORS[idx % CAT_COLORS.length];
                return (
                  <button
                    key={cat.category}
                    type="button"
                    onClick={() => {
                      setSelCategory(cat.category);
                      setSelSubCategory(null);
                    }}
                    className="bento bento-interactive group flex flex-col justify-between p-5 text-left"
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <span
                        className="grid h-11 w-11 place-items-center rounded-2xl transition-transform group-hover:scale-105"
                        style={{ backgroundColor: `${col}18`, color: col }}
                      >
                        <Folder size={20} />
                      </span>
                      <span className="rounded-full bg-subtle px-2.5 py-1 text-xs font-semibold text-foreground">
                        {(cat.total_leads ?? 0).toLocaleString()} Leads
                      </span>
                    </div>
                    <div className="mt-4">
                      <h3 className="text-base font-bold text-foreground">{cat.category}</h3>
                      <p className="mt-0.5 text-xs text-muted">
                        {cat.sub_categories?.length
                          ? `${cat.sub_categories.length} sub-categories · Click to view subcategories`
                          : "Click to view subcategories"}
                      </p>
                    </div>
                  </button>
                );
              })}

              {(catTree.data?.uncategorized_leads ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelCategory("__uncategorized__");
                    setSelSubCategory(null);
                  }}
                  className="bento bento-interactive group flex flex-col justify-between p-5 text-left"
                >
                  <div className="flex w-full items-start justify-between gap-2">
                    <span className="grid h-11 w-11 place-items-center rounded-2xl bg-subtle text-muted">
                      <FolderOpen size={20} />
                    </span>
                    <span className="rounded-full bg-subtle px-2.5 py-1 text-xs font-semibold text-muted">
                      {catTree.data.uncategorized_leads.toLocaleString()} Leads
                    </span>
                  </div>
                  <div className="mt-4">
                    <h3 className="text-base font-bold text-foreground">Uncategorized</h3>
                    <p className="mt-0.5 text-xs text-muted">Leads without a department assigned yet</p>
                  </div>
                </button>
              )}

              {categoriesList.length === 0 && (catTree.data?.uncategorized_leads ?? 0) === 0 && (
                <div className="bento col-span-full p-8 text-center">
                  <p className="text-sm font-medium">No departments configured yet</p>
                  <p className="mt-1 text-xs text-muted">Click &ldquo;New Category / Sub-category&rdquo; above to organize leads by department.</p>
                </div>
              )}
            </div>
          )}

          {/* Level 2: Sub-categories inside selected Department */}
          {selCategory && selCategory !== "__uncategorized__" && !selSubCategory && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(activeCategoryObj?.sub_categories || []).map((sc: any, idx: number) => {
                const col = activeCategoryObj?.color || CAT_COLORS[idx % CAT_COLORS.length];
                const label = sc.sub_category === "__general__" ? "General (No Sub-category)" : sc.sub_category;
                return (
                  <button
                    key={sc.sub_category}
                    type="button"
                    onClick={() => setSelSubCategory(sc.sub_category)}
                    className="bento bento-interactive group flex flex-col justify-between p-5 text-left"
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <span
                        className="grid h-10 w-10 place-items-center rounded-xl transition-transform group-hover:scale-105"
                        style={{ backgroundColor: `${col}18`, color: col }}
                      >
                        <FolderOpen size={18} />
                      </span>
                      <span className="rounded-full bg-subtle px-2.5 py-1 text-xs font-semibold text-foreground">
                        {(sc.leads ?? 0).toLocaleString()} Leads
                      </span>
                    </div>
                    <div className="mt-4">
                      <h4 className="text-sm font-bold text-foreground">{label}</h4>
                      <p className="mt-0.5 text-xs text-muted">Click to open leads in {label}</p>
                    </div>
                  </button>
                );
              })}

              {(activeCategoryObj?.sub_categories || []).length === 0 && (
                <div className="bento col-span-full flex flex-col items-center gap-2 p-8 text-center">
                  <p className="text-sm font-medium">No sub-categories yet in {selCategory}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setCatForm({ category: selCategory, sub_category: "", color: activeCategoryObj?.color || "#3b82f6" });
                      setModal("new_category");
                    }}
                    className="btn btn-brand text-xs"
                  >
                    <Plus size={13} /> Add Sub-category
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!showDrilldownCards && (
        <>
          <Tabs tabs={tabs} value={src} onChange={setSrc} />

          {/* Single-line quick filters + Frappe-style compact column filter toggle */}
          <div className="mb-3 space-y-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-12">
              <input
                className="input h-9 !py-1.5 text-xs sm:col-span-2 lg:col-span-4"
                placeholder="Search by name, phone, email, campaign..."
                value={qs}
                onChange={(e) => setQs(e.target.value)}
              />
              <select
                className="input h-9 !py-1.5 text-xs lg:col-span-2"
                value={stage}
                onChange={(e) => setStage(e.target.value)}
              >
                <option value="">All stages</option>
                {stages.data?.map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.label}
                  </option>
                ))}
              </select>
              <select
                className="input h-9 !py-1.5 text-xs lg:col-span-2"
                value={assigned}
                onChange={(e) => setAssigned(e.target.value)}
              >
                <option value="">Anyone</option>
                <option value="unassigned">Unassigned</option>
                {team.data?.data?.map((u: any) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </select>
              <select
                className="input h-9 !py-1.5 text-xs lg:col-span-2"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                <option value="">Any priority</option>
                {["low", "medium", "high", "urgent"].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              <select
                className="input h-9 !py-1.5 text-xs lg:col-span-2"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label="Sort leads"
              >
                {SORTS.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            <FilterBuilder
              columns={filterColumns}
              filters={colFilters}
              onChange={setColFilters}
              open={filterOpen}
              onToggleOpen={() => setFilterOpen((o) => !o)}
            />
          </div>

          <Table
            loading={leads.loading}
            cols={["Created", "Lead", "Stage", "Score", "Age", "Source", "Campaign", "Priority", "Assigned", "Activity"]}
            empty="No leads match. Add a lead, import a CSV, or connect Meta / WhatsApp / Instagram to start receiving them."
            onRow={(i) => router.push("/leads?lead=" + leads.data.data[i].id)}
            rows={(leads.data?.data || []).map((l: any) => [
              <span key="c" className="whitespace-nowrap text-xs text-muted">{ago(l.created_at)}</span>,
              <div key="n" className="flex items-start gap-2 py-0.5">
                <span
                  className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white"
                  style={{ backgroundColor: leadCol(l.name) }}
                >
                  {leadInitials(l.name)}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1">
                    <b className="text-[12.5px] font-semibold text-foreground">{l.name || "NO NAME"}</b>
                    {l.category && (
                      <span className="rounded-full bg-indigo-50 px-1.5 py-0.2 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300">
                        {l.category}{l.sub_category ? ` · ${l.sub_category}` : ""}
                      </span>
                    )}
                    {Array.isArray(l.tags) &&
                      l.tags.slice(0, 2).map((t: string) => (
                        <span key={t} className="rounded-md bg-foreground px-1.5 py-0.2 text-[10px] font-semibold text-card">
                          {t}
                        </span>
                      ))}
                  </div>
                  {(l.board || l.class_grade || l.city) && (
                    <div className="mt-0.5 text-[11px] text-muted">{[l.board, l.class_grade, l.city].filter(Boolean).join(" · ")}</div>
                  )}
                  <div className="mt-0.5 flex flex-wrap gap-x-2.5 gap-y-0.5 font-mono text-[10.5px] text-muted">
                    {l.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone size={10} />
                        {l.phone}
                      </span>
                    )}
                    {l.email && (
                      <span className="inline-flex items-center gap-1 break-all">
                        <Mail size={10} />
                        {l.email}
                      </span>
                    )}
                  </div>
                </div>
              </div>,
              <span
                key="s"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                style={{
                  color: l.stage_color,
                  borderColor: `${l.stage_color || "#71717a"}55`,
                  backgroundColor: `${l.stage_color || "#71717a"}14`,
                }}
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: l.stage_color || "#71717a" }} />
                {l.stage_label || l.stage}
              </span>,
              <span
                key="sc"
                className={`inline-block shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                  (l.score ?? 0) >= 70
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : (l.score ?? 0) >= 40
                    ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                    : "bg-subtle text-muted"
                }`}
              >
                {l.score ?? 0}
              </span>,
              <span key="a" className="whitespace-nowrap font-mono text-xs text-muted">{leadAgeDays(l.created_at)}</span>,
              <span key="src" className="inline-block shrink-0 whitespace-nowrap rounded-full bg-subtle px-2.5 py-0.5 text-[11px] font-medium text-foreground">
                {SOURCE_LABEL[l.source] || l.source}
              </span>,
              <span key="cmp" className="whitespace-nowrap text-xs font-medium text-foreground">
                {l.campaign ? (
                  <span className="inline-block shrink-0 whitespace-nowrap rounded-md bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                    {l.campaign}
                  </span>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </span>,
              <span
                key="pr"
                className={`inline-block shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                  PRIO_CLS[l.priority || "medium"] || PRIO_CLS.medium
                }`}
              >
                {l.priority || "medium"}
              </span>,
              l.assignee_name ? (
                <span key="asg" className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs">
                  <span
                    className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[9px] font-bold text-white"
                    style={{ backgroundColor: leadCol(l.assignee_name) }}
                  >
                    {leadInitials(l.assignee_name)}
                  </span>
                  <span className="max-w-24 truncate">{l.assignee_name}</span>
                </span>
              ) : (
                <span key="asg" className="whitespace-nowrap text-xs text-muted">—</span>
              ),
              <span key="la" className="whitespace-nowrap text-xs text-muted">{ago(l.last_activity_at)}</span>,
            ])}
          />
          <Pager page={page} total={leads.data?.total ?? knownTotal} per={25} set={setPage} />
        </>
      )}

      {openId && detail.data && (
        <LeadDetailsDrawer
          lead={detail.data}
          stages={stages.data || []}
          team={team.data?.data || []}
          onClose={() => router.push("/leads")}
          onRefresh={() => {
            leads.reload();
            counts.reload();
            catTree.reload();
            detail.reload();
          }}
          onNotify={(m) => setMsg(m)}
          onError={(e) => setErr(e)}
        />
      )}

      <AddLead
        open={modal === "add"}
        onClose={() => setModal("")}
        onDone={() => {
          leads.reload();
          counts.reload();
          catTree.reload();
        }}
      />

      <Modal open={modal === "new_category"} onClose={() => setModal("")} title="Add Department Category / Sub-category">
        <Field label="Department / Category name *">
          <input
            className="input"
            placeholder="e.g. Global Visa, Holidays"
            value={catForm.category}
            onChange={(e) => setCatForm({ ...catForm, category: e.target.value })}
          />
        </Field>
        <Field label="Sub-category (optional)">
          <input
            className="input"
            placeholder="e.g. Tourist Visa, Work Permit"
            value={catForm.sub_category}
            onChange={(e) => setCatForm({ ...catForm, sub_category: e.target.value })}
          />
        </Field>
        <Field label="Accent color">
          <input
            type="color"
            className="h-9 w-20 cursor-pointer rounded-lg border border-border bg-card p-1"
            value={catForm.color}
            onChange={(e) => setCatForm({ ...catForm, color: e.target.value })}
          />
        </Field>
        <button
          className="btn btn-brand"
          disabled={!catForm.category.trim()}
          onClick={() =>
            act(async () => {
              await api("/settings/lead-categories", { method: "POST", body: catForm });
              setCatForm({ category: "", sub_category: "", color: "#3b82f6" });
              setModal("");
            }, "Category saved")
          }
        >
          Save Category
        </button>
      </Modal>

      <Modal open={modal === "import"} onClose={() => setModal("")} title="Import Leads (CSV)">
        <p className="mb-3 text-sm text-muted">
          Columns: name, phone, email, campaign, category, sub_category, city, state, board, class_grade. Duplicate phone numbers are skipped.
        </p>
        <button type="button" onClick={downloadSampleCsv} className="btn btn-ghost mb-3">
          <Download size={14} />Download sample CSV template
        </button>
        <input
          type="file"
          className="block text-sm"
          accept=".csv"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            await act(async () => {
              const r = await api("/leads/import", { method: "POST", body: { rows: csvRows(await f.text()), source: "csv" } });
              setMsg(`Imported ${r.imported}, skipped ${r.skipped}`);
            });
            setModal("");
          }}
        />
      </Modal>

      <Modal open={modal === "dup"} onClose={() => setModal("")} title="Duplicate leads" wide>
        {dups.length ? (
          dups.map((g) => (
            <div key={g.phone} className="mb-3 rounded-xl border border-border p-3 text-sm">
              <b className="font-mono">{g.phone}</b> · {g.n} leads
              {g.leads.map((l: any) => (
                <div key={l.id} className="flex justify-between py-1">
                  <span>
                    {l.name} · {l.stage}
                  </span>
                  <button
                    className="text-brand"
                    onClick={() =>
                      act(async () => {
                        await api("/leads/duplicates/merge", {
                          method: "POST",
                          body: { primary: l.id, duplicates: g.leads.filter((x: any) => x.id !== l.id).map((x: any) => x.id) },
                        });
                        setDups(await api("/leads/duplicates"));
                      }, "Merged")
                    }
                  >
                    Keep this
                  </button>
                </div>
              ))}
            </div>
          ))
        ) : (
          <p className="text-sm text-muted">No duplicates found.</p>
        )}
      </Modal>

      <Modal open={modal === "assign"} onClose={() => setModal("")} title="Assign all filtered leads">
        <Field label="Agent">
          <select className="input" value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
            <option value="">Select…</option>
            {team.data?.data?.map((u: any) => (
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
            ))}
          </select>
        </Field>
        <button
          className="btn btn-brand"
          disabled={!assignTo}
          onClick={() =>
            act(async () => {
              const r = await api("/leads/bulk-assign", {
                method: "POST",
                body: { filter: Object.fromEntries(new URLSearchParams(query)), assigned_to: assignTo },
              });
              setMsg(`Assigned ${r.updated} leads`);
              setModal("");
            })
          }
        >
          Assign {leads.data?.total ?? 0} leads
        </button>
      </Modal>

      <Modal open={modal === "route"} onClose={() => setModal("")} title="Route campaign to another workspace">
        <Field label="Campaign name (exact)">
          <input className="input" placeholder="Exact campaign name" onChange={(e) => setRoute({ ...route, campaign: e.target.value })} />
        </Field>
        <Field label="Target workspace admin email">
          <input className="input" placeholder="admin@company.com" onChange={(e) => setRoute({ ...route, email: e.target.value })} />
        </Field>
        <Field label="Target admin password">
          <PasswordInput placeholder="Target admin password" onChange={(e) => setRoute({ ...route, password: e.target.value })} />
        </Field>
        <button
          className="btn btn-brand"
          onClick={() =>
            act(async () => {
              const r = await api("/leads/route-campaign", { method: "POST", body: route });
              setMsg(`Moved ${r.moved} leads`);
              setModal("");
            })
          }
        >
          Route
        </button>
      </Modal>
    </>
  );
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
