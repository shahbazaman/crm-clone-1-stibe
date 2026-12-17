"use client";
import { Plus, X, Filter } from "lucide-react";

export interface FilterColumnOption {
  key: string;
  label: string;
  type?: "text" | "num" | "date" | "select";
  options?: { value: string; label: string }[];
}

export interface ColumnFilterRow {
  field: string;
  op: string;
  value: string;
}

const OPS_BY_TYPE: Record<string, { value: string; label: string }[]> = {
  text: [
    { value: "contains", label: "Contains" },
    { value: "eq", label: "Equals (=)" },
    { value: "neq", label: "Not equal (!=)" },
    { value: "starts", label: "Starts with" },
    { value: "not_contains", label: "Not contains" },
    { value: "empty", label: "Is empty" },
    { value: "not_empty", label: "Is not empty" },
  ],
  select: [
    { value: "eq", label: "Equals (=)" },
    { value: "neq", label: "Not equal (!=)" },
    { value: "empty", label: "Is empty" },
    { value: "not_empty", label: "Is not empty" },
  ],
  num: [
    { value: "eq", label: "Equals (=)" },
    { value: "gt", label: "Greater than (>)" },
    { value: "lt", label: "Less than (<)" },
    { value: "neq", label: "Not equal (!=)" },
  ],
  date: [
    { value: "eq", label: "On date (=)" },
    { value: "gt", label: "After (>)" },
    { value: "lt", label: "Before (<)" },
  ],
};

export default function FilterBuilder({
  columns,
  filters,
  onChange,
  open,
  onToggleOpen,
}: {
  columns: FilterColumnOption[];
  filters: ColumnFilterRow[];
  onChange: (next: ColumnFilterRow[]) => void;
  open: boolean;
  onToggleOpen: () => void;
}) {
  const defaultField = columns[0]?.key || "name";
  const addFilter = () => {
    const col = columns.find((c) => c.key === defaultField) || columns[0];
    const ops = OPS_BY_TYPE[col?.type || "text"] || OPS_BY_TYPE.text;
    onChange([...filters, { field: col.key, op: ops[0].value, value: "" }]);
    if (!open) onToggleOpen();
  };

  const updateRow = (idx: number, patch: Partial<ColumnFilterRow>) => {
    onChange(
      filters.map((f, i) => {
        if (i !== idx) return f;
        const next = { ...f, ...patch };
        if (patch.field) {
          const col = columns.find((c) => c.key === patch.field);
          const ops = OPS_BY_TYPE[col?.type || "text"] || OPS_BY_TYPE.text;
          if (!ops.some((o) => o.value === next.op)) next.op = ops[0].value;
          next.value = "";
        }
        return next;
      })
    );
  };

  const removeRow = (idx: number) => {
    onChange(filters.filter((_, i) => i !== idx));
  };

  const activeCount = filters.filter((f) => f.op === "empty" || f.op === "not_empty" || f.value.trim() !== "").length;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggleOpen}
          className={`btn min-h-[36px] ${open || activeCount > 0 ? "btn-brand" : "btn-ghost"}`}
        >
          <Filter size={13} />
          Filters{activeCount > 0 ? ` (${activeCount})` : ""}
        </button>
        {activeCount > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="btn btn-ghost min-h-[36px] text-xs"
          >
            Clear filters
          </button>
        )}
      </div>

      {open && (
        <div className="bento animate-dropdown space-y-2 p-3">
          {filters.length === 0 ? (
            <p className="text-xs text-muted">No column filters applied. Click &ldquo;Add Filter&rdquo; to filter by any column.</p>
          ) : (
            <div className="space-y-2">
              {filters.map((flt, idx) => {
                const col = columns.find((c) => c.key === flt.field) || columns[0];
                const ops = OPS_BY_TYPE[col?.type || "text"] || OPS_BY_TYPE.text;
                const hideVal = flt.op === "empty" || flt.op === "not_empty";
                return (
                  <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-center">
                    <select
                      className="input !py-1.5 text-xs sm:col-span-4"
                      value={flt.field}
                      aria-label="Filter column"
                      onChange={(e) => updateRow(idx, { field: e.target.value })}
                    >
                      {columns.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <select
                      className="input !py-1.5 text-xs sm:col-span-3"
                      value={flt.op}
                      aria-label="Filter operator"
                      onChange={(e) => updateRow(idx, { op: e.target.value })}
                    >
                      {ops.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <div className="sm:col-span-4">
                      {!hideVal && col?.type === "select" && col.options ? (
                        <select
                          className="input !py-1.5 text-xs"
                          value={flt.value}
                          onChange={(e) => updateRow(idx, { value: e.target.value })}
                        >
                          <option value="">Select…</option>
                          {col.options.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : !hideVal ? (
                        <input
                          className="input !py-1.5 text-xs"
                          type={col?.type === "num" ? "number" : col?.type === "date" ? "date" : "text"}
                          placeholder={`Value for ${col?.label || "column"}…`}
                          value={flt.value}
                          onChange={(e) => updateRow(idx, { value: e.target.value })}
                        />
                      ) : (
                        <span className="block px-2 text-xs text-muted">No value needed</span>
                      )}
                    </div>
                    <div className="flex justify-end sm:col-span-1">
                      <button
                        type="button"
                        onClick={() => removeRow(idx)}
                        aria-label="Remove filter"
                        className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-subtle hover:text-foreground"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex items-center justify-between pt-1">
            <button type="button" onClick={addFilter} className="btn btn-ghost min-h-[32px] !py-1 text-xs">
              <Plus size={13} /> Add Filter
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
