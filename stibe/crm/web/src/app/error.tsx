"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="grid min-h-[70dvh] place-items-center p-6">
      <div className="bento max-w-md p-7 text-center">
        <span className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-2xl bg-brand/10 text-lg font-bold text-brand">
          !
        </span>
        <h2 className="text-lg font-extrabold tracking-tight">Something went wrong</h2>
        <p className="mt-1.5 text-sm text-muted">
          {error?.message || "An unexpected interface error occurred."}
        </p>
        {error?.digest && (
          <p className="mt-2 font-mono text-[11px] text-muted">Ref: {error.digest}</p>
        )}
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" onClick={() => reset()} className="btn btn-brand">
            Try again
          </button>
          <a href="/overview" className="btn btn-ghost">
            Dashboard
          </a>
        </div>
      </div>
    </div>
  );
}
