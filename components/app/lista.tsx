"use client";

import { Children, isValidElement, type CSSProperties, type InputHTMLAttributes, type OptionHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { Select } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";

/*
 * Controles com a cara do app, no lugar dos padrões do navegador.
 * tests/controles.test.ts não deixa voltar <select> nem barra sem estilo.
 */

interface ListaProps {
  /** os mesmos <option> de um <select> */
  children: ReactNode;
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (e: { target: { value: string } }) => unknown;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  title?: string;
  "aria-label"?: string;
}

const textOf = (node: ReactNode): string =>
  Children.toArray(node)
    .filter((c) => typeof c === "string" || typeof c === "number")
    .join("");

/** Troca direta do <select>: recebe <option>, avisa com e.target.value e aceita as mesmas classes. */
export function Lista({ children, value, defaultValue, onChange, className = "", title, ...rest }: ListaProps) {
  const options = Children.toArray(children)
    .filter((c): c is ReactElement<OptionHTMLAttributes<HTMLOptionElement>> => isValidElement(c) && c.type === "option")
    .map((o) => ({ value: String(o.props.value ?? textOf(o.props.children)), label: textOf(o.props.children), disabled: !!o.props.disabled }));
  // valor que não está na lista (canal apagado, microfone desligado): mostra o primeiro, como o navegador fazia
  const labelOf = (v: unknown) => (options.find((o) => o.value === v) ?? options.find((o) => !o.disabled))?.label ?? "";

  return (
    <Select.Root<string>
      {...(value !== undefined ? { value: String(value) } : { defaultValue: String(defaultValue ?? "") })}
      onValueChange={(v) => v !== null && void onChange?.({ target: { value: v } })}
      disabled={rest.disabled}
      required={rest.required}
    >
      <Select.Trigger className={`lista-botao cursor-pointer text-left disabled:cursor-not-allowed disabled:opacity-50 ${className}`} aria-label={rest["aria-label"]} title={title}>
        <span className="flex w-full min-w-0 items-center justify-between gap-2">
          <Select.Value className="min-w-0 truncate">{(v: unknown) => labelOf(v)}</Select.Value>
          <ChevronDown aria-hidden className="lista-seta size-4 shrink-0 opacity-55" />
        </span>
      </Select.Trigger>
      <Select.Portal data-lista="" className="relative z-[95]">
        <Select.Positioner sideOffset={6} align="start" alignItemWithTrigger={false} collisionPadding={8} className="outline-none">
          <Select.Popup className="lista-popup glass-float max-h-[min(320px,var(--available-height))] min-w-[max(var(--anchor-width),120px)] max-w-[min(420px,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-[12px] bg-cocoa-2 p-1.5 text-oat outline-none">
            <Select.List>
              {/* opção vazia e desativada é só o rótulo do botão ("Castigo") */}
              {options.filter((o) => o.value || !o.disabled).map((o, i) => (
                <Select.Item
                  key={`${i}:${o.value}`}
                  value={o.value}
                  label={o.label}
                  disabled={o.disabled}
                  className="flex min-h-9 cursor-pointer select-none items-center justify-between gap-3 rounded-[8px] px-2.5 py-1.5 text-[14px] text-oat/80 outline-none data-disabled:cursor-default data-disabled:opacity-40 data-highlighted:bg-oat/10 data-highlighted:text-oat data-selected:font-semibold data-selected:text-oat"
                >
                  <Select.ItemText className="min-w-0 truncate">{o.label}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Check aria-hidden className="size-4 text-ember-2" />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

/** Barra de arrastar: o trecho preenchido sai sozinho de min, max e value. */
export function Barra({ className = "", style, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "min" | "max"> & { value: number; min: number; max: number }) {
  const pct = p.max > p.min ? Math.min(100, Math.max(0, ((p.value - p.min) / (p.max - p.min)) * 100)) : 0;
  return <input {...p} type="range" className={`range ${className}`} style={{ ...style, ["--fill" as string]: `${pct}%` } as CSSProperties} />;
}
