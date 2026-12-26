"use client";

/* Guia do servidor: o que eu respondi e as categorias que escondi, por servidor (vem de GET /servers/{id}/guia). */

import { create } from "zustand";
import { api } from "./api";
import type { Guide, GuideMine } from "./types";

export const useGuideMine = create<{ by: Record<string, GuideMine | undefined> }>(() => ({ by: {} }));

const loading = new Set<string>();

export async function loadGuideMine(serverId: string, force = false): Promise<GuideMine | undefined> {
  const have = useGuideMine.getState().by[serverId];
  if ((have && !force) || loading.has(serverId)) return have;
  loading.add(serverId);
  try {
    const g = await api<Guide & { mine: GuideMine }>(`/servers/${serverId}/guia`);
    setGuideMine(serverId, g.mine);
    return g.mine;
  } finally {
    loading.delete(serverId);
  }
}

export function setGuideMine(serverId: string, mine: GuideMine) {
  useGuideMine.setState((s) => ({ by: { ...s.by, [serverId]: mine } }));
}

/** Cargos que a pessoa pode escolher sozinha: sem nenhum poder além do que todo mundo costuma ter. */
export const SAFE_PERMS = new Set(["musica", "comandos", "hype"]);
