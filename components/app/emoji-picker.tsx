"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { api, errorText, upload } from "@/lib/api";
import { toast } from "@/lib/ui";
import type { CustomEmoji, UserEmoji } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* seus emojis (coleção pessoal, fica em memória enquanto o app está aberto) */
/* ------------------------------------------------------------------ */

let mine: UserEmoji[] | null = null;
const listeners = new Set<(e: UserEmoji[]) => void>();
function setMine(e: UserEmoji[]) {
  mine = e;
  listeners.forEach((f) => f(e));
}
function loadMine() {
  if (mine) return;
  mine = [];
  api<UserEmoji[]>("/me/emojis")
    .then(setMine)
    .catch(() => setMine([]));
}

export function useMyEmojis() {
  const [list, setList] = useState<UserEmoji[] | null>(mine);
  useEffect(() => {
    listeners.add(setList);
    loadMine();
    return () => {
      listeners.delete(setList);
    };
  }, []);
  return list ?? [];
}

/**
 * Antes de mandar: ":nome:" que não é emoji do servidor mas é da sua coleção vira "<e:nome:arquivo>",
 * para todo mundo ver a imagem (em qualquer servidor ou DM).
 */
export function withPersonalEmojis(text: string, server: CustomEmoji[] = []) {
  const list = mine ?? [];
  if (!list.length) return text;
  return text.replace(/(^|[^<a-z0-9_]):([a-z0-9_]{2,32}):/gi, (all, pre: string, name: string) => {
    const n = name.toLowerCase();
    if (server.some((e) => e.name === n)) return all;
    const e = list.find((x) => x.name === n);
    return e ? `${pre}<e:${e.name}:${e.file_id}>` : all;
  });
}

const GROUPS: { name: string; list: string }[] = [
  { name: "Rostos", list: "😀 😂 🤣 😊 😍 🥰 😘 😎 🤩 🥳 😏 😅 😬 🙃 😴 🤔 🫠 🥲 😭 😤 😡 🤯 😱 🥶 🤡 💀 👻 🤖 👀 🫡 🤝 👍 👎 👏 🙌 🙏 💪 🫶 ✌️ 🤌" },
  { name: "Coisas", list: "🔥 ✨ 💯 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 ⭐ 🌙 ☕ 🍿 🍕 🍜 🍣 🍙 🍩 🍺 🧃 🎮 🕹️ 🎧 🎤 🎬 📺 🏆 🎲 🗡️ 🛡️ 🏹 🧙 🐉 🍄 💎 💰 📌 🎉" },
  { name: "Bichos", list: "🐱 🐶 🦊 🐻 🐼 🐨 🐸 🐵 🐧 🦆 🦉 🐺 🦝 🐢 🐍 🦖 🐙 🦀 🐟 🐬 🦋 🐝 🌸 🌻 🍁 🌵 🌊 ⛰️ 🌈 ☁️" },
];

