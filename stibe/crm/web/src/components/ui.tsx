"use client";
import { CSSProperties, Fragment, InputHTMLAttributes, ReactNode, isValidElement, useEffect, useState } from "react";
import { ArrowUpRight, Eye, EyeOff, X } from "lucide-react";
import { playSound } from "@/lib/sound";

function flattenActionNodes(node: ReactNode): ReactNode[] {
  const out: ReactNode[] = [];
  const walk = (n: ReactNode) => {
    if (n === null || n === undefined || typeof n === "boolean") return;
    if (Array.isArray(n)) {
      n.forEach(walk);
      return;
    }
    if (isValidElement(n) && n.type === Fragment) {
      walk((n.props as any).children);
      return;
    }
    if (isValidElement(n) && n.type === "div" && typeof (n.props as any).className === "string") {
      const cls = (n.props as any).className;
      // Only unwrap pure wrapper flex containers; keep segmented toggles, bordered pills, and input wrappers intact
      if (/\bflex\b/.test(cls) && !cls.includes("inline-flex") && !cls.includes("border") && !cls.includes("relative")) {
        walk((n.props as any).children);
        return;
      }
    }
    out.push(n);
  };
  walk(node);
  return out;
}

export const PageHeader = ({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) => {
  const isCustomToolbar =
    isValidElement(actions) &&
    actions.type === "div" &&
    typeof (actions.props as any)?.className === "string" &&
    (actions.props as any).className.includes("toolbar-custom");
  const items = !isCustomToolbar && actions ? flattenActionNodes(actions) : [];
  const splitRows = items.length > 4;
  const half = splitRows ? Math.ceil(items.length / 2) : items.length;
  const row1 = items.slice(0, half);
  const row2 = splitRows ? items.slice(half) : [];
  const rowCls = (n: number) =>
    `grid gap-2 ${n <= 1 ? "grid-cols-1" : n === 2 ? "grid-cols-2" : n === 3 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-4"} [&>*]:min-h-[36px] [&>*]:justify-center [&>*]:whitespace-nowrap [&>*]:text-center`;
  return (
    <div className="animate-bento-reveal mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">{title}</h1>
        {sub && <p className="mt-0.5 text-xs text-muted sm:text-sm">{sub}</p>}
      </div>
      {isCustomToolbar ? (
        actions
      ) : items.length > 0 ? (
        <div className="flex flex-col gap-2">
          <div className={rowCls(row1.length)}>{row1}</div>
          {row2.length > 0 && <div className={rowCls(row2.length)}>{row2}</div>}
        </div>
      ) : null}
    </div>
  );
};

export const Card = ({ title, children, className = "", idx = 1 }: { title?: string; children: ReactNode; className?: string; idx?: number }) => (
  <section
    style={{ "--stagger-idx": idx } as CSSProperties}
    className={`bento bento-interactive animate-bento-reveal p-4 sm:p-5 ${className}`}
  >
    {title && <h3 className="mb-3 text-sm font-semibold">{title}</h3>}
    {children}
  </section>
);

export const Kpi = ({
  label,
  value,
  hint,
  pill,
  icon,
  iconClass = "bg-subtle text-foreground",
  cardHoverClass = "",
  arrowHoverClass = "group-hover:border-primary group-hover:bg-primary group-hover:text-primary-fg",
  dark,
  arrow = false,
  idx = 0,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  pill?: ReactNode;
  icon?: ReactNode;
  iconClass?: string;
  cardHoverClass?: string;
  arrowHoverClass?: string;
  dark?: boolean;
  arrow?: boolean;
  idx?: number;
}) => (
  <div
    style={{ "--stagger-idx": idx } as CSSProperties}
    className={`bento animate-bento-reveal group relative flex h-full flex-col justify-between overflow-hidden p-4 ${
      dark ? "texture-dark !border-transparent" : `bento-interactive ${cardHoverClass}`
    }`}
  >
    {/* Subtle concentric watermark rings in bottom-right */}
    <svg
      aria-hidden="true"
      viewBox="0 0 260 170"
      className={`pointer-events-none absolute -right-6 -bottom-6 h-36 w-52 transition-transform duration-300 group-hover:scale-105 ${
        dark ? "opacity-[0.22]" : "opacity-[0.06] text-foreground"
      }`}
      fill="none"
    >
      <circle cx="195" cy="122" r="98" stroke={dark ? "white" : "currentColor"} strokeWidth="1.2" />
      <circle cx="195" cy="122" r="68" stroke={dark ? "white" : "currentColor"} strokeWidth="1.2" strokeDasharray="4 4" />
      <circle cx="195" cy="122" r="38" stroke={dark ? "white" : "currentColor"} strokeWidth="1.2" />
      {dark && <circle cx="147" cy="74" r="3" fill="white" />}
    </svg>

    {(icon || arrow) && (
      <div className="relative z-10 mb-3 flex items-start justify-between gap-2">
        {icon ? (
          <span
            className={`kpi-icon inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
              dark ? "bg-white/15 text-white ring-1 ring-white/20 group-hover:bg-white group-hover:text-zinc-950" : iconClass
            }`}
          >
            {icon}
          </span>
        ) : (
          <span />
        )}
        {arrow && (
          <span
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all duration-150 ease-[var(--ease-out)] group-hover:scale-105 ${
              dark
                ? "bg-white text-zinc-950 shadow-sm"
                : `border border-border bg-card text-foreground ${arrowHoverClass}`
            }`}
          >
            <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-out)] group-hover:rotate-45" />
          </span>
        )}
      </div>
    )}

    <div className="relative z-10">
      <p className={`text-xs font-medium ${dark ? "text-white/75" : "text-muted"}`}>{label}</p>
      <p className="mt-1 font-mono text-2xl font-extrabold tracking-tight tabular-nums">{value}</p>
      {pill && <div className="mt-2">{pill}</div>}
      {hint && <p className={`mt-1.5 truncate text-[11px] font-medium ${dark ? "text-white/65" : "text-muted"}`}>{hint}</p>}
    </div>
  </div>
);

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, [onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-2 backdrop-blur-xs sm:items-center sm:p-4" onClick={onClose}>
      <div className={`bento animate-dialog max-h-[90dvh] w-full overflow-auto p-5 sm:p-6 ${wide ? "max-w-3xl" : "max-w-lg"}`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-xl text-muted transition-colors hover:bg-subtle hover:text-foreground">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="mb-3 block text-xs font-semibold text-muted">
    {label}
    <div className="mt-1 font-normal text-foreground">{children}</div>
  </label>
);

export function PasswordInput({
  className = "",
  wrapperClassName = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { wrapperClassName?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className={`relative ${wrapperClassName}`}>
      <input {...props} type={show ? "text" : "password"} className={`input pr-10 ${className}`} />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "Hide password" : "Show password"}
        title={show ? "Hide" : "Show"}
        className="absolute inset-y-0 right-1.5 my-auto grid h-7 w-7 cursor-pointer place-items-center rounded-lg text-muted transition-colors hover:bg-subtle hover:text-foreground"
      >
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
}

export const Tabs = ({ tabs, value, onChange }: { tabs: { id: string; label: string }[]; value: string; onChange: (v: string) => void }) => (
  <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
    {tabs.map((t) => (
      <button key={t.id} onClick={() => { playSound("tab"); onChange(t.id); }} className={`btn shrink-0 ${value === t.id ? "btn-primary" : "btn-ghost"}`}>
        {t.label}
      </button>
    ))}
  </div>
);

export const Empty = ({ text, cta }: { text: string; cta?: string }) => (
  <div className="py-10 text-center text-sm text-muted">
    {text}
    {cta && <p className="mt-1 font-semibold text-brand">{cta}</p>}
  </div>
);

export const Loading = () => <div className="py-10 text-center text-sm text-muted">Loading…</div>;

export const ErrorBox = ({ msg }: { msg: string }) =>
  msg ? <div className="mb-3 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{msg}</div> : null;

export const RANGES = [["today", "Today"], ["yesterday", "Yesterday"], ["7d", "7 Days"], ["month", "This Month"], ["30d", "30 Days"], ["90d", "90 Days"], ["all", "All Time"]] as const;

export function RangeBar({ value, onChange, options = ["today", "yesterday", "7d", "month", "30d"] }: { value: string; onChange: (v: string) => void; options?: string[] }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  return (
    <div className="mb-4 flex flex-wrap items-center gap-1.5">
      {RANGES.filter(([k]) => options.includes(k)).map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} className={`btn ${value === k ? "btn-primary" : "btn-ghost"}`}>
          {l}
        </button>
      ))}
      <div className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto">
        <input
          type="date"
          value={from}
          className="input min-w-0 flex-1 !px-2 text-xs sm:!w-36 sm:flex-none sm:!px-3"
          onChange={(e) => {
            const v = e.target.value;
            setFrom(v);
            if (v) onChange(to ? `from=${v}&to=${to}` : "from=" + v);
          }}
          aria-label="From"
        />
        <span className="shrink-0 text-muted">→</span>
        <input
          type="date"
          value={to}
          className="input min-w-0 flex-1 !px-2 text-xs sm:!w-36 sm:flex-none sm:!px-3"
          onChange={(e) => {
            const v = e.target.value;
            setTo(v);
            if (from && v) onChange(`from=${from}&to=${v}`);
          }}
          aria-label="To"
        />
      </div>
    </div>
  );
}

export const rq = (r: string) => (r.startsWith("from=") ? r : "range=" + r);

export function Table({
  cols,
  rows,
  empty = "Nothing here yet.",
  onRow,
  loading = false,
  serverPaginated = false,
  pageKey,
}: {
  cols: string[];
  rows: ReactNode[][];
  empty?: string;
  onRow?: (i: number) => void;
  loading?: boolean;
  serverPaginated?: boolean;
  pageKey?: number | string;
}) {
  const [clientPage, setClientPage] = useState(0);
  const per = 15;
  const maxPage = Math.max(0, Math.ceil(rows.length / per) - 1);
  const safeClientPage = Math.min(clientPage, maxPage);
  const visibleRows = !serverPaginated && rows.length > per ? rows.slice(safeClientPage * per, (safeClientPage + 1) * per) : rows;
  const springKey = serverPaginated ? (pageKey ?? rows.length) : safeClientPage;

  useEffect(() => {
    if (clientPage > maxPage) setClientPage(0);
  }, [clientPage, maxPage]);

  return (
    <div className="space-y-2.5">
      <div className="bento animate-bento-reveal w-full overflow-hidden">
        {/* Desktop / Tablet: responsive wrapped table fitting 100% of container without horizontal scroll */}
        <table className="hidden w-full table-auto border-collapse md:table">
          <thead>
            <tr>{cols.map((c, idx) => <th key={`${c}-${idx}`} className="th">{c}</th>)}</tr>
          </thead>
          <tbody key={springKey} className="animate-table-spring">
            {loading && !rows.length
              ? Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`sk-${i}`} className="border-b border-border/40">
                    {cols.map((c, j) => (
                      <td key={c + j} className="td">
                        <div className="h-4 w-24 animate-pulse rounded bg-subtle/80" />
                      </td>
                    ))}
                  </tr>
                ))
              : visibleRows.map((r, i) => {
                  const realIdx = !serverPaginated && rows.length > per ? safeClientPage * per + i : i;
                  return (
                    <tr
                      key={realIdx}
                      onClick={() => onRow?.(realIdx)}
                      className={`transition-colors duration-150 ${onRow ? "cursor-pointer hover:bg-subtle/90" : "hover:bg-subtle/40"}`}
                    >
                      {r.map((c, j) => <td key={j} className="td">{c}</td>)}
                    </tr>
                  );
                })}
          </tbody>
        </table>
        {/* Mobile: stacked card rows so zero horizontal scroll ever occurs */}
        <div key={`mob-${springKey}`} className="animate-table-spring divide-y divide-border md:hidden">
          {visibleRows.map((r, i) => {
            const realIdx = !serverPaginated && rows.length > per ? safeClientPage * per + i : i;
            return (
              <div
                key={realIdx}
                onClick={() => onRow?.(realIdx)}
                className={`space-y-1.5 p-3 text-xs ${onRow ? "cursor-pointer active:bg-subtle" : ""}`}
              >
                {r.map((c, j) => (
                  <div key={j} className="flex items-start justify-between gap-3">
                    <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-muted">{cols[j] || "Item"}</span>
                    <div className="min-w-0 text-right font-medium">{c}</div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>

        {!loading && !rows.length && <Empty text={empty} />}
      </div>

      {!serverPaginated && rows.length > per && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
          <span>{`${safeClientPage * per + 1}–${Math.min(rows.length, (safeClientPage + 1) * per)} of ${rows.length.toLocaleString()}`}</span>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!safeClientPage}
              onClick={() => {
                playSound("click");
                setClientPage((p) => Math.max(0, p - 1));
              }}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={(safeClientPage + 1) * per >= rows.length}
              onClick={() => {
                playSound("click");
                setClientPage((p) => p + 1);
              }}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export const Pager = ({ page, total, per = 15, set }: { page: number; total: number; per?: number; set: (n: number) => void }) => {
  if (total <= 15) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
      <span>{total ? `${page * per + 1}–${Math.min(total, (page + 1) * per)} of ${total.toLocaleString()}` : "0 results"}</span>
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost" disabled={!page} onClick={() => { playSound("click"); set(page - 1); }}>Previous</button>
        <button type="button" className="btn btn-ghost" disabled={(page + 1) * per >= total} onClick={() => { playSound("click"); set(page + 1); }}>Next</button>
      </div>
    </div>
  );
};
