"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Banner, ReleaseBody, ReleaseMeta } from "@/components/novidades/release";
import { LATEST, RELEASES, type Release } from "@/lib/changelog";
import { isNewAccount } from "@/components/app/first-steps";
import { useStore } from "@/lib/store";

const SEEN_KEY = "cdg:novidades-visto";

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, LATEST.version);
  } catch {
    /* tudo bem */
  }
}

/** Avisa "O que mudou" uma vez por versão (e abre de novo pelo evento cdg:novidades). */
export function WhatsNew() {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let seen: string | null = LATEST.version;
    try {
      seen = localStorage.getItem(SEEN_KEY);
    } catch {
      /* sem armazenamento: não insiste */
    }
    // conta criada hoje não precisa do "o que mudou": já começa na versão atual
    if (seen !== LATEST.version && isNewAccount(useStore.getState().me?.created_at, 24 * 3600 * 1000)) {
      markSeen();
      seen = LATEST.version;
    }
    // um respiro para não brigar com a animação de entrada do app
    const t = seen === LATEST.version ? 0 : window.setTimeout(() => setOpen(true), 1800);
    const show = (e: Event) => {
      setAll((e as CustomEvent).detail === "todas");
      setOpen(true);
    };
    window.addEventListener("cdg:novidades", show);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("cdg:novidades", show);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      setAll(false);
      markSeen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const close = () => {
    setOpen(false);
    setAll(false);
    markSeen();
  };

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/65 p-3 sm:p-6" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={all ? "Todas as versões" : `Novidades da versão ${LATEST.version}`}
        onClick={(e) => e.stopPropagation()}
        className="pop-in relative flex max-h-[min(88vh,820px)] w-full max-w-[640px] flex-col overflow-hidden rounded-[20px] bg-cocoa-1 shadow-[0_30px_80px_rgb(0_0_0/0.6)]"
      >
        <button
          type="button"
          onClick={close}
          aria-label="Fechar"
          className="press absolute right-3 top-3 z-10 grid size-8 place-items-center rounded-full bg-black/35 text-white backdrop-blur-sm hover:bg-black/55"
        >
          <X className="size-4" />
        </button>
        <div key={all ? "todas" : "ultima"} className="min-h-0 flex-1 overflow-y-auto">
          {all ? (
            <div className="px-5 pb-6 pt-5 sm:px-6">
              <p className="label text-ember-2">Todas as versões</p>
              <div className="mt-4 space-y-10">
                {RELEASES.map((r) => (
                  <Version key={r.version} release={r} />
                ))}
              </div>
            </div>
          ) : (
            <>
              <Banner release={LATEST} size="md" />
              <div className="px-5 pb-6 pt-4 sm:px-6">
                <p className="label text-ember-2">O que mudou</p>
                <div className="mt-1">
                  <ReleaseMeta release={LATEST} />
                </div>
                <p className="mt-2 text-[15.5px] leading-relaxed text-oat/85">{LATEST.summary}</p>
                <div className="mt-6">
                  <ReleaseBody release={LATEST} limit={4} />
                </div>
              </div>
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 border-t border-white/[0.05] bg-cocoa-2 px-5 py-3 sm:px-6">
          <button type="button" onClick={() => setAll((x) => !x)} className="text-[13.5px] font-semibold text-ember-2 hover:underline">
            {all ? "Voltar para a última" : "Ver as versões anteriores"}
          </button>
          <button type="button" onClick={close} className="btn-ember ml-auto inline-flex h-9 items-center px-5 text-[14px]">
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

function Version({ release }: { release: Release }) {
  return (
    <section>
      <h3 className="font-display text-[20px] font-semibold leading-tight">{release.title}</h3>
      <div className="mt-1">
        <ReleaseMeta release={release} />
      </div>
      <p className="mt-2 text-[14.5px] leading-relaxed text-oat/80">{release.summary}</p>
      <div className="mt-5">
        <ReleaseBody release={release} />
      </div>
    </section>
  );
}
