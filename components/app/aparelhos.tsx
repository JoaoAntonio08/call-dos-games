"use client";

import { useEffect, useState } from "react";
import { Loader2, Monitor, Smartphone } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { deviceName } from "@/lib/aparelho";
import { agoOf } from "@/lib/format";
import { ask, toast } from "@/lib/ui";
import { Section } from "./bits";

interface Device {
  id: string;
  user_agent: string;
  client: string;
  current: boolean;
  online: boolean;
  created_at: string;
  last_seen: string;
}

/** Configurações > Conta: onde a conta está aberta, com o botão de desconectar cada aparelho. */
export function DevicesSection() {
  const [list, setList] = useState<Device[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let alive = true;
    api<Device[]>("/auth/sessions")
      .then((l) => alive && (setList(l), setError("")))
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [rev]);

  const end = async (id: string, path: string, done: string) => {
    setBusy(id);
    try {
      await api(path, { method: "DELETE" });
      toast(done);
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy("");
      setRev((r) => r + 1);
    }
  };
  const others = list?.filter((d) => !d.current) ?? [];

  return (
    <Section title="Aparelhos conectados" hint="Não reconhece algum? Desconecte e troque a senha.">
      {error ? (
        <p className="text-[13.5px] text-oat/60">
          {error}{" "}
          <button type="button" onClick={() => setRev((r) => r + 1)} className="font-semibold text-ember-2 hover:underline">
            Tentar de novo
          </button>
        </p>
      ) : !list ? (
        <Loader2 className="size-5 animate-spin text-oat/40" aria-label="Carregando" />
      ) : (
        <>
          <ul className="divide-y divide-oat/[0.06] rounded-[14px] bg-cocoa-0 px-3.5">
            {list.map((d) => {
              const { name, kind } = deviceName(d.user_agent, d.client);
              const Icon = kind === "celular" ? Smartphone : Monitor;
              return (
                <li key={d.id} className="flex items-center gap-3 py-3">
                  <Icon className="size-5 shrink-0 text-oat/45" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-medium">{name}</span>
                    <span className="block text-[12.5px] text-oat/45">
                      {d.current ? <span className="text-moss">Este aparelho</span> : d.online ? <span className="text-moss">Aberto agora</span> : `Visto ${agoOf(d.last_seen)}`} · entrou {agoOf(d.created_at)}
                    </span>
                  </span>
                  {!d.current && (
                    <button
                      type="button"
                      disabled={!!busy}
                      aria-label={`Desconectar ${name}`}
                      onClick={() => void end(d.id, `/auth/sessions/${d.id}`, "Aparelho desconectado.")}
                      className="press h-8 shrink-0 rounded-[8px] px-3 text-[13px] font-semibold text-[#ff8f92] ring-1 ring-rust/40 hover:bg-rust hover:text-oat disabled:opacity-50"
                    >
                      {busy === d.id ? <Loader2 className="size-4 animate-spin" /> : "Desconectar"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {others.length > 1 && (
            <button
              type="button"
              disabled={!!busy}
              onClick={async () => {
                if (await ask({ title: "Desconectar os outros aparelhos?", text: "Só este continua conectado. Nos outros vai ser preciso entrar de novo.", ok: "Desconectar", danger: true })) void end("all", "/auth/sessions", "Só este aparelho continua conectado.");
              }}
              className="btn-quiet mt-3 h-10 px-4 text-[14px]"
            >
              Desconectar todos os outros
            </button>
          )}
        </>
      )}
    </Section>
  );
}
