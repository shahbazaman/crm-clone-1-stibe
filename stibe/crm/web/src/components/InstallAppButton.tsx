"use client";
import { useEffect, useState } from "react";
import { Download, MonitorSmartphone, Share, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * Mobile & browser PWA install / Add Shortcut control.
 * Triggers native browser install prompt when supported or displays platform-specific shortcut steps.
 */
export default function InstallAppButton({
  appName = "Stibe CRM",
  compact = false,
  className = "",
}: {
  appName?: string;
  compact?: boolean;
  className?: string;
}) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [guide, setGuide] = useState(false);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferred(null);
      setGuide(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) return null;

  const trigger = async () => {
    if (deferred) {
      await deferred.prompt();
      const res = await deferred.userChoice.catch(() => null);
      if (res?.outcome === "accepted") setInstalled(true);
      setDeferred(null);
      return;
    }
    setGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={trigger}
        className={
          compact
            ? `btn btn-ghost !px-2.5 !py-1.5 text-xs ${className}`
            : `flex w-full items-center gap-2.5 rounded-2xl border border-brand/25 bg-brand/8 px-3 py-2.5 text-left text-xs font-semibold text-brand transition-all hover:bg-brand hover:text-white active:scale-[0.98] ${className}`
        }
        title={`Install ${appName} or add shortcut`}
      >
        <MonitorSmartphone size={16} className="shrink-0" />
        <span className="truncate">
          {compact ? "Install App" : `Install ${appName} / Shortcut`}
        </span>
      </button>

      {guide && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 p-4 backdrop-blur-xs sm:items-center"
          onClick={() => setGuide(false)}
        >
          <div
            className="bento animate-dialog w-full max-w-md p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-white">
                  <Download size={17} />
                </span>
                <div>
                  <h3 className="text-base font-bold">Install {appName}</h3>
                  <p className="text-xs text-muted">Add as an app or home/desktop shortcut</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuide(false)}
                aria-label="Close install guide"
                className="grid h-8 w-8 place-items-center rounded-xl text-muted hover:bg-subtle hover:text-foreground"
              >
                <X size={16} />
              </button>
            </div>

            {ios ? (
              <ol className="space-y-2.5 text-sm text-muted">
                <li className="flex items-start gap-2 rounded-xl bg-subtle p-3">
                  <Share size={16} className="mt-0.5 shrink-0 text-brand" />
                  <span>
                    1. Tap the <b>Share</b> button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="rounded-xl bg-subtle p-3">
                  2. Scroll down and tap <b>Add to Home Screen</b>, then tap <b>Add</b>.
                </li>
              </ol>
            ) : (
              <div className="space-y-2.5 text-sm text-muted">
                <div className="rounded-xl bg-subtle p-3">
                  <b className="block text-foreground">On Android (Chrome / Edge):</b>
                  Tap the browser <b>⋮</b> menu → <b>Install app</b> or <b>Add to Home screen</b>.
                </div>
                <div className="rounded-xl bg-subtle p-3">
                  <b className="block text-foreground">On Desktop (Chrome / Edge):</b>
                  Click the install icon in the address bar, or open <b>⋮ → Cast, save, and share → Create shortcut…</b> (or <b>Install {appName}</b>).
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setGuide(false)}
              className="btn btn-brand mt-4 w-full justify-center"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
