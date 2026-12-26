"use client";

import { nameplateOf, nameStyle } from "@/lib/badges";
import { Crown, Gamepad2, Music2, Shield, X } from "lucide-react";
import { useStore } from "@/lib/store";
import { openProfile, openUserMenu, useUI } from "@/lib/ui";
import { withServerLook, type Listening, type Member, type Presence, type Role, type Server, type User } from "@/lib/types";
import { Avatar } from "./bits";
import { RoleIcon, ServerTag, roleLook } from "./estilo-cargo";

type Group = { key: string; title: string; color?: string; list: Member[] };

/** Cargo mais alto da pessoa (a lista de cargos já vem na ordem do servidor, o primeiro manda). */
function topRole(m: Member, roles: Role[]): Role | undefined {
  if (!m.roles?.length) return undefined;
  return roles.find((r) => m.roles!.includes(r.id));
}

/** Uma linha de pessoa, igual na lista e na prévia do fundo de nome. */
export function MemberRow({
  user,
  name,
  status,
  role,
  roleColor,
  topRole: top,
  sub,
  game,
  listening,
  client,
  onClick,
  onContextMenu,
}: {
  user: User;
  name: string;
  status?: Presence;
  role?: Member["role"];
  roleColor?: string;
  /** cargo mais alto: pinta o nome no estilo dele (degradê, holográfico) e mostra o ícone */
  topRole?: Role;
  sub?: string | null;
  game?: string | null;
  /** "Ouvindo agora" (aparece quando a pessoa não está jogando) */
  listening?: Listening | null;
  client?: Parameters<typeof Avatar>[0]["client"];
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  onContextMenu?: (e: React.MouseEvent<HTMLElement>) => void;
}) {
  const plate = nameplateOf(user);
  const off = status === "offline";
  // cor do nome: o efeito ou a cor que a pessoa escolheu; senão a cor do cargo; senão neutro (como no Discord)
  const custom = !!(user.flair?.name || user.name_color);
  const ns = custom ? nameStyle(user, 60) : top?.color ? roleLook(top) : { className: "", style: roleColor ? { color: roleColor } : {} };
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick, onContextMenu } : {})}
      className={`mrow group relative flex h-[44px] w-full items-center gap-3 overflow-hidden rounded-[8px] px-2 text-left ${plate ? "mrow-plate" : ""} ${
        off ? "mrow-off" : ""
      }`}
    >
      {plate && <span aria-hidden className={`nplate nplate-${plate}`} />}
      <Avatar name={user.display_name} avatar={user.avatar} accent={user.accent} size={32} status={status} client={client} deco={user.flair?.deco} />
      <span className="relative min-w-0 flex-1 leading-tight">
        <span className="flex items-center gap-1.5">
          <span className={`mrow-name block min-w-0 truncate text-[14.5px] font-medium ${ns.className}`} style={ns.style}>
            {name}
          </span>
          <RoleIcon role={top} />
          <ServerTag tag={user.tag} />
          {role === "owner" && <Crown className="size-3.5 shrink-0 text-honey" aria-label="Dono" />}
          {role === "admin" && <Shield className="size-3 shrink-0 text-oat/45" aria-label="Admin" />}
        </span>
        {game && !off ? (
          <span className="mrow-sub mt-px flex items-center gap-1 truncate text-[12px] text-oat/55">
            <Gamepad2 className="size-3.5 shrink-0 text-moss" />
            <span className="truncate">
              Jogando <b className="font-semibold text-oat/75">{game}</b>
            </span>
          </span>
        ) : listening && !off ? (
          <span className="mrow-sub mt-px flex items-center gap-1 truncate text-[12px] text-oat/55" title={`${listening.title}${listening.artist ? ` · ${listening.artist}` : ""}${listening.app ? ` (${listening.app})` : ""}`}>
            <Music2 className="size-3.5 shrink-0 text-[#1ed760]/80" />
            <span className="truncate">
              Ouvindo <b className="font-semibold text-oat/75">{listening.title}</b>
            </span>
          </span>
        ) : (
          sub && !off && <span className="mrow-sub mt-px block truncate text-[12px] text-oat/50">{sub}</span>
        )}
      </span>
    </Tag>
  );
}

