// Aparelhos escolhidos (microfone, saída de som, câmera) salvos neste aparelho (testado em tests/devices.test.ts).
//
// O "id" que o navegador dá para cada aparelho pode mudar de uma abertura do app para outra. Por isso
// também guardamos o nome do aparelho: se o id salvo não existe mais, achamos o mesmo aparelho pelo nome.

export type DeviceKind = "audioinput" | "audiooutput" | "videoinput";
export type SavedDevice = { id: string; label?: string };
export type SavedDevices = Partial<Record<DeviceKind, SavedDevice>>;

const KINDS: DeviceKind[] = ["audioinput", "audiooutput", "videoinput"];

/** Lê o que estava salvo, inclusive o formato antigo (só o id, sem o nome). */
export function parseSavedDevices(raw: unknown): SavedDevices {
  const out: SavedDevices = {};
  if (!raw || typeof raw !== "object") return out;
  for (const kind of KINDS) {
    const v = (raw as Record<string, unknown>)[kind];
    if (typeof v === "string" && v) out[kind] = { id: v };
    else if (v && typeof v === "object" && typeof (v as SavedDevice).id === "string") {
      const { id, label } = v as SavedDevice;
      out[kind] = typeof label === "string" && label.trim() ? { id, label } : { id };
    }
  }
  return out;
}

/** O id de agora do aparelho salvo: o mesmo id se ainda existe, senão o aparelho com o mesmo nome. */
export function pickSavedDevice(saved: SavedDevice | undefined, list: readonly { deviceId: string; label: string }[]): string | undefined {
  if (!saved) return undefined;
  if (saved.id && list.some((d) => d.deviceId === saved.id)) return saved.id;
  const label = saved.label?.trim();
  if (!label) return undefined;
  return list.find((d) => d.deviceId && d.label.trim() === label)?.deviceId;
}
