"use client";
import { useState } from "react";
import { PageHeader, Tabs, Kpi, Table, Loading } from "@/components/ui";
import { useApi, api, fdate } from "@/lib/api";

export default function Db() {
  const [t, setT] = useState("overview");
  const o = useApi<any>(t === "overview" || t === "maintenance" ? "/database/overview" : null);
  const qy = useApi<any[]>(t === "queries" ? "/database/queries" : null);
  const sq = useApi<any>(t === "slow-queries" ? "/database/slow-queries" : null);
  const ix = useApi<any[]>(t === "indexes" ? "/database/indexes" : null);
  const [msg, setMsg] = useState("");
  const run = async (op: string, table?: string) => {
    setMsg("Running…");
    try {
      await api("/database/maintenance", { method: "POST", body: { op, table } });
      setMsg(`${op} ${table || "all"} done ✓`);
      o.reload();
    } catch (e: any) {
      setMsg("⚠ " + e.message);
    }
  };
  return (
    <>
      <PageHeader
        title="Database"
        sub="PostgreSQL administration"
        actions={
          <button
            className="btn btn-ghost"
            onClick={() => {
              o.reload();
              qy.reload();
              sq.reload();
              ix.reload();
            }}
          >
            Refresh
          </button>
        }
      />
      <Tabs
        value={t}
        onChange={setT}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "queries", label: "Queries" },
          { id: "slow-queries", label: "Slow Queries" },
          { id: "indexes", label: "Indexes" },
          { id: "maintenance", label: "Maintenance" },
        ]}
      />
      {t === "overview" &&
        (o.data ? (
          <>
            <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Kpi dark idx={0} label="Database size" value={o.data.size} />
              <Kpi idx={1} label="Tables" value={o.data.tables.length} />
              <Kpi idx={2} label="Connections" value={o.data.connections.total} hint={`${o.data.connections.active} active`} />
              <Kpi idx={3} label="PostgreSQL" value={o.data.version} />
            </div>
            <Table
              cols={["Table", "Rows", "Size", "Last autovacuum"]}
              rows={o.data.tables.map((x: any) => [x.name, x.rows.toLocaleString(), x.size, fdate(x.last_autovacuum)])}
            />
          </>
        ) : (
          <Loading />
        ))}
      {t === "queries" && (
        <Table
          cols={["PID", "State", "Running for", "Query"]}
          empty="No active queries."
          rows={(qy.data || []).map((x) => [
            x.pid,
            x.state,
            JSON.stringify(x.running_for).slice(0, 20),
            <code key="q" className="text-xs">{x.query}</code>,
          ])}
        />
      )}
      {t === "slow-queries" &&
        (!sq.data ? (
          <Loading />
        ) : !sq.data.enabled ? (
          <div className="bento p-5 text-sm">
            <p className="font-semibold">pg_stat_statements is not enabled on this database yet</p>
            <p className="mt-1 text-muted">{sq.data.message}</p>
            <pre className="mt-3 overflow-x-auto rounded-xl bg-subtle p-3 font-mono text-xs">
              CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
            </pre>
            <p className="mt-2 text-xs text-muted">
              Note on Neon: extension metrics reside in compute RAM and reset when the compute suspends to zero or restarts.
            </p>
          </div>
        ) : (
          <Table
            cols={["Calls", "Mean (ms)", "Total (ms)", "Max (ms)", "Rows", "Query"]}
            empty="No recorded statements yet."
            rows={(sq.data.queries || []).map((x: any) => [
              x.calls,
              x.mean_ms,
              x.total_ms,
              x.max_ms,
              x.rows,
              <code key="sq" className="block max-w-xl truncate text-xs" title={x.query}>{x.query}</code>,
            ])}
          />
        ))}
      {t === "indexes" && <Table cols={["Table", "Index", "Size", "Scans"]} rows={(ix.data || []).map((x) => [x.tbl, x.name, x.size, x.scans])} />}
      {t === "maintenance" && (
        <>
          <p className="mb-3 text-sm text-muted">{msg}</p>
          <div className="mb-4 flex gap-2">
            {["vacuum", "analyze"].map((op) => (
              <button key={op} className="btn btn-primary" onClick={() => run(op)}>
                {op.toUpperCase()} all
              </button>
            ))}
          </div>
          {o.data && (
            <Table
              cols={["Table", "Rows", "Size", ""]}
              rows={o.data.tables.slice(0, 25).map((x: any) => [
                x.name,
                x.rows.toLocaleString(),
                x.size,
                <span key="a" className="flex gap-3 text-xs">
                  <button onClick={() => run("vacuum", x.name)}>Vacuum</button>
                  <button onClick={() => run("analyze", x.name)}>Analyze</button>
                  <button onClick={() => run("reindex", x.name)}>Reindex</button>
                </span>,
              ])}
            />
          )}
        </>
      )}
    </>
  );
}
