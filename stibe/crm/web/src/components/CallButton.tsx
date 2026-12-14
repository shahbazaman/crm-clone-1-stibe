"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, ChevronDown, Loader2, Phone, PhoneOff, RotateCcw, Smartphone, X } from "lucide-react";
import { api, useApi } from "@/lib/api";
import { playSound } from "@/lib/sound";

export interface CallButtonProps {
  number: string;
  name?: string | null;
  leadId?: string | null;
  knownLead?: boolean;
  compact?: boolean;
  onStateChange?: (status: string) => void;
}

const FINAL_STATES = new Set(["dialing", "declined", "failed", "expired", "cancelled"]);

function newRequestId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function CallButton({
  number,
  name,
  leadId,
  knownLead = true,
  compact = false,
  onStateChange,
}: CallButtonProps) {
  const [isSmallScreen, setIsSmallScreen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmDev, setConfirmDev] = useState<any>(null);
  const [cmd, setCmd] = useState<any>(null);
  const [err, setErr] = useState("");
  const [sending, setSending] = useState(false);
  const timerRef = useRef<any>(null);

  const methods = useApi<any>("/calls/methods");
  const devices = useApi<any[]>("/devices/dialable");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const check = () => {
      const small = window.matchMedia("(max-width: 767px)").matches;
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      const uaMob = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
      setIsSmallScreen(small || coarse || uaMob);
    };
    check();
    const mq = window.matchMedia("(max-width: 767px)");
    mq.addEventListener?.("change", check);
    return () => mq.removeEventListener?.("change", check);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (cmd?.status && onStateChange) onStateChange(cmd.status);
  }, [cmd?.status]);

  if (!number) return null;

  // On mobile browser screens, render direct tel: link instead of PC->Phone push flow
  if (isSmallScreen) {
    return (
      <a
        href={`tel:${number}`}
        onClick={() => playSound("click")}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50/40 font-semibold text-emerald-700 transition hover:bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300 ${
          compact ? "px-2.5 py-1 text-xs" : "w-full px-3 py-2 text-[13px]"
        }`}
      >
        <Phone size={13} />
        <span>Call on Phone</span>
      </a>
    );
  }

  const pushDial = methods.data?.push_dial;
  const devList: any[] = Array.isArray(devices.data) ? devices.data : [];
  const enabled = Boolean(pushDial?.enabled);
  const canDial = Boolean(pushDial?.can_dial);

  let disabledReason = "";
  if (methods.data && !enabled) disabledReason = "Disabled in Settings → Android Call Sync";
  else if (methods.data && !canDial) disabledReason = "Missing Make Calls permission";
  else if (devices.data && !devList.length) disabledReason = "Open Android app & enable Click-to-call";

  const startPolling = (commandId: string) => {
    if (timerRef.current) clearInterval(timerRef.current);
    const startedAt = Date.now();
    timerRef.current = setInterval(async () => {
      if (Date.now() - startedAt > 65_000) {
        clearInterval(timerRef.current);
        return;
      }
      try {
        const latest = await api<any>(`/calls/dial/${commandId}`);
        setCmd(latest);
        if (FINAL_STATES.has(latest.status)) {
          clearInterval(timerRef.current);
          if (latest.status === "dialing") playSound("save");
        }
      } catch {
        clearInterval(timerRef.current);
      }
    }, 1500);
  };

  const triggerDial = async (device: any) => {
    setErr("");
    setPickerOpen(false);
    setConfirmDev(null);
    setSending(true);
    try {
      if (typeof window !== "undefined") {
        localStorage.setItem("stibe_last_dial_device", device.id);
      }
      const res = await api<any>("/calls/dial", {
        method: "POST",
        body: {
          deviceId: device.id,
          number,
          contactName: name || null,
          leadId: leadId || null,
          requestId: newRequestId(),
        },
      });
      playSound("toggle");
      setCmd(res);
      if (!FINAL_STATES.has(res.status)) {
        startPolling(res.id);
      }
    } catch (e: any) {
      setErr(e?.message || "Dial failed");
    } finally {
      setSending(false);
    }
  };

  const handleMainClick = () => {
    playSound("click");
    setErr("");
    if (disabledReason) return;
    if (!devList.length) return;

    const lastId = typeof window !== "undefined" ? localStorage.getItem("stibe_last_dial_device") : null;
    const preferred = devList.find((d) => d.id === lastId) || devList[0];

    if (devList.length > 1) {
      setPickerOpen((v) => !v);
      return;
    }
    if (!knownLead || pushDial?.require_known_number) {
      setConfirmDev(preferred);
      return;
    }
    triggerDial(preferred);
  };

  const cancelDial = async () => {
    if (!cmd?.id) return;
    try {
      const upd = await api<any>(`/calls/dial/${cmd.id}/cancel`, { method: "POST" });
      playSound("delete");
      setCmd((prev: any) => ({ ...prev, ...upd }));
      if (timerRef.current) clearInterval(timerRef.current);
    } catch (e: any) {
      setErr(e?.message || "Cancel failed");
    }
  };

  const statusText: Record<string, string> = {
    queued: "Sending to phone…",
    sent: "Sent to phone…",
    delivered: "Delivered — tap phone notification",
    dialing: "Dialing on Android phone",
    declined: "Call declined on phone",
    failed: "Phone unreachable",
    expired: "Request expired (60s)",
    cancelled: "Cancelled",
  };

  const isActive = cmd && !FINAL_STATES.has(cmd.status);

  return (
    <div className="relative inline-block w-full">
      <button
        type="button"
        disabled={sending || Boolean(disabledReason) || Boolean(isActive)}
        onClick={handleMainClick}
        title={disabledReason || `Call ${number} via registered Android phone`}
        className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border font-semibold transition disabled:cursor-not-allowed disabled:opacity-55 ${
          isActive
            ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
            : "border-emerald-300 bg-emerald-50/60 text-emerald-700 hover:bg-emerald-100/70 dark:border-emerald-700/60 dark:bg-emerald-950/30 dark:text-emerald-300"
        } ${compact ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-[13px]"}`}
      >
        {sending || isActive ? (
          <Loader2 size={14} className="animate-spin motion-reduce:animate-none" />
        ) : (
          <Smartphone size={14} />
        )}
        <span>{isActive ? statusText[cmd.status] || cmd.status : "Call on Android"}</span>
        {devList.length > 1 && !isActive && <ChevronDown size={12} />}
      </button>

      {disabledReason && (
        <p className="mt-1 text-[11px] text-muted">
          {disabledReason}{" "}
          {!enabled && (
            <Link href="/settings?p=Android+Call+Sync" className="font-semibold text-brand underline">
              Settings
            </Link>
          )}
        </p>
      )}

      {pickerOpen && devList.length > 1 && (
        <div className="mt-1.5 rounded-xl border border-border bg-card p-2 shadow-lg space-y-1 text-xs">
          <div className="flex items-center justify-between px-1 text-[11px] font-semibold text-muted">
            <span>Select Android Phone</span>
            <button type="button" onClick={() => setPickerOpen(false)}>
              <X size={12} />
            </button>
          </div>
          {devList.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => (!knownLead || pushDial?.require_known_number ? setConfirmDev(d) : triggerDial(d))}
              className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-left hover:bg-subtle"
            >
              <span className="font-semibold text-foreground">
                {d.name}
                {d.simNumber ? <span className="ml-1 font-mono text-[10px] text-muted">({d.simNumber})</span> : null}
              </span>
              <span className="text-[10px] text-muted">{d.user_name}</span>
            </button>
          ))}
        </div>
      )}

      {confirmDev && (
        <div className="mt-1.5 rounded-xl border border-amber-300 bg-amber-50/70 p-2.5 text-xs dark:border-amber-800 dark:bg-amber-950/30">
          <p className="font-medium text-foreground">
            Call <b>{number}</b> from <b>{confirmDev.name}</b>?
          </p>
          <div className="mt-2 flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmDev(null)}
              className="rounded-lg border border-border bg-card px-2 py-1 text-[11px]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => triggerDial(confirmDev)}
              className="rounded-lg bg-foreground px-2.5 py-1 text-[11px] font-semibold text-card"
            >
              Confirm Call
            </button>
          </div>
        </div>
      )}

      {(cmd || err) && (
        <div aria-live="polite" className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
          {err ? (
            <span className="flex items-center gap-1 text-red-600 dark:text-red-400">
              <AlertCircle size={12} />
              <span>{err}</span>
            </span>
          ) : cmd ? (
            <>
              <span
                className={`flex items-center gap-1 font-medium ${
                  cmd.status === "dialing"
                    ? "text-emerald-600 dark:text-emerald-400"
                    : ["declined", "failed", "expired"].includes(cmd.status)
                    ? "text-red-600 dark:text-red-400"
                    : "text-blue-600 dark:text-blue-400"
                }`}
              >
                {cmd.status === "dialing" ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                <span>
                  {statusText[cmd.status] || cmd.status}
                  {cmd.reason ? ` (${cmd.reason})` : ""}
                </span>
              </span>
              {isActive ? (
                <button
                  type="button"
                  onClick={cancelDial}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[10px] text-muted hover:text-foreground"
                >
                  <PhoneOff size={10} /> Cancel
                </button>
              ) : (
                ["declined", "failed", "expired", "cancelled"].includes(cmd.status) && (
                  <button
                    type="button"
                    onClick={handleMainClick}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[10px] font-semibold text-foreground hover:bg-subtle"
                  >
                    <RotateCcw size={10} /> Retry
                  </button>
                )
              )}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
