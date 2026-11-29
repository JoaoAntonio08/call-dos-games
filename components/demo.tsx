"use client";

// Sala de demonstração: o app por dentro, sem conta e sem servidor.
// Tudo roda aqui no navegador: as mensagens ficam só na memória e somem ao sair da página.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Hash, Mic, MicOff, MonitorUp, PhoneOff, Send, Volume2 } from "lucide-react";
import { prefersReducedMotion } from "@/lib/aparencia";

type Msg = { id: number; who: string; color: string; text: string; at: string };
type Place = { kind: "text"; name: string } | { kind: "voice"; name: string };

const PEOPLE: Record<string, string> = { Ana: "#5865f2", Beto: "#23a55a", Caio: "#f0b232", Duda: "#eb459e", Você: "#7884f6" };
const hhmm = () => "hoje às " + new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

const SEED: Record<string, [string, string][]> = {
  geral: [
    ["Ana", "chegou a sexta"],
    ["Beto", "quem topa uma call mais tarde?"],
    ["Duda", "eu, depois das 22h"],
  ],
  jogos: [
    ["Caio", "atualizaram o mapa novo"],
    ["Ana", "vou compartilhar a tela pra vocês verem"],
  ],
  memes: [["Beto", "o quack do soundboard não cansa"]],
};

const REPLIES = ["boa", "kkkkk", "fechou, 22h então", "alguém traz o lanche", "manda na call", "isso é verdade"];

let nextId = 1;
const seed = (ch: string): Msg[] => (SEED[ch] ?? []).map(([who, text], i) => ({ id: nextId++, who, color: PEOPLE[who], text, at: `ontem às 21:${String(30 + i * 4).padStart(2, "0")}` }));

export function Demo() {
  const [place, setPlace] = useState<Place>({ kind: "text", name: "geral" });
  const [msgs, setMsgs] = useState<Record<string, Msg[]>>(() => ({ geral: seed("geral"), jogos: seed("jogos"), memes: seed("memes") }));
  const [inCall, setInCall] = useState(false);

  return (
    <main className="flex h-dvh flex-col bg-cocoa-1 text-oat">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 bg-ember px-4 py-2 text-[13.5px]">
        <span className="font-semibold">Isto é uma demonstração. Nada aqui é salvo nem enviado para ninguém.</span>
        <span className="ml-auto flex gap-2">
          <Link href="/" className="rounded-[8px] px-3 py-1 font-semibold hover:bg-oat/15">
            Voltar
          </Link>
          <Link href="/criar-conta" className="rounded-[8px] bg-oat px-3 py-1 font-semibold text-ember">
            Criar conta
          </Link>
        </span>
      </div>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[232px] shrink-0 flex-col bg-cocoa-2 md:flex">
          <p className="border-b border-cocoa-0/60 px-4 py-3 font-display text-[17px]">Turma do jogo</p>
          <Places place={place} setPlace={setPlace} inCall={inCall} />
        </aside>
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="border-b border-cocoa-0/60 md:hidden">
            <div className="flex gap-1 overflow-x-auto px-2 py-2">
              {(["geral", "jogos", "memes"] as const).map((c) => (
                <button key={c} type="button" onClick={() => setPlace({ kind: "text", name: c })} className={`press shrink-0 rounded-[8px] px-3 py-1.5 text-[13.5px] ${place.kind === "text" && place.name === c ? "bg-cocoa-4" : "text-oat/60"}`}>
                  # {c}
                </button>
              ))}
              <button type="button" onClick={() => setPlace({ kind: "voice", name: "Sala de estar" })} className={`press shrink-0 rounded-[8px] px-3 py-1.5 text-[13.5px] ${place.kind === "voice" ? "bg-cocoa-4" : "text-oat/60"}`}>
                Sala de estar
              </button>
            </div>
          </div>
          {place.kind === "text" ? (
            <Chat
              key={place.name}
              channel={place.name}
              list={msgs[place.name] ?? []}
              add={(m) => setMsgs((all) => ({ ...all, [place.name]: [...(all[place.name] ?? []), m] }))}
            />
          ) : (
            <Call inCall={inCall} setInCall={setInCall} />
          )}
        </section>
      </div>
    </main>
  );
}

