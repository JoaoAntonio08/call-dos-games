"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Brain, Brush, Check, MessageSquareQuote, Club, Crown, Eye, Globe2, Grid3x3, Layers, LetterText, Music2, Spade, Spline, Timer, VenetianMask } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { nameInChannel, useStore } from "@/lib/store";
import { toast } from "@/lib/ui";
import { loadApi } from "@/components/room/youtube-stage";
import { YT_STATE, type YTPlayer } from "@/lib/use-youtube-sync";
import { SemPiedadeView } from "./jogos/sem-piedade";
import { StopView } from "./jogos/stop";
import { TrucoView } from "./jogos/truco";
import { PokerView } from "./jogos/poker";
import { RabiscoView } from "./jogos/rabisco";
import { SoQueNaoView } from "./jogos/so-que-nao";
import { Barra, Lista } from "@/components/app/lista";
import { Esteira, useBeltWidth } from "./esteira";


/* ------------------------------------------------------------------ */
/* Minigames da call. Quem decide tudo é o servidor: aqui só chega a    */
/* visão de cada um (a sua carta do Impostor, a forca com tracinhos…). */
/* ------------------------------------------------------------------ */

export type GameKind = "impostor" | "forca" | "quina" | "musica" | "mundo" | "telepatia" | "sempiedade" | "stop" | "truco" | "poker" | "rabisco" | "soquenao";

export interface GameView {
  kind: GameKind;
  host_id: string;
  players: string[];
  score: Record<string, number>;
  phase: string;
  ends_at: number | null;
  notice: string;
  [k: string]: unknown;
}

/* ---------------- outro "transporte": a sala rápida ---------------- */
/*
 * Na sala rápida (sem conta) não há servidor guardando o jogo: quem começou roda as regras no próprio
 * navegador (lib/minijogos/motor.ts) e conversa pelo canal de dados da call. Ela se registra aqui com
 * um canal "sala:<chave>"; as telas dos jogos são as mesmas.
 */
