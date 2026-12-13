"use client";
import { useState } from "react"; import { api } from "@/lib/api";
export default function AudioPlayer({ id }: { id: string }) { const [src, setSrc] = useState(""); const [err, setErr] = useState("");
  return src ? <audio controls src={src} className="mt-1 w-full" /> : <button className="btn btn-ghost mt-1" onClick={async () => { try { setSrc(URL.createObjectURL(await api<Blob>(`/calls/${id}/recording`, { raw: true }))); } catch (e: any) { setErr(e.message); } }}>{err || "Load recording"}</button>; }
