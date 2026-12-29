/**
 * Jogo aberto e música tocando no PC: cada um só aparece para a turma depois que a pessoa disser sim.
 * A escolha é do aparelho. Sem resposta (null) vale como não, e o app pergunta uma vez.
 */
export type Activity = "jogo" | "musica";

const KEYS: Record<Activity, string> = { jogo: "cdg:jogo-auto", musica: "cdg:ouvindo-auto" };

export function activityChoice(what: Activity): boolean | null {
  try {
    const v = localStorage.getItem(KEYS[what]);
    return v === "1" ? true : v === "0" ? false : null;
  } catch {
    return null;
  }
}

export const activityOn = (what: Activity) => activityChoice(what) === true;

/** Guarda a escolha. Sem armazenamento no aparelho, devolve false e nada é mostrado. */
export function chooseActivity(what: Activity, on: boolean): boolean {
  try {
    localStorage.setItem(KEYS[what], on ? "1" : "0");
    return true;
  } catch {
    return false;
  }
}
