/*
 * Sussurro (a parte que não depende do React nem do livekit, para dar para testar).
 *
 * Enquanto alguém segura o botão, o servidor de voz deixa só o alvo receber o microfone; ao soltar, volta para
 * todos. Duas travas (parecer do Codex na 2.9.2):
 * - início e fim de todos os sussurros rodam em fila, um de cada vez, e cada sessão tem um número: a limpeza de
 *   um sussurro antigo nunca mexe nas permissões de um sussurro mais novo (apertar → soltar → apertar rápido);
 * - se o microfone não desligar ao soltar, as permissões continuam restritas ao alvo: na dúvida, ninguém mais ouve.
 */

export const WHISPER_TOPIC = "sussurro";
/** Track.Source.Microphone do livekit-client */
const MIC = "microphone";

type Perm = { participantIdentity: string; allowAll: boolean; allowedTrackSids?: string[] };
type Pub = { source: string; trackSid: string; track?: unknown };
/** O pedaço do LocalParticipant do livekit que o sussurro usa. */
export interface WhisperLocal {
  readonly isMicrophoneEnabled: boolean;
  trackPublications: Map<string, Pub>;
  setTrackSubscriptionPermissions(allParticipantsAllowed: boolean, participantTrackPermissions?: Perm[]): void;
  publishData(data: Uint8Array, options: { reliable: boolean; topic: string; destinationIdentities: string[] }): Promise<void>;
  setMicrophoneEnabled(enabled: boolean): Promise<unknown>;
  getTrackPublication(source: never): Pub | undefined;
  unpublishTrack(track: never): Promise<unknown>;
}
/** Tem sussurro em andamento (ou começando) agora: a legenda não transcreve nada enquanto isso. */
export function whispering(): boolean {
  return active !== 0 || starting > 0;
}
/** Avisa na hora (sem esperar ninguém perguntar) quando um sussurro começa ou termina. */
export function onWhisperChange(f: () => void): () => void {
  watchers.add(f);
  return () => {
    watchers.delete(f);
  };
}
/** só para os testes: volta ao estado inicial */
export function resetWhisperForTests() {
  chain = Promise.resolve();
  seq = 0;
  active = 0;
  starting = 0;
  baseOn = true;
}
export interface WhisperRoom {
  localParticipant: WhisperLocal;
  remoteParticipants: Map<string, unknown>;
}

const enc = new TextEncoder();
const wait = (ms: number) => new Promise((r) => globalThis.setTimeout(r, ms));

/* fila única: um início ou fim de cada vez */
let chain: Promise<unknown> = Promise.resolve();
function run<T>(f: () => Promise<T>): Promise<T> {
  const p = chain.then(f, f);
  chain = p.catch(() => {});
  return p;
}
let seq = 0;
/** sessão que está mandando nas permissões agora (0 = nenhuma) */
let active = 0;
/** o microfone estava ligado antes do primeiro sussurro em andamento (um sussurro novo por cima herda isso) */
let baseOn = true;
/** sussurros pedidos que ainda não assumiram (contam como sussurro desde o clique) */
let starting = 0;
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((f) => f());

const notice = (lp: WhisperLocal, target: string, on: boolean) =>
  void lp.publishData(enc.encode(JSON.stringify({ on })), { reliable: true, topic: WHISPER_TOPIC, destinationIdentities: [target] }).catch(() => {});

/** Desliga o microfone de verdade; se não der pelo jeito normal, tira a faixa do ar. Diz se ficou desligado. */
async function muteForSure(lp: WhisperLocal): Promise<boolean> {
  await lp.setMicrophoneEnabled(false).catch(() => {});
  if (!lp.isMicrophoneEnabled) return true;
  const track = lp.getTrackPublication(MIC as never)?.track;
  if (track) await lp.unpublishTrack(track as never).catch(() => {});
  return !lp.isMicrophoneEnabled;
}

/** Começa a sussurrar para `target`. Devolve a função que para (sempre a mesma promessa, pode chamar várias vezes). */
export function startWhisper(room: WhisperRoom, target: string): () => Promise<void> {
  const id = ++seq;
  const lp = room.localParticipant;
  let wasOn = true;
  starting++;
  changed();
  const started = run(async () => {
    if (active === 0) baseOn = lp.isMicrophoneEnabled;
    active = id;
    starting--;
    changed();
    wasOn = baseOn;
    const notMic = [...lp.trackPublications.values()].filter((p) => p.source !== MIC).map((p) => p.trackSid);
    const others = [...room.remoteParticipants.keys()].filter((who) => who !== target);
    // primeiro fecha o microfone para os outros, só depois liga: a primeira sílaba não vaza
    lp.setTrackSubscriptionPermissions(false, [
      { participantIdentity: target, allowAll: true },
      ...others.map((who) => ({ participantIdentity: who, allowAll: false, allowedTrackSids: notMic })),
    ]);
    // o aviso vai antes de ligar o microfone (que pode demorar pedindo permissão)
    notice(lp, target, true);
    await wait(150);
    if (!wasOn) await lp.setMicrophoneEnabled(true).catch(() => {});
  });

  let stopping: Promise<void> | null = null;
  return () =>
    (stopping ??= run(async () => {
      await started.catch(() => {});
      // um sussurro mais novo já assumiu: esta limpeza não mexe em nada
      if (active !== id) return;
      // o microfone não desligou: continua só para o alvo (ninguém mais ouve sem querer)
      if (!wasOn && !(await muteForSure(lp))) return;
      await wait(120);
      if (active !== id) return;
      lp.setTrackSubscriptionPermissions(true);
      active = 0;
      changed();
      notice(lp, target, false);
    }));
}
