"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { GripVertical, LayoutGrid, Columns3, Plus, Search } from "lucide-react";
import { PageHeader, Loading, ErrorBox } from "@/components/ui";
import { useApi, api } from "@/lib/api";
import { playSound } from "@/lib/sound";
const AddLead = dynamic(() => import("@/components/AddLead"), { ssr: false });
const LeadDetailsDrawer = dynamic(() => import("@/components/LeadDetailsDrawer"), { ssr: false });

type DragPayload =
  | { kind: "lead"; id: string; fromSlug: string }
  | { kind: "stage"; slug: string }
  | null;

export default function Pipeline() {
  const [q, setQ] = useState("");
  const [add, setAdd] = useState(false);
  const [view, setView] = useState<"grid" | "board">("grid");
  const [dragItem, setDragItem] = useState<DragPayload>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [openLeadId, setOpenLeadId] = useState<string | null>(null);
  const [stages, setStages] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  const { data, reload } = useApi<any>(
    "/pipeline?per=50" + (q ? "&q=" + encodeURIComponent(q) : "")
  );
  const team = useApi<any>("/team");
  const detail = useApi<any>(openLeadId ? "/leads/" + openLeadId : null);

  useEffect(() => {
    if (data?.stages) {
      setStages(data.stages);
      setTotal(data.total || 0);
    }
  }, [data]);

  const moveLeadToStage = async (leadId: string, fromSlug: string, toSlug: string) => {
    if (!leadId || fromSlug === toSlug) return;
    setErr("");
    const prevStages = stages;
    let movedCard: any = null;

    const nextStages = stages.map((st) => {
      if (st.slug === fromSlug) {
        const found = (st.cards || []).find((c: any) => c.id === leadId);
        if (found) movedCard = { ...found, stage: toSlug };
        return {
          ...st,
          count: Math.max(0, (st.count || 0) - (found ? 1 : 0)),
          cards: (st.cards || []).filter((c: any) => c.id !== leadId),
        };
      }
      return st;
    });

    if (movedCard) {
      setStages(
        nextStages.map((st) =>
          st.slug === toSlug
            ? {
                ...st,
                count: (st.count || 0) + 1,
                cards: [movedCard, ...(st.cards || [])],
              }
            : st
        )
      );
    }

    try {
      await api("/leads/" + leadId, { method: "PATCH", body: { stage: toSlug } });
      playSound("save");
      reload();
      if (openLeadId === leadId) detail.reload();
    } catch (e: any) {
      setStages(prevStages);
      setErr(e?.message || "Failed to move lead");
    }
  };

  const reorderStageTables = async (fromSlug: string, toSlug: string) => {
    if (!fromSlug || !toSlug || fromSlug === toSlug) return;
    const fromIdx = stages.findIndex((s) => s.slug === fromSlug);
    const toIdx = stages.findIndex((s) => s.slug === toSlug);
    if (fromIdx < 0 || toIdx < 0) return;

    const prevStages = stages;
    const next = [...stages];
    const [picked] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, picked);
    setStages(next);

    try {
      await api("/settings/stages", {
        method: "PUT",
        body: {
          stages: next.map((s) => ({
            slug: s.slug,
            label: s.label,
            color: s.color,
            is_default: !!s.is_default,
            is_won: !!s.is_won,
            is_lost: !!s.is_lost,
          })),
        },
      });
      playSound("save");
      reload();
    } catch (e: any) {
      setStages(prevStages);
      setErr(e?.message || "Only admins can persist column order");
    }
  };

  const handleDropOnStage = async (e: React.DragEvent, targetSlug: string) => {
    e.preventDefault();
    setOverStage(null);

    let payload = dragItem;
    if (!payload) {
      try {
        const raw = e.dataTransfer.getData("application/json") || e.dataTransfer.getData("text/plain");
        if (raw) payload = JSON.parse(raw);
      } catch {
        // ignore invalid drop payload
      }
    }
    setDragItem(null);

    if (!payload) return;
    if (payload.kind === "lead") {
      await moveLeadToStage(payload.id, payload.fromSlug, targetSlug);
    } else if (payload.kind === "stage") {
      await reorderStageTables(payload.slug, targetSlug);
    }
  };

  if (!data) return <Loading />;

  return (
    <div className="space-y-4 pb-6">
      <PageHeader
        title="Pipeline"
        sub={`${total.toLocaleString()} leads · ${stages.length} stages`}
        actions={
          <div className="toolbar-custom flex w-full flex-wrap items-center gap-2.5 lg:w-auto lg:justify-end">
            <div className="relative flex h-9 min-w-[200px] flex-1 items-center rounded-full border border-border bg-card px-3 shadow-xs focus-within:border-focus-ring focus-within:ring-2 focus-within:ring-focus-ring/20 sm:w-64 sm:flex-none">
              <Search size={14} className="mr-2 shrink-0 text-muted" />
              <input
                className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted"
                placeholder="Search leads in pipeline…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>

            <div className="inline-flex h-9 shrink-0 items-center gap-0.5 rounded-full border border-border bg-subtle/80 p-1 shadow-xs">
              <button
                type="button"
                onClick={() => {
                  playSound("tab");
                  setView("grid");
                }}
                className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all ${
                  view === "grid"
                    ? "bg-card text-foreground shadow-xs ring-1 ring-black/5 dark:bg-zinc-800 dark:ring-white/10"
                    : "text-muted hover:text-foreground"
                }`}
                title="5-column Grid view"
              >
                <LayoutGrid size={13} />
                <span>Grid</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  playSound("tab");
                  setView("board");
                }}
                className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all ${
                  view === "board"
                    ? "bg-card text-foreground shadow-xs ring-1 ring-black/5 dark:bg-zinc-800 dark:ring-white/10"
                    : "text-muted hover:text-foreground"
                }`}
                title="Horizontal Board Row view"
              >
                <Columns3 size={13} />
                <span>Row</span>
              </button>
            </div>

            <button
              type="button"
              className="btn btn-brand h-9 shrink-0 px-4 text-xs"
              onClick={() => {
                playSound("click");
                setAdd(true);
              }}
            >
              <Plus size={14} />
              <span>Add Lead</span>
            </button>
          </div>
        }
      />

      <ErrorBox msg={err} />
      {msg && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{msg}</p>}

      <div
        className={
          view === "grid"
            ? "grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
            : "flex snap-x snap-mandatory gap-3.5 overflow-x-auto pb-4 sm:snap-none"
        }
      >
        {stages.map((s: any) => {
          const isDropTarget = overStage === s.slug;
          const isBeingDraggedStage = dragItem?.kind === "stage" && dragItem.slug === s.slug;

          return (
            <div
              key={s.slug}
              onDragOver={(e) => {
                e.preventDefault();
                if (overStage !== s.slug) setOverStage(s.slug);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setOverStage((cur) => (cur === s.slug ? null : cur));
                }
              }}
              onDrop={(e) => handleDropOnStage(e, s.slug)}
              className={`bento flex flex-col overflow-hidden transition-all ${
                view === "grid" ? "h-[485px]" : "h-[calc(100dvh-14rem)] min-h-[420px] w-[80vw] shrink-0 snap-start sm:w-64"
              } ${
                isDropTarget
                  ? "border-blue-500 ring-2 ring-blue-500/35 shadow-lg"
                  : ""
              } ${isBeingDraggedStage ? "opacity-55 scale-[0.98]" : ""}`}
            >
              {/* Colored Stage Header (Draggable to reorder stage tables) */}
              <div
                draggable
                onDragStart={(e) => {
                  const p: DragPayload = { kind: "stage", slug: s.slug };
                  setDragItem(p);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("application/json", JSON.stringify(p));
                  e.dataTransfer.setData("text/plain", JSON.stringify(p));
                }}
                onDragEnd={() => {
                  setDragItem(null);
                  setOverStage(null);
                }}
                style={{ backgroundColor: `${s.color || "#71717a"}18` }}
                className="flex shrink-0 cursor-grab items-center gap-2 border-b border-border/70 px-3 py-2.5 active:cursor-grabbing"
                title="Drag header to reorder table · Drop lead cards here"
              >
                <GripVertical size={13} className="shrink-0 text-muted/70" />
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: s.color || "#71717a" }}
                />
                <span className="truncate text-[13px] font-semibold text-foreground">{s.label}</span>
                <span className="ml-auto rounded-full border border-border/60 bg-card/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-muted">
                  {s.count}
                </span>
              </div>

              {/* Scrollable Draggable Lead Cards */}
              <div className="flex-1 space-y-1.5 overflow-y-auto p-2">
                {(s.cards || []).map((l: any) => {
                  const isDraggingCard = dragItem?.kind === "lead" && dragItem.id === l.id;
                  const alertStripe =
                    l.priority === "urgent" || s.slug === "missed_call" || l.name === "No inbound";

                  return (
                    <div
                      key={l.id}
                      draggable
                      onDragStart={(e) => {
                        e.stopPropagation();
                        const p: DragPayload = { kind: "lead", id: l.id, fromSlug: s.slug };
                        setDragItem(p);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("application/json", JSON.stringify(p));
                        e.dataTransfer.setData("text/plain", JSON.stringify(p));
                      }}
                      onDragEnd={() => {
                        setDragItem(null);
                        setOverStage(null);
                      }}
                      onClick={() => {
                        playSound("click");
                        setOpenLeadId(l.id);
                      }}
                      className={`group cursor-grab rounded-xl border border-border bg-card px-2.5 py-2 text-left transition-all hover:border-foreground/30 hover:shadow-xs active:cursor-grabbing ${
                        alertStripe ? "border-l-2 border-l-red-500" : ""
                      } ${isDraggingCard ? "opacity-45 ring-2 ring-blue-500/40" : ""}`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <p className="truncate text-[12.5px] font-semibold leading-snug text-foreground group-hover:text-brand">
                          {l.name || "NO NAME"}
                        </p>
                        <GripVertical
                          size={12}
                          className="mt-0.5 shrink-0 text-muted/40 opacity-0 transition group-hover:opacity-100"
                        />
                      </div>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{l.phone || "No phone"}</p>

                      {/* Mobile touch move fallback */}
                      <div onClick={(e) => e.stopPropagation()} className="mt-1.5 md:hidden">
                        <select
                          aria-label={`Move ${l.name || l.phone} to stage`}
                          value={s.slug}
                          onChange={(e) => moveLeadToStage(l.id, s.slug, e.target.value)}
                          className="w-full rounded-lg border border-border bg-subtle px-2 py-1 text-[11px] text-muted outline-none focus:border-brand"
                        >
                          {stages.map((st: any) => (
                            <option key={st.slug} value={st.slug}>
                              Move → {st.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}

                {s.count > (s.cards || []).length && (
                  <Link
                    href={`/leads?stage=${encodeURIComponent(s.slug)}`}
                    className="btn btn-ghost mt-1 w-full justify-center !min-h-[30px] !py-1 text-[11px]"
                  >
                    +{(s.count - (s.cards || []).length).toLocaleString()} more · View all
                  </Link>
                )}

                {!(s.cards || []).length && (
                  <div
                    className={`flex h-24 items-center justify-center rounded-xl border border-dashed text-xs transition ${
                      isDropTarget
                        ? "border-blue-500 bg-blue-50/40 font-medium text-blue-600 dark:bg-blue-950/30 dark:text-blue-300"
                        : "border-border/70 text-muted"
                    }`}
                  >
                    {isDropTarget ? "Drop lead here" : "No leads in stage"}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <AddLead open={add} onClose={() => setAdd(false)} onDone={reload} />

      {openLeadId && detail.data && (
        <LeadDetailsDrawer
          lead={detail.data}
          stages={stages}
          team={team.data?.data || []}
          onClose={() => setOpenLeadId(null)}
          onRefresh={() => {
            reload();
            detail.reload();
          }}
          onNotify={(m) => setMsg(m)}
          onError={(e) => setErr(e)}
        />
      )}
    </div>
  );
}
