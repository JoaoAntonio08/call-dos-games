/** Versão da tela de consentimento. Mudou o que o app guarda ou o que pode ser invasivo? Suba aqui e em
 *  backend/app/routes/users.py: todo mundo vê a tela de novo. */
export const PRIVACY_VERSION = 1;

/** Ainda precisa passar pela tela? (servidor antigo não diz a versão: não trava ninguém) */
export const needsConsent = (me: { privacy_version?: number } | null) => typeof me?.privacy_version === "number" && me.privacy_version < PRIVACY_VERSION;

interface LaughMember {
  user_id: string;
  laugh?: boolean;
}

/** Quem entra nos clipes desta call, em uma linha curta. */
export function clipStatus(members: LaughMember[], bridged: number, myId: string | undefined, nameOf: (id: string) => string): string {
  if (!members.find((m) => m.user_id === myId)?.laugh) return "você está fora: toque para entrar";
  const out = members.filter((m) => !m.laugh).map((m) => nameOf(m.user_id));
  if (bridged > 0) out.push("quem está no Discord");
  const who = out.length > 2 ? `${out[0]} e mais ${out.length - 1}` : out.join(" e ");
  const tail = who ? `fora: ${who}` : "todo mundo entra";
  return members.length - members.filter((m) => !m.laugh).length < 2 ? `${who ? tail : "você entra"}. A risada precisa de 2` : tail;
}