export function EmojiPicker({ emojis = [], onPick, personal = true }: { emojis?: CustomEmoji[]; onPick: (e: string) => void; personal?: boolean }) {
  const [q, setQ] = useState("");
  const myList = useMyEmojis();
  const own = personal ? myList : [];
  const needle = q.toLowerCase();
  const custom = q ? emojis.filter((e) => e.name.includes(needle)) : emojis;
  const mineShown = q ? own.filter((e) => e.name.includes(needle)) : own;
  return (
    <div className="w-[320px] rounded-[16px] bg-cocoa-0 p-3">
      {(emojis.length > 0 || own.length > 0) && (
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar emoji" className="field mb-2 h-9 !py-0 text-[13px]" autoFocus />
      )}
      <div className="max-h-[300px] overflow-y-auto pr-1">
        {personal && <MyEmojis list={mineShown} onPick={onPick} adding={!q} />}
        {custom.length > 0 && (
          <>
            <p className="label mb-1.5 mt-3 text-oat/40">Do servidor</p>
            <div className="grid grid-cols-8 gap-0.5">
              {custom.map((e) => (
                <button key={e.id} type="button" title={`:${e.name}:`} onClick={() => onPick(`:${e.name}:`)} className="press grid aspect-square place-items-center rounded-[8px] hover:bg-cocoa-4">
                  <img src={e.url} alt={e.name} className="size-7 object-contain" />
                </button>
              ))}
            </div>
          </>
        )}
        {!q &&
          GROUPS.map((g) => (
            <div key={g.name}>
              <p className="label mb-1.5 mt-3 text-oat/40">{g.name}</p>
              <div className="grid grid-cols-8 gap-0.5">
                {g.list.split(" ").map((e) => (
                  <button key={e} type="button" onClick={() => onPick(e)} className="press grid aspect-square place-items-center rounded-[8px] text-[22px] hover:bg-cocoa-4">
                    {e}
                  </button>
                ))}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}

/** "Seus emojis": sobe do PC com um nome, usa em qualquer lugar. Botão direito apaga. */
function MyEmojis({ list, onPick, adding }: { list: UserEmoji[]; onPick: (e: string) => void; adding: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [name, setName] = useState("");
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<string | null>(null);

  async function send() {
    if (!file) return;
    setBusy(true);
    try {
      setMine(await upload<UserEmoji[]>("/me/emojis", file, { name }));
      setFile(null);
      setPreview("");
      setName("");
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!list.length && !adding) return null;
  return (
    <>
      <p className="label mb-1.5 mt-1 flex items-center justify-between text-oat/40">
        <span>Seus emojis</span>
        <span className="normal-case tracking-normal text-oat/30">valem em qualquer lugar</span>
      </p>
      <div className="grid grid-cols-8 gap-0.5">
        {list.map((e) => (
          <span key={e.id} className="relative">
            <button
              type="button"
              title={`:${e.name}: (botão direito para apagar)`}
              onClick={() => onPick(`:${e.name}:`)}
              onContextMenu={(ev) => {
                ev.preventDefault();
                setDel(del === e.id ? null : e.id);
              }}
              className={`press grid aspect-square w-full place-items-center rounded-[8px] hover:bg-cocoa-4 ${del === e.id ? "bg-rust/20" : ""}`}
            >
              <img src={e.url} alt={e.name} className="size-7 object-contain" />
            </button>
            {del === e.id && (
              <button
                type="button"
                aria-label={`Apagar :${e.name}:`}
                onClick={async () => {
                  try {
                    setMine(await api<UserEmoji[]>(`/me/emojis/${e.id}`, { method: "DELETE" }));
                  } catch (x) {
                    toast(errorText(x));
                  }
                  setDel(null);
                }}
                className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-rust text-white"
              >
                <Trash2 className="size-3" />
              </button>
            )}
          </span>
        ))}
        {adding && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="grid aspect-square place-items-center rounded-[8px] border-2 border-dashed border-oat/20 text-oat/45 hover:border-ember hover:text-ember"
            aria-label="Subir emoji do PC"
            title="Subir emoji do PC (PNG, GIF ou WebP, até 1 MB)"
          >
            <Plus className="size-4" />
          </button>
        )}
      </div>
      {file && (
        <form
          className="mt-2 flex items-center gap-1.5 rounded-[10px] bg-cocoa-3 p-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <img src={preview} alt="" className="size-8 shrink-0 object-contain" />
          <input
            value={name}
            onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))}
            placeholder="nome_do_emoji"
            maxLength={32}
            className="field h-8 min-w-0 flex-1 !py-0 text-[13px]"
            aria-label="Nome do emoji"
            autoFocus
          />
          <button type="submit" disabled={busy || name.length < 2} className="btn-ember h-8 shrink-0 px-2.5 text-[12.5px] disabled:opacity-50">
            {busy ? <Loader2 className="size-4 animate-spin" /> : "Subir"}
          </button>
        </form>
      )}
      <input
        ref={input}
        type="file"
        accept="image/png,image/gif,image/webp,image/jpeg"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          if (f.size > 1024 * 1024) {
            toast("O emoji pode ter até 1 MB.");
            return;
          }
          setFile(f);
          setPreview(URL.createObjectURL(f));
          setName(f.name.replace(/\.[a-z0-9]+$/i, "").toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 32));
        }}
      />
    </>
  );
}

export const QUICK_REACTIONS = ["👍", "😂", "❤️", "🔥", "💀", "👀"];
