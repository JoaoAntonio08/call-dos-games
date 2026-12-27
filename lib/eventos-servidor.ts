// Eventos de um servidor, no mesmo formato dos do app (lib/efeitos.ts: ThemedEvent):
// - os que o dono montou em Configurações do servidor › Eventos;
// - o aniversário de quem deixou o servidor saber (nome dourado, confete e a faixa "Hoje é aniversário de X");
// - o aniversário do próprio servidor, a partir do primeiro ano.
import type { EffectId, ThemedEvent } from "./efeitos";
import type { Server } from "./types";

const GOLD = { accent: "#d4a017", tint: "#b45309", second: "#fde68a" } as const;

/** "Ana", "Ana e Beto", "Ana, Beto e Caio" */
export function joinNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

export function serverEvents(server: Pick<Server, "id" | "name" | "created_at" | "theme_events" | "birthdays_on" | "anniversary_on" | "birthdays_today" | "birthdays_day"> | undefined, today: string): ThemedEvent[] {
  if (!server) return [];
  const out: ThemedEvent[] = [];
  // lista de outro dia (app aberto desde ontem) não vale: o servidor manda a nova quando o dia vira
  const fresh = !server.birthdays_day || server.birthdays_day === today;
  const people = server.birthdays_on !== false && fresh ? (server.birthdays_today ?? []) : [];
  if (people.length) {
    const who = joinNames(people.map((p) => p.display_name));
    out.push({
      // muda com a lista: quem entrar depois no dia ainda vê o aviso
      id: `srv:${server.id}:niver:${today}:${people.map((p) => p.id).join(".")}`,
      scope: "server",
      name: people.length === 1 ? `Aniversário de ${who}` : "Aniversários de hoje",
      tagline: `Hoje é aniversário de ${who}. Deseje parabéns!`,
      toast: `Hoje é aniversário de ${who} 🎂`,
      start: today,
      end: today,
      colors: GOLD,
      effects: ["cores", "faixa", "confete"],
      icon: "🎂",
    });
  }
  if (server.anniversary_on !== false && server.created_at) {
    // dia de Brasília: servidor criado às 22h já é "amanhã" em UTC
    const born = new Date(Date.parse(server.created_at) - 3 * 3600 * 1000).toISOString().slice(0, 10);
    const years = Number(today.slice(0, 4)) - Number(born.slice(0, 4));
    if (years >= 1 && born.slice(5) === today.slice(5)) {
      out.push({
        id: `srv:${server.id}:aniversario:${today}`,
        scope: "server",
        name: `${years} ${years === 1 ? "ano" : "anos"} de ${server.name}`,
        tagline: "Hoje o servidor faz aniversário. Obrigado por fazer parte da turma!",
        toast: `${server.name} faz ${years} ${years === 1 ? "ano" : "anos"} hoje 🎉`,
        start: today,
        end: today,
        colors: { accent: "#8b5cf6", tint: "#d4a017", second: "#c4b5fd" },
        effects: ["cores", "faixa", "confete", "faiscas"],
        icon: "🎉",
      });
    }
  }
  for (const e of server.theme_events ?? []) {
    out.push({
      id: `srv:${server.id}:${e.id}`,
      scope: "server",
      name: e.name,
      tagline: e.tagline,
      start: e.start,
      end: e.end,
      colors: { accent: e.accent, tint: e.tint },
      effects: e.effects as EffectId[],
    });
  }
  return out;
}