export interface MiniIO {
  me: string;
  name: (id: string) => string;
  kinds: GameKind[];
  start: (body: Record<string, unknown>) => Promise<void>;
  act: (body: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  end: () => Promise<void>;
}
const ios = new Map<string, MiniIO>();
export function registerMiniIO(channelId: string, io: MiniIO): () => void {
  ios.set(channelId, io);
  return () => {
    if (ios.get(channelId) === io) ios.delete(channelId);
  };
}

/* ---------------- estado: um jogo por call ---------------- */
const games = new Map<string, GameView | null>();
const subs = new Set<() => void>();
let version = 0;
function emit() {
  version++;
  subs.forEach((f) => f());
}
if (typeof window !== "undefined") {
  window.addEventListener("cdg:minigame", (e) => {
    const d = (e as CustomEvent<{ channel_id: string; game: GameView | null }>).detail;
    if (!d?.channel_id) return;
    const before = games.get(d.channel_id);
    games.set(d.channel_id, d.game);
    if (d.game && !before) window.dispatchEvent(new CustomEvent("cdg:minigame-open", { detail: d.channel_id }));
    emit();
  });
}

export function useMinigame(channelId: string | null): GameView | null {
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => version,
    () => 0,
  );
  useEffect(() => {
    if (!channelId || channelId.startsWith("sala:")) return;
    let alive = true;
    api<{ game: GameView | null }>(`/calls/${channelId}/minigame`)
      .then((r) => {
        if (!alive) return;
        games.set(channelId, r.game);
        emit();
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [channelId]);
  return channelId ? (games.get(channelId) ?? null) : null;
}

/** Jogada no minigame da call (as telas dos jogos em components/app/jogos usam esta). */
export async function gameAct(channelId: string, body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  return act(channelId, body);
}

async function act(channelId: string, body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  try {
    const io = ios.get(channelId);
    if (io) return await io.act(body);
    return await api<Record<string, unknown>>(`/calls/${channelId}/minigame/act`, { json: body });
  } catch (e) {
    toast(errorText(e));
    return null;
  }
}

function useCountdown(endsAt: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [endsAt]);
  return endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : null;
}

export const GAME_TITLES: Record<GameKind, string> = {
  impostor: "Impostor",
  forca: "Forca",
  quina: "Quina",
  musica: "Adivinhe a música",
  mundo: "Onde foi isso?",
  telepatia: "Telepatia",
  sempiedade: "Sem Piedade",
  stop: "Stop",
  truco: "Truco",
  poker: "Poker",
  rabisco: "Rabisco sem Fio",
  soquenao: "Só Que Não",
};

/* ------------------------------------------------------------------ */
/* escolher o jogo (no dock "Atividades")                               */
/* ------------------------------------------------------------------ */

const THEMES: [string, string][] = [
  ["aleatorio", "Sortear"],
  ["lugares", "Lugares"],
  ["comidas", "Comidas"],
  ["animais", "Animais"],
  ["profissoes", "Profissões"],
  ["objetos", "Objetos"],
  ["esportes", "Esportes"],
  ["games", "Games"],
  ["anime", "Anime"],
];
const STYLES: [string, string][] = [
  ["historico", "O que já tocou aqui"],
  ["sucessos", "Sucessos BR"],
  ["anime", "Aberturas de anime"],
  ["games", "Trilhas de games"],
  ["rock", "Rock"],
  ["funk", "Funk"],
  ["sertanejo", "Sertanejo"],
];

type Shelf = "cartas" | "palavras" | "risada" | "mundo";
const SHELVES: [Shelf, string][] = [
  ["cartas", "Blefe e cartas"],
  ["palavras", "Palavras"],
  ["risada", "Desenho e risada"],
  ["mundo", "Música e mundo"],
];
const TONE: Record<Shelf, string> = {
  cartas: "bg-ember/15 text-ember-2",
  palavras: "bg-honey/15 text-honey",
  risada: "bg-[#eb459e]/15 text-[#f47fbd]",
  mundo: "bg-moss/15 text-moss",
};
export interface GameInfo {
  id: GameKind;
  icon: React.ReactNode;
  shelf: Shelf;
  min: number;
  max?: number;
  text: string;
}
/** O catálogo da tela de minijogos: prateleira, quantas pessoas e a explicação (só aparece ao abrir o jogo). */
const STOP_CLASSIC = ["Nome", "Animal", "Cor", "Fruta ou comida", "Cidade, estado ou país", "Objeto", "Marca", "Profissão"];

export const CATALOG: GameInfo[] = [
  {
    id: "sempiedade",
    icon: <Layers />,
    shelf: "cartas",
    min: 2,
    max: 10,
    text: "Cartas de descarte sem dó: +2, +4 e +99 se empilham, +2 e +4 de volta devolvem a conta, 0 gira as mãos, 7 troca, 6 descarta a cor. Ganha quem zerar a mão.",
  },
  {
    id: "truco",
    icon: <Club />,
    shelf: "cartas",
    min: 2,
    text: "Truco paulista (com vira) ou mineiro (manilhas fixas). Com 4 ou mais na call é em duplas; com 2 ou 3, mano a mano. Truco, seis, nove, doze e mão de onze.",
  },
  {
    id: "poker",
    icon: <Spade />,
    shelf: "cartas",
    min: 2,
    text: "Texas Hold'em com fichas de brincadeira: todo mundo começa com 1000, as blinds sobem a cada 10 mãos. Até 8 na mesa; quem sobra assiste.",
  },
  { id: "impostor", icon: <VenetianMask />, shelf: "cartas", min: 3, text: "Todo mundo recebe a palavra, menos o impostor. Cada um fala uma dica e vocês votam para expulsar." },
  { id: "forca", icon: <Spline />, shelf: "palavras", min: 1, text: "Forca em grupo: qualquer um chuta letra, as vidas são de todos." },
  { id: "quina", icon: <Grid3x3 />, shelf: "palavras", min: 1, text: "Palavra de 5 letras em 6 tentativas, todo mundo no mesmo tabuleiro. Acertou, vem outra. Sem fim." },
  { id: "stop", icon: <LetterText />, shelf: "palavras", min: 2, text: "Sorteia uma letra e todo mundo preenche as categorias. O primeiro a terminar grita STOP; depois a turma confere e derruba o que não vale." },
  { id: "telepatia", icon: <Brain />, shelf: "palavras", min: 4, text: "Dois times e 25 palavras. O telepata de cada time dá uma dica de uma palavra só; o time acha as suas sem tocar na bomba." },
  {
    id: "rabisco",
    icon: <Brush />,
    shelf: "risada",
    min: 3,
    max: 12,
    text: "Telefone sem fio desenhado: cada um escreve uma frase, o próximo desenha, o seguinte adivinha o desenho, e assim vai. No fim, as correntes aparecem passo a passo e cada um curte os melhores rabiscos.",
  },
  {
    id: "soquenao",
    icon: <MessageSquareQuote />,
    shelf: "risada",
    min: 3,
    max: 12,
    text: "Sai uma frase com lacuna e cada um completa do jeito mais absurdo, escrevendo ou com as cartas da mão. As respostas aparecem sem nome, todo mundo vota na melhor (menos na própria) e só depois descobre quem escreveu. Humor pesado, para adultos.",
  },
  { id: "musica", icon: <Music2 />, shelf: "mundo", min: 1, text: "Toca um trecho; quem escrever o nome primeiro leva mais pontos." },
  { id: "mundo", icon: <Globe2 />, shelf: "mundo", min: 1, text: "Aparece uma foto de algum lugar do mundo: marque no mapa onde foi. No modo difícil, chute o ano também." },
];
const peopleLabel = (g: GameInfo) => (g.max ? (g.min === g.max ? `${g.min} pessoas` : `${g.min} a ${g.max}`) : g.min <= 1 ? "1+" : `${g.min}+`);
/** Falta gente (ou sobra) para este jogo? Devolve o aviso curto, ou null se dá para jogar. */
export function fits(g: GameInfo, people: number): string | null {
  if (people < g.min) return g.min - people === 1 ? "falta 1" : `faltam ${g.min - people}`;
  if (g.max && people > g.max) return `até ${g.max}`;
  return null;
}

export function GamePicker({ channelId, onStarted, people }: { channelId: string; onStarted: () => void; people?: number }) {
  const io = ios.get(channelId);
  const [kind, setKind] = useState<GameKind | null>(null);
  const [onlyFit, setOnlyFit] = useState(true);
  const beltWidth = useBeltWidth();
  const [asList, setAsList] = useState(() => typeof window !== "undefined" && localStorage.getItem("cdg:jogos-em-lista") === "1");
  const belt = beltWidth > 0 && !asList;
  const pickView = (list: boolean) => {
    setAsList(list);
    try {
      localStorage.setItem("cdg:jogos-em-lista", list ? "1" : "0");
    } catch {}
  };
  const [limit, setLimit] = useState(false);
  const [trucoVar, setTrucoVar] = useState("paulista");
  const [stopCats, setStopCats] = useState("classico");
  const [stopRounds, setStopRounds] = useState(5);
  const [drawTime, setDrawTime] = useState("80");
  const [writeTime, setWriteTime] = useState("45");
  const [sqMode, setSqMode] = useState("misto");
  const [sqDeck, setSqDeck] = useState("sem_filtro");
  const [sqRounds, setSqRounds] = useState(8);
  const inServer = useStore((s) => Object.values(s.servers).some((x) => x.channels.some((c) => c.id === channelId)));
  const [myCats, setMyCats] = useState<string[]>(STOP_CLASSIC);
  const [newCat, setNewCat] = useState("");
  const addCat = () => {
    const c = newCat.trim().replace(/\s+/g, " ").slice(0, 24);
    if (c && myCats.length < 10 && !myCats.some((x) => x.toLowerCase() === c.toLowerCase())) setMyCats([...myCats, c]);
    setNewCat("");
  };
  const [theme, setTheme] = useState("aleatorio");
  const [mode, setMode] = useState("sem_palavra");
  const [style, setStyle] = useState("historico");
  const [world, setWorld] = useState("onde");
  const [busy, setBusy] = useState(false);
  const list = CATALOG.filter((g) => !io || io.kinds.includes(g.id));
  const info = kind ? CATALOG.find((g) => g.id === kind) : undefined;
  const known = typeof people === "number" && people > 0;
  const shown = known && onlyFit ? list.filter((g) => !fits(g, people)) : list;
  const dishes = shown.map((g) => ({ id: g.id, title: GAME_TITLES[g.id], people: peopleLabel(g), why: known ? fits(g, people) : null }));
  const start = async () => {
    if (!kind) return;
    setBusy(true);
    try {
      const json = {
        kind,
        theme: kind === "stop" ? stopCats : kind === "rabisco" ? writeTime : kind === "soquenao" ? sqDeck : theme,
        cats: kind === "stop" && stopCats === "meu" ? myCats : undefined,
        mode: kind === "rabisco" ? drawTime : kind === "soquenao" ? sqMode : kind === "mundo" ? world : kind === "sempiedade" ? (limit ? "limite" : "") : kind === "truco" ? trucoVar : mode,
        style,
        rounds: kind === "mundo" ? 5 : kind === "musica" ? 8 : kind === "stop" ? stopRounds : kind === "soquenao" ? sqRounds : undefined,
      };
      if (io) await io.start(json);
      else await api(`/calls/${channelId}/minigame`, { json });
      onStarted();
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const chip = (on: boolean) => `press rounded-full px-3 py-1 text-[13px] font-semibold ${on ? "bg-oat text-cocoa-0" : "bg-cocoa-3 text-oat/70 hover:bg-cocoa-4"}`;
  const seg = (on: boolean) => `press rounded-full px-2.5 py-1 ${on ? "bg-oat text-cocoa-0" : "text-oat/60"}`;
  const filters = (
    <>
      {known && (
        <div className="flex items-center gap-1 rounded-full bg-cocoa-3 p-0.5 text-[12px] font-semibold" role="radiogroup" aria-label="Quais jogos mostrar">
          <span className="px-2 text-oat/45">{people === 1 ? "1 na call" : `${people} na call`}</span>
          <button type="button" role="radio" aria-checked={onlyFit} onClick={() => setOnlyFit(true)} className={`press rounded-full px-2.5 py-1 ${onlyFit ? "bg-oat text-cocoa-0" : "text-oat/60"}`}>
            Dá pra jogar
          </button>
          <button type="button" role="radio" aria-checked={!onlyFit} onClick={() => setOnlyFit(false)} className={`press rounded-full px-2.5 py-1 ${!onlyFit ? "bg-oat text-cocoa-0" : "text-oat/60"}`}>
            Todos
          </button>
        </div>
      )}
      {beltWidth > 0 && (
        <div className="flex items-center gap-1 rounded-full bg-cocoa-3 p-0.5 text-[12px] font-semibold" role="radiogroup" aria-label="Como mostrar os jogos">
          <button type="button" role="radio" aria-checked={!asList} onClick={() => pickView(false)} className={seg(!asList)}>
            Esteira
          </button>
          <button type="button" role="radio" aria-checked={asList} onClick={() => pickView(true)} className={seg(asList)}>
            Lista
          </button>
        </div>
      )}
    </>
  );
  const detail = (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        {info && !belt && <span className={`grid size-11 shrink-0 place-items-center rounded-[12px] [&_svg]:size-5 ${TONE[info.shelf]}`}>{info.icon}</span>}
        <div className="min-w-0">
          <p className="font-display text-[20px] font-semibold leading-tight">{kind && GAME_TITLES[kind]}</p>
          {info && (
            <p className="mt-0.5 text-[13px] text-oat/55">
              {info.text} <span className="text-oat/40">· {peopleLabel(info)}</span>
            </p>
          )}
        </div>
      </div>
      {(kind === "impostor" || kind === "forca") && (
        <div>
          <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Tema</p>
          <div className="flex flex-wrap gap-1.5">
            {THEMES.map(([id, label]) => (
              <button key={id} type="button" className={chip(theme === id)} onClick={() => setTheme(id)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {kind === "impostor" && (
        <div>
          <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Modo</p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={chip(mode === "sem_palavra")} onClick={() => setMode("sem_palavra")}>
              Impostor sem palavra
            </button>
            <button type="button" className={chip(mode === "palavra_diferente")} onClick={() => setMode("palavra_diferente")}>
              Impostor com outra palavra
            </button>
          </div>
          <p className="mt-1.5 text-[12.5px] text-oat/45">
            {mode === "sem_palavra" ? "O impostor sabe que é o impostor e tenta disfarçar." : "O impostor recebe uma palavra parecida e nem sabe que é o impostor."}
          </p>
        </div>
      )}
      {kind === "truco" && (
        <div>
          <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Jeito de jogar</p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={chip(trucoVar === "paulista")} onClick={() => setTrucoVar("paulista")}>
              Paulista
            </button>
            <button type="button" className={chip(trucoVar === "mineiro")} onClick={() => setTrucoVar("mineiro")}>
              Mineiro
            </button>
          </div>
          <p className="mt-1.5 text-[12.5px] text-oat/45">
            {trucoVar === "paulista" ? "Vira uma carta e a manilha é a seguinte. A mão vale 1; truco vale 3." : "Manilhas fixas: zap, copas, espadilha e pica-fumo. A mão vale 2; truco vale 4."}
          </p>
        </div>
      )}
      {kind === "sempiedade" && (
        <div>
          <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Limite de cartas</p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={chip(!limit)} onClick={() => setLimit(false)}>
              Sem limite
            </button>
            <button type="button" className={chip(limit)} onClick={() => setLimit(true)}>
              Fora com 25 cartas
            </button>
          </div>
          <p className="mt-1.5 text-[12.5px] text-oat/45">{limit ? "Chegou a 25 cartas, está fora. Ganha quem zerar ou sobrar." : "Ninguém sai: dá para alguém acabar com 200 cartas."}</p>
        </div>
      )}
      {kind === "stop" && (
        <>
          <div>
            <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Categorias</p>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className={chip(stopCats === "classico")} onClick={() => setStopCats("classico")}>
                Clássicas
              </button>
              <button type="button" className={chip(stopCats === "turma")} onClick={() => setStopCats("turma")}>
                Da turma (anime, jogo, filme…)
              </button>
              <button type="button" className={chip(stopCats === "meu")} onClick={() => setStopCats("meu")}>
                Do meu jeito
              </button>
            </div>
            {stopCats === "meu" && (
              <div className="mt-2 rounded-[12px] bg-cocoa-3/60 p-2">
                <div className="flex flex-wrap gap-1.5">
                  {myCats.map((c) => (
                    <span key={c} className="flex items-center gap-1 rounded-full bg-cocoa-1 py-1 pl-3 pr-1 text-[13px]">
                      {c}
                      <button
                        type="button"
                        aria-label={`Tirar ${c}`}
                        onClick={() => setMyCats(myCats.filter((x) => x !== c))}
                        className="grid size-5 place-items-center rounded-full text-oat/50 hover:bg-cocoa-4 hover:text-oat"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                {myCats.length < 10 && (
                  <form
                    className="mt-2 flex gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addCat();
                    }}
                  >
                    <input
                      value={newCat}
                      onChange={(e) => setNewCat(e.target.value)}
                      maxLength={24}
                      placeholder="Novo campo (ex.: Carro)"
                      className="h-8 min-w-0 flex-1 rounded-[8px] bg-cocoa-1 px-2.5 text-[13px] outline-none focus:ring-1 focus:ring-ember"
                    />
                    <button type="submit" className="press rounded-[8px] bg-cocoa-4 px-3 text-[13px] font-semibold">
                      Pôr
                    </button>
                  </form>
                )}
                <p className="mt-1.5 text-[12px] text-oat/45">{myCats.length < 3 ? "Precisa de pelo menos 3 campos." : `${myCats.length} de 10 campos.`}</p>
              </div>
            )}
          </div>
          <div>
            <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Rodadas</p>
            <div className="flex flex-wrap gap-1.5">
              {[3, 5, 8].map((n) => (
                <button key={n} type="button" className={chip(stopRounds === n)} onClick={() => setStopRounds(n)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {kind === "rabisco" && (
        <>
          <div>
            <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Tempo para desenhar</p>
            <div className="flex flex-wrap gap-1.5">
              {[
                ["60", "60 s"],
                ["80", "80 s"],
                ["120", "120 s"],
                ["artistico", "Modo artístico"],
              ].map(([id, label]) => (
                <button key={id} type="button" className={chip(drawTime === id)} onClick={() => setDrawTime(id)}>
                  {label}
                </button>
              ))}
            </div>
            {drawTime === "artistico" && <p className="mt-1.5 text-[12.5px] text-oat/45">Sem relógio no desenho: a etapa passa quando todos clicarem em Pronto, ou quando você encerrar.</p>}
          </div>
          <div>
            <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Tempo para escrever</p>
            <div className="flex flex-wrap gap-1.5">
              {["30", "45", "60"].map((id) => (
                <button key={id} type="button" className={chip(writeTime === id)} onClick={() => setWriteTime(id)}>
                  {id} s
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {kind === "soquenao" && (
        <>
          <div>
            <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Como responder</p>
            <div className="flex flex-wrap gap-1.5">
              {[
                ["livre", "Escrita livre"],
                ["cartas", "Cartas"],
                ["misto", "Misto"],
              ].map(([id, label]) => (
                <button key={id} type="button" className={chip(sqMode === id)} onClick={() => setSqMode(id)}>
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[12.5px] text-oat/45">
              {sqMode === "livre" ? "Cada um escreve a resposta do zero." : sqMode === "cartas" ? "Cada um tem 7 cartas na mão e escolhe uma." : "5 cartas na mão, ou escreva a sua se nenhuma servir."}
            </p>
          </div>
          <div>
            <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Baralho</p>
            <div className="flex flex-wrap gap-1.5">
              {[
                ["sem_filtro", "Sem filtro"],
                ...(inServer
                  ? [
                      ["turma", "Da turma"],
                      ["tudo", "Os dois"],
                    ]
                  : []),
              ].map(([id, label]) => (
                <button key={id} type="button" className={chip(sqDeck === id)} onClick={() => setSqDeck(id)}>
                  {label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[12.5px] text-oat/45">
              {inServer ? "As cartas da turma são escritas pela galera do servidor, em Configurações do servidor > Baralho da turma." : "O baralho da turma só existe em call de servidor."}
            </p>
          </div>
          <div>
            <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Rodadas</p>
            <div className="flex flex-wrap gap-1.5">
              {[5, 8, 12].map((n) => (
                <button key={n} type="button" className={chip(sqRounds === n)} onClick={() => setSqRounds(n)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {kind === "musica" && (
        <div>
          <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Músicas</p>
          <div className="flex flex-wrap gap-1.5">
            {STYLES.map(([id, label]) => (
              <button key={id} type="button" className={chip(style === id)} onClick={() => setStyle(id)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {kind === "mundo" && (
        <div>
          <p className="mb-1.5 text-[12.5px] font-semibold text-oat/55">Modo</p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={chip(world === "onde")} onClick={() => setWorld("onde")}>
              Onde
            </button>
            <button type="button" className={chip(world === "quando")} onClick={() => setWorld("quando")}>
              Onde e quando (difícil)
            </button>
          </div>
          <p className="mt-1.5 text-[12.5px] text-oat/45">Fotos livres do Wikimedia Commons; o crédito de cada uma aparece no fim da rodada.</p>
        </div>
      )}
      <div className="flex justify-between gap-2 pt-1">
        <button type="button" className="press rounded-[12px] px-3 py-2 text-[14px] font-semibold text-oat/60 hover:bg-cocoa-3" onClick={() => setKind(null)}>
          Voltar
        </button>
        <button type="button" disabled={busy || (kind === "stop" && stopCats === "meu" && myCats.length < 3)} className="press rounded-[12px] bg-ember px-4 py-2 text-[14px] font-semibold text-white disabled:opacity-50" onClick={() => void start()}>
          {busy ? "Começando…" : "Começar"}
        </button>
      </div>
    </div>
  );
  if (belt)
    return (
      <div className="pop-in relative overflow-hidden rounded-[20px] bg-cocoa-0 shadow-[0_24px_70px_rgb(0_0_0/0.6)]" style={{ width: beltWidth, height: Math.round((beltWidth * 566) / 956) }}>
        <Esteira dishes={dishes} picked={kind} width={beltWidth} onPick={(id) => setKind(id as GameKind)} />
        {kind ? (
          <div className="pop-in scrollbar-none absolute inset-y-0 right-0 z-[950] flex w-[54%] overflow-y-auto py-5 pr-6">
            <div className="m-auto w-full">{detail}</div>
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-[950] flex flex-wrap items-center gap-2 px-5 pt-4 [&>*]:pointer-events-auto">
            <p className="flex-1 font-display text-[20px] font-semibold">O que a gente joga?</p>
            {filters}
          </div>
        )}
        {!dishes.length && <p className="absolute inset-0 z-[940] grid place-items-center text-[14px] text-oat/60">Nenhum jogo cabe nessa quantidade de gente. Veja todos.</p>}
      </div>
    );
  return (
    <div className="pop-in w-[min(520px,calc(100vw-16px))] rounded-[18px] bg-cocoa-0 p-4">
      {!kind ? (
        <>
          <div className="mb-1 flex items-center gap-2">
            <p className="label flex-1 text-ember">Minigames</p>
            {filters}
          </div>
          {SHELVES.map(([shelf, title]) => {
            const row = shown.filter((g) => g.shelf === shelf);
            if (!row.length) return null;
            return (
              <section key={shelf} className="mt-3">
                <p className="mb-1.5 text-[13px] font-semibold text-oat/70">{title}</p>
                <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                  {row.map((g) => {
                    const why = known ? fits(g, people) : null;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => setKind(g.id)}
                        className={`press group w-[112px] shrink-0 rounded-[14px] bg-cocoa-3 p-2 text-left hover:bg-cocoa-4 ${why ? "opacity-45 hover:opacity-80" : ""}`}
                      >
                        <span className={`mb-1.5 grid h-14 place-items-center rounded-[10px] [&_svg]:size-6 ${TONE[g.shelf]}`}>{g.icon}</span>
                        <span className="line-clamp-2 block min-h-[2.2em] text-[13.5px] font-semibold leading-[1.1]">{GAME_TITLES[g.id]}</span>
                        <span className={`text-[12px] ${why ? "text-honey" : "text-oat/45"}`}>{why ?? peopleLabel(g)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {!shown.length && <p className="mt-4 text-center text-[13.5px] text-oat/50">Nenhum jogo cabe nessa quantidade de gente. Veja todos.</p>}
        </>
      ) : (
        detail
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* o palco do jogo                                                      */
/* ------------------------------------------------------------------ */

export function GameStage({ channelId, game, onClose }: { channelId: string; game: GameView; onClose: () => void }) {
  const io = ios.get(channelId);
  const account = useStore((s) => s.me?.id ?? "");
  const me = io ? io.me : account;
  const left = useCountdown(game.ends_at);
  const name = useCallback((id: string) => (io ? io.name(id) : nameInChannel(channelId, id, "Alguém")), [channelId, io]);
  const board = Object.entries(game.score)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const end = async () => {
    try {
      if (io) await io.end();
      else await api(`/calls/${channelId}/minigame`, { method: "DELETE" });
      onClose();
    } catch (e) {
      toast(errorText(e));
    }
  };
  return (
    <div className="absolute inset-0 flex flex-col overflow-hidden bg-cocoa-1">
      <header className="flex shrink-0 items-center gap-3 border-b border-white/5 px-4 py-2.5">
        <p className="font-display text-[18px] font-semibold">{GAME_TITLES[game.kind]}</p>
        {left !== null && (
          <span className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[13px] font-semibold tabular-nums ${left <= 10 ? "bg-ember/20 text-ember-2" : "bg-cocoa-3 text-oat/70"}`}>
            <Timer className="size-3.5" />
            {left}s
          </span>
        )}
        <div className="ml-auto flex min-w-0 items-center gap-1.5 overflow-x-auto">
          {board.map(([id, n], i) => (
            <span key={id} className="flex shrink-0 items-center gap-1 rounded-full bg-cocoa-3 px-2 py-0.5 text-[12.5px]">
              {i === 0 && <Crown className="size-3.5 text-amber-300" />}
              <span className="max-w-24 truncate">{name(id)}</span>
              <b className="tabular-nums">{n}</b>
            </span>
          ))}
        </div>
        <button type="button" onClick={() => void end()} className="press shrink-0 rounded-[10px] px-2 py-1 text-[13px] font-semibold text-oat/55 hover:bg-cocoa-3 hover:text-oat" title="Encerrar o jogo">
          Encerrar
        </button>
      </header>
      {game.notice && <p className="shrink-0 bg-ember/15 px-4 py-1.5 text-[13.5px] text-ember-2">{game.notice}</p>}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {game.phase === "loading" ? (
          <p className="grid h-full place-items-center text-oat/60">Preparando o jogo…</p>
        ) : game.kind === "impostor" ? (
          <ImpostorView channelId={channelId} g={game} me={me} name={name} />
        ) : game.kind === "forca" ? (
          <ForcaView channelId={channelId} g={game} />
        ) : game.kind === "quina" ? (
          <QuinaView channelId={channelId} g={game} name={name} />
        ) : game.kind === "musica" ? (
          <MusicaView channelId={channelId} g={game} name={name} />
        ) : game.kind === "telepatia" ? (
          <TelepatiaView channelId={channelId} g={game} me={me} name={name} />
        ) : game.kind === "sempiedade" ? (
          <SemPiedadeView channelId={channelId} g={game} me={me} name={name} />
        ) : game.kind === "truco" ? (
          <TrucoView channelId={channelId} g={game} me={me} name={name} />
        ) : game.kind === "poker" ? (
          <PokerView channelId={channelId} g={game} me={me} name={name} />
        ) : game.kind === "stop" ? (
          <StopView channelId={channelId} g={game} me={me} name={name} />
        ) : game.kind === "rabisco" ? (
          <RabiscoView channelId={channelId} g={game} me={me} name={name} />
        ) : game.kind === "soquenao" ? (
          <SoQueNaoView channelId={channelId} g={game} me={me} name={name} />
        ) : (
          <MundoView channelId={channelId} g={game} me={me} name={name} />
        )}
      </div>
    </div>
  );
}

const btn = "press rounded-[12px] px-4 py-2 text-[14px] font-semibold";

/* ---------------- Impostor ---------------- */
function ImpostorView({ channelId, g, me, name }: { channelId: string; g: GameView; me: string; name: (id: string) => string }) {
  const card = g.card as { impostor?: boolean; word?: string } | undefined;
  const alive = (g.alive as string[]) ?? [];
  const order = (g.order as string[]) ?? [];
  const voted = new Set((g.voted as string[]) ?? []);
  const result = g.result as { text?: string } | null;
  const [guess, setGuess] = useState("");
  const [hide, setHide] = useState(false);
  const iAmAlive = alive.includes(me);
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 text-center">
      <p className="text-[13px] font-semibold text-oat/55">
        Tema: {String(g.theme)} · {Number(g.impostor_count) > 1 ? `${String(g.impostor_count)} impostores` : "1 impostor"}
      </p>
      {card && g.phase !== "end" && (
        <button type="button" onClick={() => setHide((h) => !h)} className="press w-full max-w-sm rounded-[18px] bg-cocoa-3 px-6 py-6 hover:bg-cocoa-4" title="Clique para esconder ou mostrar">
          {hide ? (
            <span className="text-oat/50">Carta escondida (clique para ver)</span>
          ) : card.impostor ? (
            <span className="block font-display text-[30px] font-bold text-ember-2">Você é o impostor 🤫</span>
          ) : (
            <>
              <span className="block text-[13px] text-oat/50">Sua palavra</span>
              <span className="block font-display text-[34px] font-bold">{card.word}</span>
            </>
          )}
        </button>
      )}
      {result?.text && <p className="rounded-[12px] bg-cocoa-3 px-4 py-2 text-[14.5px]">{result.text}</p>}

      {g.phase === "talk" && (
        <>
          <p className="text-[14px] text-oat/70">Cada um fala uma dica sobre a palavra, nesta ordem:</p>
          <ol className="flex flex-wrap justify-center gap-1.5">
            {order.map((id, i) => (
              <li key={id} className="rounded-full bg-cocoa-3 px-3 py-1 text-[13.5px]">
                {i + 1}. {name(id)}
              </li>
            ))}
          </ol>
          {iAmAlive && (
            <button type="button" className={`${btn} bg-ember text-white`} onClick={() => void act(channelId, { action: "votacao" })}>
              Chamar a votação
            </button>
          )}
        </>
      )}

      {g.phase === "vote" && (
        <>
          <p className="text-[14px] text-oat/70">
            Quem é o impostor? ({voted.size}/{alive.length} votaram)
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {alive
              .filter((id) => id !== me)
              .map((id) => (
                <button key={id} type="button" disabled={!iAmAlive} className={`${btn} bg-cocoa-3 hover:bg-cocoa-4 disabled:opacity-50`} onClick={() => void act(channelId, { action: "voto", target: id })}>
                  {name(id)}
                  {voted.has(id) && <Check className="ml-1 inline size-3.5 text-emerald-400" />}
                </button>
              ))}
            <button type="button" disabled={!iAmAlive} className={`${btn} text-oat/60 hover:bg-cocoa-3 disabled:opacity-50`} onClick={() => void act(channelId, { action: "voto", target: "pular" })}>
              Pular
            </button>
          </div>
          {!iAmAlive && <p className="text-[13px] text-oat/45">Você saiu da rodada: só assiste.</p>}
        </>
      )}

      {g.phase === "guess" &&
        (g.guesser === me ? (
          <form
            className="flex w-full max-w-sm gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (guess.trim()) void act(channelId, { action: "chute", text: guess.trim() });
            }}
          >
            <input value={guess} onChange={(e) => setGuess(e.target.value)} maxLength={60} placeholder="Qual era a palavra?" className="min-w-0 flex-1 rounded-[12px] bg-cocoa-3 px-3 py-2 outline-none" autoFocus />
            <button type="submit" className={`${btn} bg-ember text-white`}>
              Chutar
            </button>
          </form>
        ) : (
          <p className="text-[14px] text-oat/70">{name(String(g.guesser))} está tentando adivinhar a palavra…</p>
        ))}

      {g.phase === "end" && (
        <>
          <p className="font-display text-[26px] font-bold">{g.winner === "impostor" ? "O impostor venceu! 🎭" : "A turma venceu! 🎉"}</p>
          <p className="text-[14.5px]">
            A palavra era <b>{String(g.word)}</b>
            {g.alt ? (
              <>
                {" "}
                (o impostor tinha <b>{String(g.alt)}</b>)
              </>
            ) : null}
            . Impostor: <b>{((g.impostors as string[]) ?? []).map(name).join(", ")}</b>
          </p>
          <button type="button" className={`${btn} bg-ember text-white`} onClick={() => void act(channelId, { action: "nova" })}>
            Nova rodada
          </button>
        </>
      )}
    </div>
  );
}

/* ---------------- Forca ---------------- */
const ABC = "abcdefghijklmnopqrstuvwxyz".split("");

function ForcaView({ channelId, g }: { channelId: string; g: GameView }) {
  const hits = new Set((g.hits as string[]) ?? []);
  const misses = new Set((g.misses as string[]) ?? []);
  const [word, setWord] = useState("");
  const lives = Number(g.lives);
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 text-center">
      <p className="text-[13px] font-semibold text-oat/55">Tema: {String(g.theme)}</p>
      <p className="text-[22px]" aria-label={`${lives} vidas`}>
        {"❤️".repeat(Math.max(0, lives))}
        {"🖤".repeat(Math.max(0, 6 - lives))}
      </p>
      <p className="font-mono text-[30px] font-bold tracking-[0.3em] sm:text-[38px]">{String(g.mask).replace(/ /g, "  ")}</p>
      {g.phase === "end" ? (
        <>
          <p className="font-display text-[22px] font-bold">{g.solved ? "Acertaram! 🎉" : "Enforcados 💀"}</p>
          <button type="button" className={`${btn} bg-ember text-white`} onClick={() => void act(channelId, { action: "nova" })}>
            Próxima palavra
          </button>
        </>
      ) : (
        <>
          <div className="flex max-w-lg flex-wrap justify-center gap-1.5">
            {ABC.map((l) => (
              <button
                key={l}
                type="button"
                disabled={hits.has(l) || misses.has(l)}
                onClick={() => void act(channelId, { action: "letra", text: l })}
                className={`press size-9 rounded-[10px] text-[15px] font-bold uppercase ${hits.has(l) ? "bg-emerald-600/70 text-white" : misses.has(l) ? "bg-cocoa-2 text-oat/25" : "bg-cocoa-3 hover:bg-cocoa-4"}`}
              >
                {l}
              </button>
            ))}
          </div>
          <form
            className="flex w-full max-w-sm gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (word.trim()) void act(channelId, { action: "palavra", text: word.trim() }).then(() => setWord(""));
            }}
          >
            <input value={word} onChange={(e) => setWord(e.target.value)} maxLength={60} placeholder="Palavra inteira (erro: −2 ❤️)" className="min-w-0 flex-1 rounded-[12px] bg-cocoa-3 px-3 py-2 text-[14px] outline-none" />
            <button type="submit" className={`${btn} bg-cocoa-3 hover:bg-cocoa-4`}>
              Chutar
            </button>
          </form>
        </>
      )}
    </div>
  );
}

/* ---------------- Quina ---------------- */
const MARK = ["bg-cocoa-3 text-oat/60", "bg-amber-500 text-cocoa-0", "bg-emerald-600 text-white"];

function QuinaView({ channelId, g, name }: { channelId: string; g: GameView; name: (id: string) => string }) {
  const rows = useMemo(() => (g.rows as { by: string; word: string; marks: number[] }[]) ?? [], [g.rows]);
  const tries = Number(g.tries) || 6;
  const [text, setText] = useState("");
  const keys = useMemo(() => {
    const k: Record<string, number> = {};
    for (const r of rows) r.word.split("").forEach((c, i) => (k[c] = Math.max(k[c] ?? -1, r.marks[i])));
    return k;
  }, [rows]);
  const send = () => {
    const w = text.trim();
    if (w.length !== 5) return toast("A palavra tem 5 letras.");
    void act(channelId, { action: "chute", text: w }).then((r) => r && setText(""));
  };
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3">
      <p className="text-[13px] font-semibold text-oat/55">
        Sequência: {String(g.streak)} · Recorde: {String(g.best)}
      </p>
      <div className="grid gap-1.5">
        {Array.from({ length: tries }).map((_, i) => {
          const r = rows[i];
          return (
            <div key={i} className="flex items-center gap-1.5">
              {Array.from({ length: 5 }).map((__, j) => (
                <span key={j} className={`grid size-11 place-items-center rounded-[8px] font-display text-[22px] font-bold uppercase sm:size-12 ${r ? MARK[r.marks[j]] : "border border-white/10"}`}>
                  {r?.word[j] ?? ""}
                </span>
              ))}
              <span className="w-20 truncate text-[12px] text-oat/45">{r ? name(r.by) : ""}</span>
            </div>
          );
        })}
      </div>
      {g.phase === "end" ? (
        <p className="text-center font-display text-[20px] font-bold">
          {g.solved ? "Acertaram!" : "Não foi dessa vez."} Era <span className="uppercase text-ember-2">{String(g.word)}</span>. Vem outra…
        </p>
      ) : (
        <form
          className="flex w-full gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value.replace(/[^a-zA-ZÀ-ÿ]/g, "").slice(0, 5))}
            placeholder="5 letras"
            className="min-w-0 flex-1 rounded-[12px] bg-cocoa-3 px-3 py-2 text-center font-display text-[18px] uppercase tracking-[0.3em] outline-none"
            autoFocus
          />
          <button type="submit" className={`${btn} bg-ember text-white`}>
            Chutar
          </button>
        </form>
      )}
      <div className="flex max-w-md flex-wrap justify-center gap-1">
        {ABC.map((l) => (
          <span key={l} className={`grid h-7 w-6 place-items-center rounded-[6px] text-[12px] font-bold uppercase ${keys[l] === undefined ? "bg-cocoa-3/60" : keys[l] === 0 ? "bg-cocoa-2 text-oat/25" : MARK[keys[l]]}`}>
            {l}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Adivinhe a música ---------------- */
/**
 * Toca o trecho pela IFrame API do YouTube (a mesma da música da call). O player fica invisível, mas com
 * 200x200 dentro da tela, que é o mínimo que o YouTube aceita; o botão dá o play com um clique de verdade
 * quando o navegador segura o som automático.
 */
const SNIPPET_VOL_KEY = "cdg:adivinhe-volume";
function savedSnippetVolume(): number {
  try {
    const v = Number(localStorage.getItem(SNIPPET_VOL_KEY));
    return localStorage.getItem(SNIPPET_VOL_KEY) !== null && Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 90;
  } catch {
    return 90;
  }
}

function Snippet({ videoId, start }: { videoId: string; start: number }) {
  const mount = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  // volume só deste jogo, salvo neste aparelho (vale para as próximas rodadas)
  const [volume, setVolumeState] = useState(savedSnippetVolume);
  const volumeRef = useRef(volume);
  const changeVolume = (v: number) => {
    volumeRef.current = v;
    setVolumeState(v);
    try {
      localStorage.setItem(SNIPPET_VOL_KEY, String(v));
    } catch {
      /* sem armazenamento: vale só agora */
    }
    try {
      player.current?.setVolume(v);
    } catch {
      /* player ainda carregando: o volume entra no onReady */
    }
  };
  const [state, setState] = useState<"loading" | "blocked" | "playing" | "error">("loading");
  useEffect(() => {
    let dead = false;
    const host = document.createElement("div");
    mount.current?.appendChild(host);
    loadApi()
      .then((YT) => {
        if (dead) return;
        player.current = new YT.Player(host, {
          videoId,
          width: "200",
          height: "200",
          playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3, start, end: start + 30, origin: window.location.origin },
          events: {
            onReady: (e) => {
              if (dead) return;
              e.target.setVolume(volumeRef.current);
              e.target.playVideo();
              // se em 1,5 s não começou, o navegador segurou o som: mostra o botão
              window.setTimeout(() => {
                if (!dead && player.current?.getPlayerState() !== YT_STATE.PLAYING) setState((s) => (s === "loading" ? "blocked" : s));
              }, 1500);
            },
            onStateChange: (e) => {
              if (dead) return;
              if (e.data === YT_STATE.PLAYING) setState("playing");
            },
            onError: () => !dead && setState("error"),
          },
        });
      })
      .catch(() => !dead && setState("error"));
    return () => {
      dead = true;
      try {
        player.current?.destroy();
      } catch {
        /* já foi */
      }
      player.current = null;
      host.remove();
    };
  }, [videoId, start]);
  return (
    <>
      <div ref={mount} aria-hidden className="pointer-events-none fixed bottom-0 left-0 -z-10 size-[200px] overflow-hidden opacity-0" />
      {state === "playing" ? (
        <p className="text-[48px]">🎧</p>
      ) : state === "error" ? (
        <p className="text-[14px] text-ember">Essa música não quis tocar aqui. Quem começou pode pular.</p>
      ) : (
        <button
          type="button"
          className={`${btn} bg-ember text-white`}
          onClick={() => {
            const p = player.current;
            if (!p) return;
            p.seekTo(start, true);
            p.playVideo();
          }}
        >
          {state === "loading" ? "Carregando a música…" : "▶ Tocar o trecho"}
        </button>
      )}
      {state !== "error" && (
        <label className="flex w-full max-w-[260px] items-center gap-2 text-[13px] text-oat/60">
          <span aria-hidden>{volume === 0 ? "🔇" : volume < 50 ? "🔉" : "🔊"}</span>
          <input
            type="range"
            className="range w-full text-oat"
            min={0}
            max={100}
            step={5}
            value={volume}
            style={{ ["--fill" as string]: `${volume}%` }}
            onChange={(e) => changeVolume(Number(e.target.value))}
            aria-label="Volume da música do jogo"
          />
          <span className="w-9 text-right tabular-nums">{volume}%</span>
        </label>
      )}
    </>
  );
}

function MusicaView({ channelId, g, name }: { channelId: string; g: GameView; name: (id: string) => string }) {
  const [text, setText] = useState("");
  const [miss, setMiss] = useState(false);
  const videoId = typeof g.video_id === "string" && /^[A-Za-z0-9_-]{11}$/.test(g.video_id) ? g.video_id : undefined;
  const answer = g.answer as { title: string; author: string } | undefined;
  const got = (g.got as string[]) ?? [];
  const start = Math.max(0, Math.floor(Number(g.start) || 0));
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 text-center">
      <p className="text-[13px] font-semibold text-oat/55">
        Música {String(g.round)} de {String(g.rounds)}
      </p>
      {/* o trecho toca escondido: o título só aparece no fim da rodada */}
      {g.phase === "play" && videoId && <Snippet key={`${videoId}-${String(g.round)}`} videoId={videoId} start={start} />}
      {g.phase === "play" && (
        <>
          {g.you_got ? (
            <p className="font-display text-[20px] font-bold text-emerald-400">Você acertou! Espere os outros…</p>
          ) : (
            <form
              className="flex w-full gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!text.trim()) return;
                void act(channelId, { action: "chute", text: text.trim() }).then((r) => {
                  if (r && r.ok === false) {
                    setMiss(true);
                    window.setTimeout(() => setMiss(false), 900);
                  }
                  setText("");
                });
              }}
            >
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={80}
                placeholder="Nome da música"
                className={`min-w-0 flex-1 rounded-[12px] bg-cocoa-3 px-3 py-2 outline-none ${miss ? "ring-2 ring-ember" : ""}`}
                autoFocus
              />
              <button type="submit" className={`${btn} bg-ember text-white`}>
                Chutar
              </button>
            </form>
          )}
        </>
      )}
      {answer && (
        <div className="rounded-[14px] bg-cocoa-3 px-5 py-3">
          <p className="text-[12.5px] text-oat/50">Era</p>
          <p className="font-display text-[20px] font-bold">{answer.title}</p>
          <p className="text-[13px] text-oat/60">{answer.author}</p>
        </div>
      )}
      {got.length > 0 && <p className="text-[13.5px] text-oat/70">Acertaram: {got.map(name).join(", ")}</p>}
      {g.phase === "end" && <p className="font-display text-[22px] font-bold">Fim de jogo! 🏁</p>}
    </div>
  );
}

/* ---------------- Onde foi isso? ---------------- */
interface Pin {
  user_id: string;
  lat: number;
  lon: number;
  year: number | null;
  km: number;
  points: number;
}

function usePhoto(path: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path || !/^\/calls\/\d+\/minigame\/foto\/[\w-]+\/\d+$/.test(path)) return;
    let alive = true;
    let made: string | null = null;
    // a foto exige login (e estar na call): baixa com o token e mostra como blob
    void (async () => {
      try {
        const { API_URL, getToken } = await import("@/lib/api");
        const token = getToken();
        const r = await fetch(API_URL + path, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include" });
        if (!r.ok || !alive) return;
        made = URL.createObjectURL(await r.blob());
        setUrl(made);
      } catch {
        /* sem foto: a rodada segue */
      }
    })();
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
      setUrl(null);
    };
  }, [path]);
  return url;
}

function MundoView({ channelId, g, me, name }: { channelId: string; g: GameView; me: string; name: (id: string) => string }) {
  const photo = usePhoto(g.image as string | undefined);
  const withYear = !!g.with_year;
  const mine = g.mine as { lat: number; lon: number; year: number | null } | undefined;
  const ans = g.answer as { lat: number; lon: number; year: number | null; artist: string; license: string; page: string } | undefined;
  const results = useMemo(() => (g.results as Pin[]) ?? [], [g.results]);
  const round = Number(g.round);
  // o pino vale só para a rodada em que foi posto (rodada nova = mapa limpo)
  const [picked, setPicked] = useState<{ round: number; at: [number, number] } | null>(null);
  const pin = picked && picked.round === round ? picked.at : null;
  const [year, setYear] = useState(1990);
  const thisYear = new Date().getFullYear();
  const answer = useMemo<[number, number] | null>(() => (ans ? [ans.lat, ans.lon] : null), [ans]);
  const shown = useMemo<[number, number] | null>(() => (g.phase === "play" ? (pin ?? (mine ? [mine.lat, mine.lon] : null)) : null), [g.phase, pin, mine]);
  const others = useMemo(
    () => (g.phase !== "play" ? results.map((r) => ({ lat: r.lat, lon: r.lon, label: `${name(r.user_id)}: ${r.points}`, me: r.user_id === me })) : []),
    [g.phase, results, name, me],
  );
  return (
    <div className="grid h-full min-h-[420px] gap-3 lg:grid-cols-2">
      <div className="relative min-h-[220px] overflow-hidden rounded-[14px] bg-black">
        {photo ? (
          // blob: local, já baixado com login; o <img> do Next não serve aqui
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="Foto da rodada" className="absolute inset-0 size-full object-contain" />
        ) : (
          <p className="grid h-full place-items-center px-6 text-center text-oat/50">
            {g.phase === "end" && !round ? "Sem fotos desta vez." : g.phase === "loading" ? "Separando as fotos…" : "Carregando foto…"}
          </p>
        )}
        {round > 0 && (
          <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[12px]">
            Foto {round} de {String(g.rounds)}
          </span>
        )}
      </div>
      <div className="flex min-h-[260px] flex-col gap-2">
        <WorldMap className="min-h-[220px] flex-1" pin={shown} onPick={g.phase === "play" ? (lat, lon) => setPicked({ round, at: [lat, lon] }) : undefined} answer={answer} others={others} />
        {g.phase === "play" && (
          <div className="flex flex-wrap items-center gap-2">
            {withYear && (
              <label className="flex flex-1 items-center gap-2 text-[13.5px]">
                Ano
                <Barra min={1850} max={thisYear} value={year} onChange={(e) => setYear(Number(e.target.value))} className="flex-1 text-oat" />
                <b className="w-12 tabular-nums">{year}</b>
              </label>
            )}
            <button
              type="button"
              disabled={!pin}
              className={`${btn} bg-ember text-white disabled:opacity-40`}
              onClick={() => pin && void act(channelId, { action: "chute", lat: pin[0], lon: pin[1], year: withYear ? year : undefined })}
            >
              {mine ? "Mudar chute" : "Confirmar"}
            </button>
            <span className="text-[12.5px] text-oat/50">{((g.guessed as string[]) ?? []).length} já chutaram</span>
          </div>
        )}
        {ans && (
          <div className="rounded-[12px] bg-cocoa-3 p-3 text-[13.5px]">
            {ans.year && (
              <p>
                Ano: <b>{ans.year}</b>
              </p>
            )}
            <ol className="mt-1 space-y-0.5">
              {results.map((r) => (
                <li key={r.user_id} className="flex justify-between gap-2">
                  <span className="truncate">{name(r.user_id)}</span>
                  <span className="tabular-nums text-oat/70">
                    {r.km.toLocaleString("pt-BR")} km{r.year ? ` · ${r.year}` : ""} · <b className="text-oat">{r.points}</b>
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-[11.5px] text-oat/45">
              Foto: {ans.artist}
              {ans.license ? ` (${ans.license})` : ""} ·{" "}
              {/^https:\/\/commons\.wikimedia\.org\//.test(ans.page) ? (
                <a href={ans.page} target="_blank" rel="noreferrer noopener" className="underline">
                  Wikimedia Commons
                </a>
              ) : (
                "Wikimedia Commons"
              )}
            </p>
            {g.phase === "reveal" && (
              <button type="button" className={`${btn} mt-2 bg-cocoa-4`} onClick={() => void act(channelId, { action: "proxima" })}>
                Próxima foto
              </button>
            )}
          </div>
        )}
        {g.phase === "end" && round > 0 && <p className="font-display text-[22px] font-bold">Fim de jogo! 🏁</p>}
      </div>
    </div>
  );
}

/** Mapa-múndi (OpenStreetMap via Leaflet). Carrega só quando o jogo abre. */
function WorldMap({
  className,
  pin,
  onPick,
  answer,
  others,
}: {
  className?: string;
  pin: [number, number] | null;
  onPick?: (lat: number, lon: number) => void;
  answer: [number, number] | null;
  others: { lat: number; lon: number; label: string; me: boolean }[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<import("leaflet").Map | null>(null);
  const layer = useRef<import("leaflet").LayerGroup | null>(null);
  const lib = useRef<typeof import("leaflet") | null>(null);
  const pick = useRef(onPick);
  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let dead = false;
    void (async () => {
      const leaflet = await import("leaflet");
      await import("leaflet/dist/leaflet.css");
      if (dead || !box.current) return;
      lib.current = leaflet;
      const m = leaflet.map(box.current, { worldCopyJump: true, minZoom: 1 }).setView([15, 0], 1);
      leaflet
        // mapa da Esri: não pede chave nem Referer. (O OpenStreetMap bloqueava o app com 403 e a CARTO
        // passou a exigir chave; o site inteiro manda no-referrer)
        .tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
          maxZoom: 18,
          referrerPolicy: "strict-origin-when-cross-origin",
          attribution:
            'Mapa &copy; <a href="https://www.esri.com" target="_blank" rel="noreferrer">Esri</a>, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
        })
        .addTo(m);
      m.on("click", (e: import("leaflet").LeafletMouseEvent) => {
        const ll = e.latlng.wrap();
        pick.current?.(ll.lat, ll.lng);
      });
      map.current = m;
      layer.current = leaflet.layerGroup().addTo(m);
      setReady(true);
    })();
    return () => {
      dead = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const leaflet = lib.current;
    const group = layer.current;
    if (!ready || !leaflet || !group) return;
    group.clearLayers();
    const dot = (color: string, size = 14) =>
      leaflet.divIcon({ className: "", iconSize: [size, size], html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px #0008"></span>` });
    if (pin) leaflet.marker(pin, { icon: dot("#e8743b", 16) }).addTo(group);
    if (answer) {
      leaflet.marker(answer, { icon: dot("#22c55e", 18) }).addTo(group).bindTooltip("Aqui!", { permanent: true, direction: "top" });
      for (const o of others) {
        // o nome vai como texto puro (o Leaflet trata string como HTML): escapa antes
        const label = o.label.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
        leaflet.marker([o.lat, o.lon], { icon: dot(o.me ? "#e8743b" : "#60a5fa") }).addTo(group).bindTooltip(label);
        leaflet.polyline([[o.lat, o.lon], answer], { color: "#ffffff88", weight: 1.5, dashArray: "4 4" }).addTo(group);
      }
      map.current?.fitBounds(leaflet.latLngBounds([answer, ...others.map((o) => [o.lat, o.lon] as [number, number])]).pad(0.3), { maxZoom: 6 });
    }
  }, [ready, pin, answer, others]);

  // isolate: as camadas do Leaflet (z-index 400 a 1000) ficam presas aqui dentro e não passam por cima das janelas do app
  return <div ref={box} className={`relative isolate z-0 overflow-hidden rounded-[14px] bg-cocoa-3 ${className ?? ""}`} style={{ cursor: onPick ? "crosshair" : undefined }} />;
}

/* ---------------- Telepatia ---------------- */
type Time = "azul" | "amarelo";
const TIMES: Time[] = ["azul", "amarelo"];
const TIME_COR: Record<Time, string> = { azul: "#5865f2", amarelo: "#f0b232" };
const TIME_NOME: Record<Time, string> = { azul: "Azul", amarelo: "Amarelo" };

interface Carta {
  word: string;
  open: string | null;
  key?: string;
}
interface Lance {
  type: "dica" | "toque" | "mestre" | "pulou";
  team: Time;
  word?: string;
  n?: number | null;
  by?: string;
  key?: string;
}

/** Cor da carta aberta (ou da chave, que só o telepata vê). */
function cartaCor(k: string): { bg: string; fg: string } {
  if (k === "azul" || k === "amarelo") return { bg: TIME_COR[k], fg: k === "amarelo" ? "#111214" : "#ffffff" };
  if (k === "bomba") return { bg: "#111214", fg: "#f2f3f5" };
  return { bg: "#4e5058", fg: "#dbdee1" };
}

function TelepatiaView({ channelId, g, me, name }: { channelId: string; g: GameView; me: string; name: (id: string) => string }) {
  const teams = (g.teams as Record<Time, string[]>) ?? { azul: [], amarelo: [] };
  const masters = (g.masters as Record<Time, string | null>) ?? { azul: null, amarelo: null };
  const mine = (g.my_team as Time | null) ?? null;
  const seer = !!g.seer;
  const turn = g.turn as Time;
  const clue = g.clue as { word: string; n: number | null; team: Time } | null;
  const cards = (g.cards as Carta[]) ?? [];
  const remaining = g.remaining as Record<Time, number> | null;
  const log = (g.log as Lance[]) ?? [];
  const host = g.host_id === me;
  const [word, setWord] = useState("");
  const [n, setN] = useState("1");
  // a carta escolhida vale só enquanto a fase, a vez e as cartas abertas são as mesmas
  const pickKey = `${g.phase}:${turn}:${cards.filter((c) => c.open).length}`;
  const [picked, setPicked] = useState<{ key: string; i: number | null }>({ key: pickKey, i: null });
  const pick = picked.key === pickKey ? picked.i : null;
  const setPick = (i: number | null) => setPicked({ key: pickKey, i });
  const canTouch = g.phase === "guess" && mine === turn && !seer;

  if (g.phase === "teams") {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <p className="text-center text-[14px] text-oat/65">
          Cada time tem um <b>telepata</b>: só ele vê de quem é cada palavra. Na vez do time, ele dá uma dica de <b>uma palavra</b> e um número; o time tenta achar as suas. Quem tocar na <b>bomba</b> perde na hora.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {TIMES.map((t) => (
            <section key={t} className="rounded-[16px] bg-cocoa-3 p-4" style={{ boxShadow: `inset 0 3px 0 ${TIME_COR[t]}` }}>
              <p className="mb-2 flex items-center gap-2 font-display text-[18px] font-semibold">
                <span aria-hidden className="size-3 rounded-full" style={{ background: TIME_COR[t] }} />
                Time {TIME_NOME[t]}
              </p>
              <ul className="mb-3 space-y-1">
                {teams[t].map((id) => (
                  <li key={id} className={`flex items-center gap-2 rounded-[10px] px-2 py-1 text-[14px] ${id === me ? "bg-cocoa-4 font-semibold" : ""}`}>
                    <span className="truncate">{name(id)}</span>
                    {masters[t] === id && (
                      <span className="ml-auto flex items-center gap-1 text-[12px] text-oat/60">
                        <Eye className="size-3.5" /> telepata
                      </span>
                    )}
                  </li>
                ))}
                {teams[t].length === 0 && <li className="px-2 text-[13px] text-oat/40">Ninguém ainda</li>}
              </ul>
              <div className="flex flex-wrap gap-1.5">
                {mine !== t && (
                  <button type="button" className={`${btn} bg-cocoa-4 hover:brightness-110`} onClick={() => void act(channelId, { action: "entrar", target: t })}>
                    Entrar
                  </button>
                )}
                {mine === t && masters[t] !== me && (
                  <button type="button" className={`${btn} bg-cocoa-4 hover:brightness-110`} onClick={() => void act(channelId, { action: "mestre" })}>
                    Ser o telepata
                  </button>
                )}
                {mine === t && masters[t] === me && (
                  <button type="button" className={`${btn} text-oat/60 hover:bg-cocoa-4`} onClick={() => void act(channelId, { action: "mestre" })}>
                    Deixar de ser telepata
                  </button>
                )}
              </div>
            </section>
          ))}
        </div>
        <div className="flex flex-col items-center gap-1.5">
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className={`${btn} bg-cocoa-3 hover:bg-cocoa-4`} onClick={() => void act(channelId, { action: "sortear" })}>
              Sortear times
            </button>
            <button type="button" className={`${btn} bg-ember text-white`} onClick={() => void act(channelId, { action: "comecar" })}>
              Começar
            </button>
          </div>
          <p className="text-center text-[12.5px] text-oat/45">
            {host ? "Cada time precisa de pelo menos 2 pessoas. Sem telepata escolhido, o jogo sorteia um." : `${name(g.host_id)} abriu o jogo e dá a largada.`}
          </p>
        </div>
      </div>
    );
  }

  const turnName = `Time ${TIME_NOME[turn]}`;
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-3">
      <div className="flex flex-wrap items-center justify-center gap-2 text-[14px]">
        {TIMES.map((t) => (
          <span key={t} className={`flex items-center gap-2 rounded-full px-3 py-1 font-semibold ${g.phase !== "end" && turn === t ? "bg-cocoa-4" : "bg-cocoa-3 text-oat/60"}`}>
            <span aria-hidden className="size-2.5 rounded-full" style={{ background: TIME_COR[t] }} />
            {TIME_NOME[t]}
            <span className="tabular-nums">{remaining?.[t] ?? 0}</span>
            {mine === t && <span className="text-[11px] font-normal text-oat/50">seu time</span>}
          </span>
        ))}
      </div>

      {g.phase === "end" ? (
        <div className="pop-in text-center">
          <p className="font-display text-[26px] font-bold" style={{ color: TIME_COR[g.winner as Time] }}>
            Time {TIME_NOME[g.winner as Time]} venceu!
          </p>
          <p className="text-[14px] text-oat/65">{String(g.result || "")}</p>
        </div>
      ) : g.phase === "clue" ? (
        seer && mine === turn ? (
          <form
            className="mx-auto flex w-full max-w-md flex-wrap items-center justify-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const w = word.trim();
              if (!w) return;
              void act(channelId, { action: "dica", text: w, target: n }).then((r) => r && setWord(""));
            }}
          >
            <input
              value={word}
              onChange={(e) => setWord(e.target.value.replace(/\s/g, ""))}
              maxLength={24}
              placeholder="Sua dica (uma palavra)"
              className="min-w-0 flex-1 rounded-[12px] bg-cocoa-3 px-3 py-2 outline-none"
              autoFocus
            />
            <Lista value={n} onChange={(e) => setN(e.target.value)} className="rounded-[12px] bg-cocoa-3 px-2 py-2 outline-none" aria-label="Quantas palavras">
              {["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"].map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
              <option value="inf">∞</option>
            </Lista>
            <button type="submit" className={`${btn} bg-ember text-white`}>
              Dar dica
            </button>
          </form>
        ) : (
          <p className="text-center text-[14px] text-oat/65">
            {seer ? "O outro telepata está pensando na dica…" : `O telepata do ${turnName} (${masters[turn] ? name(masters[turn]!) : "?"}) está pensando na dica…`}
          </p>
        )
      ) : (
        clue && (
          <div className="flex flex-wrap items-center justify-center gap-3">
            <span className="rounded-[12px] px-4 py-1.5 font-display text-[22px] font-bold" style={{ background: TIME_COR[clue.team], color: clue.team === "amarelo" ? "#111214" : "#fff" }}>
              {clue.word} · {clue.n === null || clue.n === 0 ? "∞" : clue.n}
            </span>
            <span className="text-[13px] text-oat/55">{Number(g.left) >= 25 ? "Toques à vontade" : `${String(g.left)} toque${Number(g.left) === 1 ? "" : "s"} restante${Number(g.left) === 1 ? "" : "s"}`}</span>
            {canTouch && Number(g.guessed) > 0 && (
              <button type="button" className={`${btn} bg-cocoa-3 hover:bg-cocoa-4`} onClick={() => void act(channelId, { action: "passar" })}>
                Passar a vez
              </button>
            )}
          </div>
        )
      )}

      <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
        {cards.map((c, i) => {
          const shown = c.open ?? (g.phase === "end" ? c.key : null);
          const style = shown ? cartaCor(shown) : null;
          const hint = !c.open && c.key && g.phase !== "end" ? c.key : null;
          const chosen = pick === i;
          return (
            <button
              key={i}
              type="button"
              disabled={!canTouch || !!c.open}
              onClick={() => {
                if (!chosen) return setPick(i);
                setPick(null);
                void act(channelId, { action: "toque", target: String(i) });
              }}
              className={`relative grid min-h-[52px] place-items-center rounded-[12px] px-1 py-3 text-center font-display text-[13px] font-semibold uppercase leading-tight tracking-wide transition sm:min-h-[68px] sm:text-[15px] ${
                c.open ? "opacity-90" : g.phase === "end" ? "opacity-60" : canTouch ? "press hover:brightness-110" : ""
              } ${chosen ? "ring-2 ring-oat" : ""}`}
              style={
                style
                  ? { background: style.bg, color: style.fg }
                  : hint
                    ? { background: "var(--color-cocoa-3)", boxShadow: `inset 0 0 0 2px ${cartaCor(hint).bg === "#111214" ? "#da373c" : cartaCor(hint).bg}` }
                    : { background: "var(--color-cocoa-3)" }
              }
              title={hint ? (hint === "bomba" ? "Bomba!" : hint === "neutra" ? "Neutra" : `Do time ${TIME_NOME[hint as Time]}`) : undefined}
            >
              {c.key === "bomba" && (c.open || seer || g.phase === "end") && <span aria-hidden className="absolute right-1 top-0.5 text-[11px]">💣</span>}
              <span>{c.word}</span>
              {chosen && <span className="absolute inset-x-0 bottom-0.5 text-[10px] normal-case tracking-normal text-oat/70">clique de novo</span>}
            </button>
          );
        })}
      </div>

      {log.some((l) => l.type === "dica") && (
        <div className="flex flex-wrap justify-center gap-1.5 text-[12.5px]">
          {log
            .filter((l) => l.type === "dica")
            .slice(-10)
            .map((l, i) => (
              <span key={i} className="flex items-center gap-1 rounded-full bg-cocoa-3 px-2.5 py-0.5">
                <span aria-hidden className="size-2 rounded-full" style={{ background: TIME_COR[l.team] }} />
                {l.word} · {l.n === null || l.n === 0 ? "∞" : l.n}
              </span>
            ))}
        </div>
      )}
      {g.phase === "end" && (
        <button type="button" className={`${btn} mx-auto bg-ember text-white`} onClick={() => void act(channelId, { action: "nova" })}>
          Nova partida
        </button>
      )}
    </div>
  );
}