export function MemberList({ server, sheet = false }: { server: Server; sheet?: boolean }) {
  const presence = useStore((s) => s.presence);
  const users = useStore((s) => s.users);
  const games = useStore((s) => s.games);
  const listening = useStore((s) => s.listening);
  const clients = useStore((s) => s.clients);
  const roles = server.roles ?? [];
  const status = (m: Member) => presence[m.user.id]?.status ?? m.user.status;
  const nameOf = (m: Member) => (m.nickname || (users[m.user.id] ?? m.user).display_name).toLocaleLowerCase("pt-BR");
  const byName = (a: Member, b: Member) => nameOf(a).localeCompare(nameOf(b), "pt-BR");

  // como no Discord: quem está online fica embaixo do cargo mais alto; quem não tem cargo vai para "Online"
  const groups: Group[] = roles.map((r) => ({ key: r.id, title: r.name, color: r.color || undefined, list: [] }));
  const online: Group = { key: "online", title: "Online", list: [] };
  const offline: Group = { key: "offline", title: "Offline", list: [] };
  for (const m of server.members) {
    if (status(m) === "offline") {
      offline.list.push(m);
      continue;
    }
    const r = topRole(m, roles);
    (r ? groups.find((g) => g.key === r.id)! : online).list.push(m);
  }
  const shown = [...groups, online, offline].filter((g) => g.list.length);
  shown.forEach((g) => g.list.sort(byName));
  const close = () => useUI.setState({ membersSheet: false });

  return (
    <aside
      aria-label="Membros"
      className={
        sheet
          ? "flex h-full w-full flex-col bg-cocoa-2"
          : "shell-side hidden w-[248px] shrink-0 overflow-y-auto bg-cocoa-2 px-2 pb-4 lg:block"
      }
      style={{ ["--dot-ring" as string]: "var(--color-cocoa-2)" }}
    >
      {sheet && (
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-cocoa-0/50 px-4">
          <p className="flex-1 font-display text-[16px] font-semibold">
            Membros <span className="text-oat/40">· {server.members.length}</span>
          </p>
          <button type="button" onClick={close} aria-label="Fechar" className="press grid size-9 place-items-center rounded-[10px] text-oat/60 hover:bg-cocoa-3 hover:text-oat">
            <X className="size-5" />
          </button>
        </div>
      )}
      <div className={sheet ? "min-h-0 flex-1 overflow-y-auto px-2 pb-6" : ""}>
        {shown.map((g) => (
          <section key={g.key}>
            <p className="label flex items-center gap-1.5 px-2 pb-1 pt-5 text-oat/40">
              {g.color && <span className="size-2 shrink-0 rounded-full" style={{ background: g.color }} />}
              <span className="truncate">{g.title}</span>
              <span className="shrink-0">— {g.list.length}</span>
            </p>
            <div className="space-y-0.5">
              {g.list.map((m) => {
                const u = withServerLook(users[m.user.id] ?? m.user, m);
                const st = status(m);
                return (
                  <MemberRow
                    key={m.user.id}
                    user={u}
                    name={m.nickname || u.display_name}
                    status={st}
                    role={m.role}
                    roleColor={topRole(m, roles)?.color || undefined}
                    topRole={topRole(m, roles)}
                    sub={presence[m.user.id]?.custom_status ?? u.custom_status}
                    game={games[u.id]?.name}
                    listening={listening[u.id]}
                    client={clients[u.id]}
                    onClick={(e) => openProfile(u.id, e.currentTarget, server.id)}
                    onContextMenu={(e) => openUserMenu(e, u.id, server.id)}
                  />
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </aside>
  );
}
