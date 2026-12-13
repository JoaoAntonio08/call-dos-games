"use client";

/*
 * Vantagens que no Discord são pagas, aqui de graça:
 * - nome do cargo em degradê ou holográfico, com ícone;
 * - tag do servidor ao lado do nome de quem escolhe usar.
 */

import type { Role, User } from "@/lib/types";

/** Como pintar um nome com a cor do cargo (sólido, degradê ou holográfico). */
export function roleLook(role: Role | undefined): { className: string; style: React.CSSProperties } {
  if (!role?.color) return { className: "", style: {} };
  const c1 = role.color;
  const c2 = role.color2 || c1;
  if (role.style === "gradient")
    return { className: "role-paint", style: { backgroundImage: `linear-gradient(90deg, ${c1}, ${c2})` } };
  if (role.style === "holo")
    return { className: "role-paint role-holo", style: { backgroundImage: `linear-gradient(90deg, ${c1}, ${c2}, #b9f3ff, ${c1})` } };
  return { className: "", style: { color: c1 } };
}

/** Ícone do cargo ao lado do nome (emoji). */
export function RoleIcon({ role }: { role: Role | undefined }) {
  if (!role?.icon) return null;
  return (
    <span className="shrink-0 text-[13px] leading-none" title={role.name} aria-label={`Cargo ${role.name}`}>
      {role.icon}
    </span>
  );
}

/** A tag do servidor que a pessoa usa ("🎮 CDG"), pequena, ao lado do nome. */
export function ServerTag({ tag, className = "" }: { tag: User["tag"] | { text: string; icon: string; color: string } | null | undefined; className?: string }) {
  if (!tag?.text) return null;
  const color = tag.color || "#9a9188";
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-[5px] px-1 py-px align-middle text-[10.5px] font-bold leading-[14px] tracking-wide ${className}`}
      style={{ background: `color-mix(in srgb, ${color} 22%, transparent)`, color: `color-mix(in srgb, ${color} 70%, var(--color-oat))` }}
      title="Tag do servidor"
    >
      {tag.icon && <span aria-hidden>{tag.icon}</span>}
      {tag.text}
    </span>
  );
}

export const ROLE_STYLES: { id: NonNullable<Role["style"]>; label: string }[] = [
  { id: "solid", label: "Sólido" },
  { id: "gradient", label: "Degradê" },
  { id: "holo", label: "Holográfico" },
];

export const ROLE_ICONS = ["👑", "⭐", "🛡️", "🎮", "🔥", "💎", "🎧", "🌙", "⚡", "🍕", "🎨", "🏆"];

/** Estilo, segunda cor e ícone do cargo (o editor dentro de Cargos). */
export function RoleLookEditor({ role, colors, onPatch }: { role: Role; colors: string[]; onPatch: (p: Partial<Role>) => void }) {
  const style = role.style ?? "solid";
  const look = roleLook({ ...role, color: role.color || "#99aab5" });
  return (
    <div className="space-y-3 rounded-[12px] bg-cocoa-2 p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[12.5px] font-semibold text-oat/60">Estilo do nome</span>
        <span className={`truncate text-[15px] font-bold ${look.className}`} style={look.style}>
          {role.icon ? `${role.icon} ` : ""}
          {role.name}
        </span>
      </div>
      <div className="flex gap-1.5" role="radiogroup" aria-label="Estilo do nome">
        {ROLE_STYLES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={style === s.id}
            onClick={() => onPatch({ style: s.id, ...(s.id !== "solid" && !role.color2 ? { color2: "#e0457b" } : {}) })}
            className={`press h-8 flex-1 rounded-[9px] text-[13px] font-semibold ${style === s.id ? "bg-ember text-white" : "bg-cocoa-0 text-oat/65 hover:text-oat"}`}
          >
            {s.label}
          </button>
        ))}
      </div>
      {style !== "solid" && (
        <div>
          <span className="text-[12.5px] font-semibold text-oat/60">Segunda cor</span>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Segunda cor ${c}`}
                aria-pressed={role.color2 === c}
                onClick={() => onPatch({ color2: c })}
                className="press size-6 rounded-full"
                style={{ background: c, boxShadow: role.color2 === c ? "0 0 0 2px var(--color-cocoa-2), 0 0 0 4px var(--color-oat)" : undefined }}
              />
            ))}
          </div>
        </div>
      )}
      <div>
        <span className="text-[12.5px] font-semibold text-oat/60">Ícone do cargo</span>
        <div className="mt-1.5 flex flex-wrap gap-1">
          <button type="button" aria-pressed={!role.icon} onClick={() => onPatch({ icon: "" })} className={`press h-8 rounded-[8px] px-2 text-[12.5px] ${!role.icon ? "bg-ember text-white" : "bg-cocoa-0 text-oat/60"}`}>
            Nenhum
          </button>
          {ROLE_ICONS.map((i) => (
            <button key={i} type="button" aria-label={`Ícone ${i}`} aria-pressed={role.icon === i} onClick={() => onPatch({ icon: i })} className={`press grid size-8 place-items-center rounded-[8px] text-[16px] ${role.icon === i ? "bg-ember/25 ring-1 ring-ember" : "bg-cocoa-0 hover:bg-cocoa-4"}`}>
              {i}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
