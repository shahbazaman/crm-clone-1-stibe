"use client";
import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[admin route error]", error?.message || error);
  }, [error]);

  return (
    <div className="mx-auto my-12 max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
      <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
        <AlertTriangle size={20} />
      </div>
      <h2 className="text-base font-bold">Unexpected console error</h2>
      <p className="mt-1 text-xs text-muted">{error?.message || "Please retry loading this page."}</p>
      <button type="button" onClick={reset} className="btn btn-brand mt-4 inline-flex items-center gap-1.5 text-xs">
        <RotateCcw size={13} /> Retry
      </button>
    </div>
  );
}