function Places({ place, setPlace, inCall }: { place: Place; setPlace: (p: Place) => void; inCall: boolean }) {
  const item = (active: boolean) => `press flex w-full items-center gap-1.5 rounded-[6px] px-2 py-1.5 text-left text-[14.5px] ${active ? "bg-cocoa-4 text-oat" : "text-oat/55 hover:bg-cocoa-3 hover:text-oat"}`;
  return (
    <nav className="space-y-0.5 p-2">
      <p className="px-2 pb-1 pt-2 text-[12px] font-semibold uppercase tracking-wide text-oat/40">Texto</p>
      {["geral", "jogos", "memes"].map((c) => (
        <button key={c} type="button" onClick={() => setPlace({ kind: "text", name: c })} className={item(place.kind === "text" && place.name === c)}>
          <Hash className="size-4 text-oat/40" /> {c}
        </button>
      ))}
      <p className="px-2 pb-1 pt-4 text-[12px] font-semibold uppercase tracking-wide text-oat/40">Voz</p>
      <button type="button" onClick={() => setPlace({ kind: "voice", name: "Sala de estar" })} className={item(place.kind === "voice")}>
        <Volume2 className="size-4 text-oat/40" /> Sala de estar
      </button>
      <ul className="ml-7 space-y-1 py-1 text-[13px] text-oat/60">
        {["Ana", "Caio", ...(inCall ? ["Você"] : [])].map((n) => (
          <li key={n} className="flex items-center gap-1.5">
            <span className="size-4 rounded-full" style={{ background: PEOPLE[n] }} /> {n}
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Chat({ channel, list, add }: { channel: string; list: Msg[]; add: (m: Msg) => void }) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  // chaves: no Chrome novo o scrollIntoView devolve uma Promise, e o React acharia que é a limpeza
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [list.length]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  function send() {
    const t = text.trim().slice(0, 300);
    if (!t) return;
    add({ id: nextId++, who: "Você", color: PEOPLE["Você"], text: t, at: hhmm() });
    setText("");
    const names = ["Ana", "Beto", "Caio", "Duda"];
    const who = names[Math.floor(Math.random() * names.length)];
    timers.current.push(
      window.setTimeout(() => add({ id: nextId++, who, color: PEOPLE[who], text: REPLIES[Math.floor(Math.random() * REPLIES.length)], at: hhmm() }), 1200),
    );
  }

  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-cocoa-0/60 px-4">
        <Hash className="size-5 text-oat/40" /> <span className="font-semibold">{channel}</span>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {list.map((m) => (
          <div key={m.id} className="flex gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full font-display text-[17px]" style={{ background: m.color }}>
              {m.who[0]}
            </span>
            <div className="min-w-0">
              <p className="text-[14.5px]">
                <b style={{ color: m.color }}>{m.who}</b> <span className="ml-1 text-[12px] text-oat/40">{m.at}</span>
              </p>
              <p className="break-words text-[15px] text-oat/85">{m.text}</p>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form
        className="shrink-0 p-4 pt-0"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <div className="flex items-center gap-2 rounded-[10px] bg-cocoa-3 px-3">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder={`Mensagem em #${channel}`} className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-oat/35" aria-label="Mensagem" />
          <button type="submit" aria-label="Enviar" className="press rounded-md p-1.5 text-oat/60 hover:text-oat">
            <Send className="size-4" />
          </button>
        </div>
      </form>
    </>
  );
}

const SOUNDS = ["quack", "bruh", "aplausos", "suspense"];

function Call({ inCall, setInCall }: { inCall: boolean; setInCall: (v: boolean) => void }) {
  const [muted, setMuted] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [speaker, setSpeaker] = useState(0);
  const [played, setPlayed] = useState<string | null>(null);
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const id = window.setInterval(() => setSpeaker((s) => (s + 1) % 3), 1500);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (!played) return;
    const t = window.setTimeout(() => setPlayed(null), 1400);
    return () => window.clearTimeout(t);
  }, [played]);

  const people = ["Ana", "Caio", ...(inCall ? ["Você"] : [])];
  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-cocoa-0/60 px-4">
        <Volume2 className="size-5 text-oat/40" /> <span className="font-semibold">Sala de estar</span>
        {played && <span className="loop-in ml-auto rounded-full bg-ember px-2.5 py-0.5 text-[12.5px] font-semibold">tocou: {played}</span>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto bg-cocoa-0 p-4">
        <div className="mx-auto grid max-w-[900px] gap-3 sm:grid-cols-2">
          {people.map((n, i) => {
            const me = n === "Você";
            const talking = me ? !muted && speaker === 2 : speaker === i;
            const screen = me && sharing;
            return (
              <div
                key={n}
                className="relative grid aspect-video place-items-center overflow-hidden rounded-[14px] transition-shadow duration-300"
                style={{ background: `color-mix(in srgb, ${PEOPLE[n]} 22%, #27282c)`, boxShadow: talking ? "0 0 0 3px #23a55a" : undefined }}
              >
                {screen ? (
                  <div className="absolute inset-0 grid place-items-center bg-[#1b2233] text-[14px] text-oat/60">Sua tela apareceria aqui, até 4K e 60 fps</div>
                ) : (
                  <span className="grid size-16 place-items-center rounded-full font-display text-[26px]" style={{ background: PEOPLE[n] }}>
                    {n[0]}
                  </span>
                )}
                <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-cocoa-0/75 px-2.5 py-0.5 text-[12.5px] font-semibold">
                  {me && muted ? <MicOff className="size-3.5 text-rust" /> : <Mic className="size-3.5 text-oat/60" />} {n}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-cocoa-0/60 p-3">
        {inCall ? (
          <>
            <button type="button" onClick={() => setMuted((m) => !m)} className={`press grid size-11 place-items-center rounded-full ${muted ? "bg-rust" : "bg-cocoa-4"}`} aria-label={muted ? "Ligar microfone" : "Desligar microfone"}>
              {muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
            </button>
            <button type="button" onClick={() => setSharing((v) => !v)} className={`press grid size-11 place-items-center rounded-full ${sharing ? "bg-moss" : "bg-cocoa-4"}`} aria-label="Compartilhar tela">
              <MonitorUp className="size-5" />
            </button>
            {SOUNDS.map((s) => (
              <button key={s} type="button" onClick={() => setPlayed(s)} className="press rounded-[10px] bg-cocoa-4 px-3 py-2 text-[13px] font-semibold hover:bg-cocoa-5">
                {s}
              </button>
            ))}
            <button type="button" onClick={() => (setInCall(false), setSharing(false))} className="press grid size-11 place-items-center rounded-full bg-rust" aria-label="Sair da call">
              <PhoneOff className="size-5" />
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setInCall(true)} className="btn-ember h-11 px-6 text-[15px]">
            Entrar na call
          </button>
        )}
      </div>
    </>
  );
}
