/** Grava a arrumação dos canais. Muda na tela na hora; se o servidor recusar, volta como estava. */
import { api, errorText } from "./api";
import { layoutOf, type Section } from "./ordem-canais";
import { useStore } from "./store";
import type { Server } from "./types";
import { toast } from "./ui";

/** cliques seguidos nas setas viram um envio só: `before` é a ordem de antes do primeiro */
const waiting = new Map<string, { timer: number; before: Pick<Server, "channels" | "categories"> }>();

export function saveLayout(serverId: string, next: Section[] | null) {
  const server = useStore.getState().servers[serverId];
  if (!next || !server) return;
  const layout = layoutOf(next);
  const pos = new Map(layout.channels.map((c, i) => [c.id, { position: i, category_id: c.category_id }]));
  const cpos = new Map(layout.categories.map((id, i) => [id, i]));
  const patch = (p: Partial<Server>) => useStore.setState((st) => (st.servers[serverId] ? { servers: { ...st.servers, [serverId]: { ...st.servers[serverId], ...p } } } : {}));
  patch({
    channels: server.channels.map((c) => ({ ...c, ...(pos.get(c.id) ?? {}) })),
    categories: (server.categories ?? []).map((c) => ({ ...c, position: cpos.get(c.id) ?? c.position })),
  });
  const old = waiting.get(serverId);
  window.clearTimeout(old?.timer);
  const before = old?.before ?? { channels: server.channels, categories: server.categories };
  const timer = window.setTimeout(async () => {
    waiting.delete(serverId);
    try {
      await api(`/servers/${serverId}/layout`, { method: "PUT", json: layout });
    } catch (e) {
      if (!waiting.has(serverId)) patch(before);
      toast(errorText(e));
    }
  }, 350);
  waiting.set(serverId, { timer, before });
}
