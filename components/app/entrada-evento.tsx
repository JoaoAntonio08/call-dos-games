"use client";

// A tela de entrada de um evento que tem cena: aparece uma vez, conta o que tem para fazer e sai da frente.
// Na Noite das Três Portas ela é a escolha da porta, que decide a cara do app naquele dia.
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { HUNTS, huntOf } from "@/lib/cacadas";
import { DOORS, useDoor, type DoorId, type ThemedEvent } from "@/lib/efeitos";
import { useCena } from "./cena";
import { HuntArt } from "./cacada-itens";

const DOOR_NAMES: Record<DoorId, string> = { anel: "A porta de madeira", caco: "A porta rachada", sotao: "A porta vermelha" };

export function EntradaEvento({ ev, onClose, onHide }: { ev: ThemedEvent; onClose: () => void; onHide: () => void }) {
  const src = useCena(ev.scene, 560, 250);
  const box = useRef<HTMLDivElement>(null);
  const doors = ev.scene === "portas";
  const hunt = huntOf(ev);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab" || !box.current) return;
      const all = [...box.current.querySelectorAll<HTMLElement>("button")];
      const at = all.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length]?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, [onClose]);
  const open = (d: DoorId) => {
    useDoor.getState().choose(d);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[88] grid place-items-center bg-cocoa-0/70 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={ev.name} className="entrada enter-pop relative w-[min(560px,100%)] overflow-hidden rounded-[18px] bg-cocoa-2 outline-none">
        <div className="relative aspect-[560/250] w-full" style={{ background: `linear-gradient(135deg, ${ev.colors.accent}, ${ev.colors.tint})` }}>
          {src && <div className="entrada-cena absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url("${src}")` }} aria-hidden />}
          {doors && (
            <div className="absolute inset-0 flex justify-center gap-[2.2%] px-[13%] pt-[2%]">
              {DOORS.map((d) => (
                <button key={d} type="button" onClick={() => open(d)} aria-label={`Abrir: ${DOOR_NAMES[d]}`} title={DOOR_NAMES[d]} className="porta-escolha h-[88%] flex-1 rounded-[10px]" />
              ))}
            </div>
          )}
          <button type="button" onClick={onClose} aria-label="Fechar" className="press absolute right-3 top-3 grid size-8 place-items-center rounded-full bg-black/45 text-white/85 hover:text-white">
            <X className="size-4" />
          </button>
        </div>
        <div className="px-6 pb-5 pt-4">
          <h2 className="font-display text-[26px] leading-tight text-oat">{ev.name}</h2>
          {ev.tagline && <p className="mt-1 text-[15px] text-oat/70">{ev.tagline}</p>}
          <ul className="mt-4 space-y-2 text-[14px] text-oat/80">
            <li className="flex items-center gap-3">
              {hunt && !doors ? <HuntArt id={hunt} className="size-8 shrink-0 opacity-35 brightness-0 invert" /> : <span className="grid size-8 shrink-0 place-items-center text-[20px]">{ev.icon}</span>}
              <span>
                {doors ? "Os três itens estão escondidos no app hoje. Quem juntar todos leva uma placa e uma moldura." : hunt && "deco" in HUNTS[hunt] ? "Tem um item escondido no app. Quem achar leva uma placa e uma moldura." : "Tem um item escondido no app. Quem achar leva a placa."}
              </span>
            </li>
            <li className="flex items-center gap-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-cocoa-4 text-[11px] font-bold tabular-nums text-oat/70">10&apos;</span>
              <span>Dez minutos em call com mais alguém valem o selo no perfil.</span>
            </li>
          </ul>
          <div className="mt-5 flex items-center gap-2">
            {doors ? (
              <span className="text-[13.5px] text-oat/55">Escolha uma porta ali em cima.</span>
            ) : (
              <button type="button" onClick={onClose} className="btn-ember h-10 px-6 text-[14.5px]">
                Bora
              </button>
            )}
            <button type="button" onClick={onHide} className="press ml-auto rounded-[8px] px-3 py-2 text-[13px] text-oat/50 hover:text-oat">
              Não quero ver este evento
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
