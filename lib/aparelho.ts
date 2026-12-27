/** O aparelho de uma sessão, em palavras: "Chrome no Windows", "App de Windows", "Celular Android". */
export function deviceName(userAgent: string, client: string): { name: string; kind: "pc" | "celular" } {
  const ua = userAgent;
  const os = /iPhone/i.test(ua) ? "iPhone" : /iPad/i.test(ua) ? "iPad" : /Android/i.test(ua) ? "Android" : /Windows/i.test(ua) ? "Windows" : /Mac OS X|Macintosh/i.test(ua) ? "Mac" : /CrOS/.test(ua) ? "Chromebook" : /Linux/i.test(ua) ? "Linux" : "";
  // o app de PC usa o motor do Edge: sem isto apareceria como "Edge no Windows"
  if (client === "desktop") return { name: os ? `App de PC no ${os}` : "App de PC", kind: "pc" };
  // a ordem importa: quase todo navegador também diz que é Chrome e Safari
  const browser = /OPR\/|Opera/.test(ua) ? "Opera" : /Edg(e|A|iOS)?\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "";
  const kind = client === "mobile" || ["iPhone", "iPad", "Android"].includes(os) ? "celular" : "pc";
  if (!browser && !os) return { name: "Aparelho desconhecido", kind };
  return { name: browser && os ? `${browser} no ${os}` : browser || os, kind };
}
