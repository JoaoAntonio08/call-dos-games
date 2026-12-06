"use client";

import { SignalLow, WifiOff } from "lucide-react";
import type { Peer } from "@/lib/use-call";

/** Aviso discreto no card de quem está com a internet ruim, para ninguém precisar perguntar "tá travando?". */
export function NetBadge({ peer, name = peer.name, className = "" }: { peer: Peer; name?: string; className?: string }) {
  if (peer.net === "ok") return null;
  const lost = peer.net === "caiu";
  const who = peer.isLocal ? "Sua internet" : `A internet de ${name}`;
  const text = lost ? `${who} caiu agora: a voz volta quando reconectar.` : `${who} está instável: a voz pode picotar.`;
  const Icon = lost ? WifiOff : SignalLow;
  return (
    <span className={`inline-flex shrink-0 items-center text-amber-400 ${className}`} title={text} role="img" aria-label={text}>
      <Icon className="size-3.5" aria-hidden />
    </span>
  );
}
