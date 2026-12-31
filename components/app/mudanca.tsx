"use client";

// Assistente de quem já tem a turma no Discord: canais, primeira noite e recado pronto.
// Nada é mandado para ninguém de lá: a pessoa copia o recado e cola onde quiser.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Copy, Hash, KeyRound, Link2, Lock, Volume2 } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { firstPick, invitation, modeFor } from "@/lib/mudanca";
import { useStore } from "@/lib/store";
import type { Server } from "@/lib/types";
import { closeModal, openModal, toast } from "@/lib/ui";
import { CloseButton, FormError, Modal } from "./bits";
import type { TemplatePreview } from "./modals";
import { localInput, nextFriday } from "./noites";
import { Quando } from "./seletores";

const STEPS = ["A casa", "Os canais", "A noite", "O recado"];

export function Mudanca() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [house, setHouse] = useState<Server | null>(null);
  const [preview, setPreview] = useState<TemplatePreview | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [when, setWhen] = useState(() => localInput(nextFriday()));
  const [night, setNight] = useState<Date | null>(null);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await job();
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };

  const start = () =>
    run(async () => {
      let s = house;
      // se o link do modelo falhar, tentar de novo usa a mesma casa em vez de criar outra
      if (!s) {
        s = await api<Server>("/servers", { json: { name: name.trim() } });
        const made = s;
        setHouse(made);
        useStore.setState((st) => ({ servers: { ...st.servers, [made.id]: made }, serverOrder: st.serverOrder.includes(made.id) ? st.serverOrder : [...st.serverOrder, made.id] }));
      }
      if (!code.trim()) return setStep(2);
      const p = await api<TemplatePreview>(`/servers/${s.id}/discord-template/preview`, { json: { template: code.trim() } });
      setPreview(p);
      setPicked(firstPick(p.channels));
      setStep(1);
    });

  const bring = () =>
    run(async () => {
      if (picked.length)
        await api(`/servers/${house!.id}/discord-template/import`, { json: { template: code.trim(), selected: picked, mode: modeFor(preview!.channels, picked), fingerprint: preview!.fingerprint } });
      setStep(2);
    });

  const invite = async (at: Date | null) => {
    const r = await api<{ code: string }>(`/servers/${house!.id}/invites`, { json: { expires_hours: 168 } });
    setLink(`${location.origin}/convite/${r.code}`);
    setNight(at);
    setStep(3);
  };
  const book = () =>
    run(async () => {
      const at = new Date(when);
      if (Number.isNaN(at.getTime())) throw new Error("Escolha o dia e a hora.");
      // os canais podem ter acabado de mudar: pega a lista de agora
      const s = await api<Server>(`/servers/${house!.id}`);
      const voice = s.channels.find((c) => c.type === "voice");
      if (!voice) throw new Error("A casa ainda não tem sala de voz. Crie uma e marque a noite em Noite da turma.");
      await api(`/servers/${s.id}/noites`, {
        json: { title: "Noite da Mudança", description: "A primeira noite da turma na casa nova.", starts_at: at.toISOString(), duration_min: 180, weekly: false, voice_channel_id: voice.id, text_channel_id: s.channels.find((c) => c.type === "text")?.id ?? null, activity: "mudanca", media_url: "", remind_min: 60 },
      });
      await invite(at);
    });

  const text = house ? invitation(house.name, link, night) : "";
  const leave = (then?: () => void) => {
    closeModal();
    if (house) router.push(`/app/s/${house.id}`);
    then?.();
  };

  return (
    <Modal open onClose={() => leave()} label="Mudança do Discord" className="w-[min(560px,100%)]">
      <div className="p-6">
        <div className="flex items-center gap-3">
          <ol className="flex flex-1 gap-1.5" aria-label={`Passo ${step + 1} de ${STEPS.length}`}>
            {STEPS.map((s, i) => (
              <li key={s} aria-current={i === step ? "step" : undefined} className={`flex-1 border-t-[3px] pt-1.5 text-[12px] font-semibold ${i <= step ? "border-honey text-oat/80" : "border-oat/10 text-oat/35"}`}>
                {s}
              </li>
            ))}
          </ol>
          <CloseButton onClick={() => leave()} />
        </div>

        {step === 0 && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
          >
            <h2 className="mt-5 font-display text-[30px] leading-tight">Mudança sem encaixotar nada</h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-oat/60">O servidor de lá continua como está. Você só leva a planta: os nomes dos canais e das salas.</p>
            <label className="mt-5 block">
              <span className="mb-1.5 block text-[13px] font-semibold text-oat/70">Nome da casa</span>
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={48} placeholder="O mesmo de lá, se quiser" disabled={!!house} autoFocus required />
            </label>
            <label className="mt-4 block">
              <span className="mb-1.5 block text-[13px] font-semibold text-oat/70">Link do modelo (opcional)</span>
              <input className="field" value={code} onChange={(e) => setCode(e.target.value)} placeholder="https://discord.new/…" />
            </label>
            <p className="mt-2 text-[13px] leading-relaxed text-oat/50">
              No Discord, em Configurações do servidor, abra <b className="text-oat/75">Modelo do servidor</b>, gere o modelo e copie o link. Sem ele, a casa começa com os canais básicos.
            </p>
            <FormError>{error}</FormError>
            {house && error && <p className="mt-2 text-[13px] text-oat/60">A casa já foi criada. Confira o link, ou apague ele para seguir sem os canais de lá.</p>}
            <Next busy={busy}>{code.trim() ? "Ver os canais" : "Continuar"}</Next>
          </form>
        )}

        {step === 1 && preview && (
          <>
            <h2 className="mt-5 font-display text-[28px] leading-tight">O que vem junto</h2>
            <p className="mt-1.5 text-[14px] text-oat/60">Mensagens e pessoas não vêm. Canal privado fica de fora, para ninguém ver o que não via.</p>
            <ul className="mt-4 max-h-[46svh] space-y-0.5 overflow-y-auto pr-1">
              {preview.channels.map((c, i) => {
                const on = picked.includes(c.id);
                const Icon = c.type === "text" ? Hash : Volume2;
                const head = c.category !== preview.channels[i - 1]?.category && c.category;
                return (
                  <li key={c.id}>
                    {head && <p className="mb-1 mt-3 px-2 text-[12px] font-semibold text-oat/45">{head}</p>}
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      disabled={c.private}
                      onClick={() => setPicked(on ? picked.filter((x) => x !== c.id) : [...picked, c.id])}
                      className={`flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left text-[14.5px] ${c.private ? "text-oat/35" : on ? "bg-cocoa-3 text-oat" : "text-oat/55 hover:bg-cocoa-3/60"}`}
                    >
                      <Icon className="size-4 shrink-0 opacity-60" />
                      <span className="min-w-0 flex-1 truncate">{c.name}</span>
                      {c.private ? <Lock className="size-4" aria-label="Privado no Discord" /> : <span className={`grid size-5 place-items-center rounded-[6px] ${on ? "bg-ember text-white" : "bg-cocoa-5"}`}>{on && <Check className="size-3.5" />}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
            <FormError>{error}</FormError>
            <Next busy={busy} onClick={() => void bring()}>
              {picked.length ? `Trazer ${picked.length} ${picked.length === 1 ? "canal" : "canais"}` : "Seguir sem canais"}
            </Next>
          </>
        )}

        {step === 2 && (
          <>
            <KeyRound className="mt-6 size-9 text-honey" />
            <h2 className="mt-3 font-display text-[28px] leading-tight">Marque a Noite da Mudança</h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-oat/60">
              Mudança funciona quando todo mundo vem no mesmo dia. Quem ficar pelo menos 10 minutos na call ganha o selo de <b className="text-oat/85">Fundador</b>, que não volta a ser dado.
            </p>
            <div className="mt-4">
              <Quando type="datetime-local" className="field" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Dia e hora da Noite da Mudança" required />
            </div>
            <FormError>{error}</FormError>
            <Next busy={busy} onClick={() => void book()}>
              Marcar a noite
            </Next>
            <button type="button" disabled={busy} onClick={() => void run(() => invite(null))} className="link-u mx-auto mt-4 block text-[13.5px] text-oat/55 hover:text-oat">
              Marcar depois
            </button>
          </>
        )}

        {step === 3 && (
          <>
            <h2 className="mt-5 font-display text-[28px] leading-tight">Agora é só chamar</h2>
            <p className="mt-1.5 text-[14px] text-oat/60">Cole no canal de avisos de lá. O convite vale 7 dias.</p>
            <p className="mt-4 whitespace-pre-wrap rounded-[14px] bg-cocoa-0 p-4 text-[14.5px] leading-relaxed [overflow-wrap:anywhere]">{text}</p>
            <button
              type="button"
              onClick={() =>
                void navigator.clipboard.writeText(text).then(
                  () => setCopied(true),
                  () => toast("Não consegui copiar. Selecione o texto e copie na mão."),
                )
              }
              className="btn-ember mt-4 inline-flex h-11 w-full items-center justify-center gap-2 text-[15px]"
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copiado" : "Copiar recado"}
            </button>
            <button type="button" onClick={() => leave(() => openModal({ kind: "server-settings", serverId: house!.id, tab: "discord" }))} className="press mt-3 flex w-full items-center gap-3 rounded-[12px] bg-cocoa-3 p-3 text-left hover:bg-cocoa-4">
              <Link2 className="size-5 shrink-0 text-oat/60" />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold">Ligar a ponte</span>
                <span className="block text-[12.5px] text-oat/50">Quem ainda está no Discord conversa com quem já veio.</span>
              </span>
            </button>
            <button type="button" onClick={() => leave()} className="link-u mx-auto mt-4 block text-[13.5px] text-oat/55 hover:text-oat">
              Abrir a casa
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}

function Next({ busy, onClick, children }: { busy: boolean; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button type={onClick ? "button" : "submit"} disabled={busy} onClick={onClick} className="btn-ember mt-5 inline-flex h-11 w-full items-center justify-center gap-2 text-[15px]">
      {busy ? "Só um instante…" : children} {!busy && <ArrowRight className="size-4" />}
    </button>
  );
}
