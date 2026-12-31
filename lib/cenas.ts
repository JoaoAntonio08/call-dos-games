// As cenas dos eventos que têm arte própria: a faixa do topo e a tela de entrada usam o mesmo desenho, em proporções
// diferentes. É tudo SVG feito aqui (nada de imagem baixada), com números sorteados sempre iguais, e este arquivo só
// é baixado no dia de um evento que usa cena (components/app/efeitos.tsx).
import type { SceneId } from "./efeitos";

type Rnd = (a: number, b: number) => number;
interface Ctx {
  w: number;
  h: number;
  /** altura / 100: medida de quase tudo */
  u: number;
  r: Rnd;
  id: (s: string) => string;
  /** onde fica o assunto principal */
  cx: number;
  /** faixa fininha: menos detalhe */
  thin: boolean;
}

const f = (n: number) => +n.toFixed(1);
const lin = (id: string, stops: string[], x2 = 0, y2 = 1) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${stops.map((c, i) => `<stop offset="${f((i / (stops.length - 1)) * 100)}%" stop-color="${c}"/>`).join("")}</linearGradient>`;
const glow = (id: string, color: string, a = 0.9) =>
  `<radialGradient id="${id}"><stop offset="0" stop-color="${color}" stop-opacity="${a}"/><stop offset=".45" stop-color="${color}" stop-opacity="${a * 0.35}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;
const rect = (x: number, y: number, w: number, h: number, fill: string, more = "") => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${fill}" ${more}/>`;
const circ = (x: number, y: number, r: number, fill: string, more = "") => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}" ${more}/>`;
const path = (d: string, fill: string, more = "") => `<path d="${d}" fill="${fill}" ${more}/>`;
const line = (d: string, color: string, w: number, more = "") => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${f(w)}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
const poly = (pts: [number, number][], fill: string, more = "") => path(`M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join("L")}Z`, fill, more);
const times = (n: number, fn: (i: number) => string) => Array.from({ length: Math.max(0, Math.round(n)) }, (_, i) => fn(i)).join("");
const sky = (c: Ctx, stops: string[]) => `<defs>${lin(c.id("ceu"), stops)}</defs>${rect(0, 0, c.w, c.h, `url(#${c.id("ceu")})`)}`;
const halo = (c: Ctx, name: string, x: number, y: number, r: number, color: string, a = 0.9) => `<defs>${glow(c.id(name), color, a)}</defs>${circ(x, y, r, `url(#${c.id(name)})`)}`;

/** Silhueta de morro: curva suave que passa por pontos sorteados. */
function ridge(c: Ctx, base: number, amp: number, step: number, fill: string, sharp = false): string {
  const n = Math.ceil(c.w / step) + 2;
  const p = Array.from({ length: n }, (_, i) => [(i - 0.5) * step, base + c.r(-amp, amp)] as const);
  let d = `M0 ${f(c.h)}L${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 1; i < n; i++) {
    const [x0, y0] = p[i - 1];
    const [x, y] = p[i];
    d += sharp ? `L${f(x)} ${f(y)}` : `C${f(x0 + step / 2)} ${f(y0)} ${f(x - step / 2)} ${f(y)} ${f(x)} ${f(y)}`;
  }
  return path(`${d}V${f(c.h)}Z`, fill);
}
const stars = (c: Ctx, n: number, maxY = 1, color = "#fff") => times(n, () => circ(c.r(0, c.w), c.r(0, c.h * maxY), c.r(0.25, 0.9) * Math.max(0.7, c.u * 0.5), color, `opacity="${f(c.r(0.3, 1))}"`));
const cloud = (c: Ctx, x: number, y: number, s: number, fill: string, op = 1) =>
  `<g fill="${fill}" opacity="${op}">${[[-1.5, 0.1, 0.55], [-0.8, -0.35, 0.75], [0.1, -0.6, 0.95], [0.95, -0.25, 0.7], [1.6, 0.12, 0.5]].map(([dx, dy, k]) => circ(x + dx * s, y + dy * s, k * s, fill)).join("")}${rect(x - 1.95 * s, y - 0.05 * s, 3.9 * s, 0.68 * s, fill, `rx="${f(s * 0.34)}"`)}</g>`;
const pine = (x: number, y: number, s: number, fill: string, snow?: string) =>
  times(3, (i) => {
    const t = y - s * (1.05 - i * 0.3);
    const k = s * (0.2 + i * 0.09);
    const b = t + s * 0.46;
    return poly([[x, t], [x + k, b], [x + k * 0.35, b - s * 0.05], [x - k * 0.3, b], [x - k, b - s * 0.02]], fill) + (snow && !i ? poly([[x, t], [x + k * 0.44, t + s * 0.2], [x + k * 0.2, t + s * 0.17], [x, t + s * 0.23], [x - k * 0.2, t + s * 0.17], [x - k * 0.44, t + s * 0.2]], snow) : snow ? poly([[x + k, b], [x + k * 0.35, b - s * 0.05], [x + k * 0.62, b - s * 0.17]], snow) + poly([[x - k, b - s * 0.02], [x - k * 0.3, b], [x - k * 0.62, b - s * 0.18]], snow) : "");
  });
const wobble = (c: Ctx, x: number, y: number, s: number, n = 9) => Array.from({ length: n }, (_, i): [number, number] => [x + Math.cos((i / n) * 6.283) * s * c.r(0.75, 1.15), y + Math.sin((i / n) * 6.283) * s * c.r(0.6, 1)]);

const SCENES: Record<SceneId, (c: Ctx) => string> = {
  colmeia: (c) => {
    const s = c.u * (c.thin ? 22 : 13);
    const dx = s * Math.sqrt(3);
    let out = `<defs>${lin(c.id("m"), ["#ffd76a", "#f0a01c", "#b8640a"])}${lin(c.id("e"), ["#5b2c06", "#3a1a04"])}</defs>` + rect(0, 0, c.w, c.h, "#2a1203");
    for (let row = 0; row * s * 1.5 < c.h + s; row++)
      for (let i = -1; i * dx < c.w + dx; i++) {
        const x = i * dx + (row % 2 ? dx / 2 : 0);
        const y = row * s * 1.5;
        const full = c.r(0, 1) < 0.42;
        const hex = (k: number, dy = 0) => Array.from({ length: 6 }, (_, j): [number, number] => [x + Math.cos(((j * 60 - 90) * Math.PI) / 180) * s * k, y + dy + Math.sin(((j * 60 - 90) * Math.PI) / 180) * s * k]);
        out += poly(hex(0.97), "#8a4a0b") + poly(hex(0.84), full ? `url(#${c.id("m")})` : `url(#${c.id("e")})`, `opacity="${full ? f(c.r(0.75, 1)) : 1}"`);
        if (full) out += line(`M${f(x - s * 0.45)} ${f(y - s * 0.3)}Q${f(x - s * 0.25)} ${f(y - s * 0.6)} ${f(x + s * 0.1)} ${f(y - s * 0.62)}`, "#fff3c4", s * 0.09, 'opacity=".7"');
      }
    // o mel escorre do alto
    let d = "M0 0";
    let x = 0;
    while (x < c.w) {
      const w = c.r(5, 14) * c.u * (c.thin ? 2.4 : 1);
      const len = c.h * (c.r(0, 1) < 0.35 ? c.r(0.3, 0.62) : c.r(0.08, 0.2));
      d += `L${f(x)} ${f(c.h * 0.07)}Q${f(x + w * 0.2)} ${f(c.h * 0.07)} ${f(x + w * 0.22)} ${f(len - w * 0.28)}A${f(w * 0.28)} ${f(w * 0.28)} 0 0 0 ${f(x + w * 0.78)} ${f(len - w * 0.28)}Q${f(x + w * 0.8)} ${f(c.h * 0.07)} ${f(x + w)} ${f(c.h * 0.07)}`;
      x += w;
    }
    out += path(`${d}V0Z`, `url(#${c.id("m")})`, 'opacity=".96"');
    const bee = (bx: number, by: number, k: number, rot: number) =>
      `<g transform="translate(${f(bx)} ${f(by)}) rotate(${rot}) scale(${f(k)})"><g fill="#fff" opacity=".72"><ellipse cx="-2" cy="-9" rx="5" ry="9" transform="rotate(-24)"/><ellipse cx="5" cy="-8" rx="4.5" ry="8" transform="rotate(14)"/></g><ellipse rx="11" ry="7.5" fill="#f6b51f"/><path d="M-5-6.7Q-2 0-5 6.7h4Q2 0-1-7.5zM3-7.2Q6 0 3 7.2l4-1.6Q9.5 0 7-5.8z" fill="#2a1503"/><circle cx="-9.5" cy="-1" r="4.6" fill="#2a1503"/><circle cx="-11" cy="-2" r="1.2" fill="#fff"/></g>`;
    const k = c.u * (c.thin ? 1.9 : 0.95);
    return out + bee(c.cx, c.h * 0.6, k, -8) + bee(c.cx + 48 * k, c.h * 0.36, k * 0.62, 12) + (c.thin ? "" : bee(c.w * 0.18, c.h * 0.74, k * 0.7, -20));
  },

  eclipse: (c) => {
    const y = c.h * (c.thin ? 0.5 : 0.42);
    const s = c.u * (c.thin ? 36 : 22);
    return (
      sky(c, ["#060814", "#111a35", "#40284a", "#b4530f"]) +
      stars(c, c.thin ? 70 : 60, 0.7) +
      halo(c, "h1", c.cx, y, s * 3.4, "#ffb35c", 0.55) +
      halo(c, "h2", c.cx, y, s * 1.7, "#fff1d0", 1) +
      times(26, (i) => {
        const a = (i / 26) * 6.283 + c.r(-0.1, 0.1);
        const k = c.r(1.25, 1.9);
        return line(`M${f(c.cx + Math.cos(a) * s)} ${f(y + Math.sin(a) * s)}L${f(c.cx + Math.cos(a) * s * k)} ${f(y + Math.sin(a) * s * k)}`, "#ffe2ae", s * 0.035, 'opacity=".35"');
      }) +
      circ(c.cx, y, s, "#fff6df") +
      circ(c.cx, y, s * 0.91, "#07070d") +
      ridge(c, c.h * 0.86, c.h * 0.05, c.u * 40, "#1a0e16") +
      ridge(c, c.h * 0.95, c.h * 0.04, c.u * 26, "#0a0609")
    );
  },

  inverno: (c) => {
    const g = c.h * 0.84;
    const lx = c.cx + c.u * (c.thin ? 60 : 24);
    const d = c.cx - c.u * (c.thin ? 40 : 20);
    const s = c.u * (c.thin ? 0.92 : 0.62);
    return (
      sky(c, ["#0c1a33", "#24456e", "#7f9fc4"]) +
      stars(c, 50, 0.5) +
      times(c.w / (c.u * 11), (i) => pine(i * c.u * 11 + c.r(-4, 4) * c.u, g, c.u * c.r(38, 62), "#4d6d92")) +
      times(c.w / (c.u * 17), (i) => {
        const x = i * c.u * 17 + c.r(-5, 5) * c.u;
        return Math.abs(x - c.cx) < c.u * (c.thin ? 100 : 48) ? "" : pine(x, g + 5 * c.u, c.u * c.r(56, 92), "#16304f", "#dbe9f7");
      }) +
      halo(c, "l", lx, c.h * 0.36, c.u * 52, "#ffc46b", 0.75) +
      ridge(c, g, c.h * 0.02, c.u * 45, "#e8f1fa") +
      `<ellipse cx="${f(lx)}" cy="${f(g + 7 * c.u)}" rx="${f(26 * c.u)}" ry="${f(5 * c.u)}" fill="#ffd79a" opacity=".6"/>` +
      // o lampião
      `<g transform="translate(${f(lx)} ${f(g + 6 * c.u)}) scale(${f(c.u * 0.62)})"><path d="M-2 0V-72h4V0zM-6 0h12l-2-7h-8z" fill="#141d2b"/><path d="M-8-76h16l4-22H-12z" fill="#ffe3a3"/><path d="M-8-76h16l4-22H-12zM-14-98h28L6-108H-6zM0-98v22" fill="none" stroke="#141d2b" stroke-width="2.6"/><path d="M-14-98h28L6-108H-6z" fill="#141d2b"/></g>` +
      // a porta, aberta para a neve
      `<g transform="translate(${f(d)} ${f(g + 7 * c.u)}) scale(${f(s)})"><path d="M-30 0V-78Q-30-104 0-104T30-78V0z" fill="#3b2212"/><path d="M-23 0V-76Q-23-97 0-97T23-76V0z" fill="#fff3d4"/><path d="M-23 0V-76Q-23-97 0-97V-9L-23 0z" fill="#8a5528"/><path d="M-18-12V-72M-11-13V-86M-4-14V-92" stroke="#5e3617" stroke-width="1.6"/><circle cx="-4.5" cy="-48" r="2.2" fill="#f2c25a"/><path d="M23 0L52 13H-40L-23 0z" fill="#fff3d4" opacity=".55"/></g>` +
      ridge(c, c.h * 0.96, c.h * 0.02, c.u * 30, "#f7fbff") +
      times(c.thin ? 70 : 60, () => circ(c.r(0, c.w), c.r(0, c.h), c.u * c.r(0.4, 1.1), "#fff", 'opacity=".75"'))
    );
  },

  tita: (c) => {
    const sea = c.h * 0.66;
    const spine = (x: number, s: number) => {
      const t = Math.sign(x - c.cx) * s * 0.14; // as de fora caem um pouco para o lado
      const pts = [[-0.3, 0.1], [-0.27, -0.3], [-0.36, -0.4], [-0.2, -0.5], [-0.24, -0.64], [-0.08, -0.74], [0, -1.08], [0.1, -0.72], [0.24, -0.6], [0.19, -0.47], [0.36, -0.36], [0.28, -0.24], [0.32, 0.1]];
      return poly(pts.map(([a, b]): [number, number] => [x + a * s - b * t, sea + b * s]), `url(#${c.id("esp")})`, `stroke="#5fe8ff" stroke-width="${f(s * 0.018)}" stroke-linejoin="round"`);
    };
    const k = c.u * (c.thin ? 1.25 : 1);
    return (
      sky(c, ["#030a14", "#07243b", "#0d4a63"]) +
      stars(c, 36, 0.4) +
      times(c.w / (c.u * 7), (i) => {
        const x = i * c.u * 7;
        const t = c.u * c.r(5, 21) * (Math.abs(x - c.cx) < c.u * 90 ? 0.55 : 1);
        return rect(x, sea - t, c.u * 6, t, "#051a2a") + times(3, () => (c.r(0, 1) < 0.5 ? rect(x + c.r(0.8, 4.5) * c.u, sea - c.r(0.15, 0.9) * t, c.u * 0.9, c.u * 0.9, "#ffd98a", 'opacity=".8"') : ""));
      }) +
      `<g opacity=".22">${[-0.9, -0.35, 0.5].map((a, i) => poly([[c.cx + (i - 1) * c.u * 110, sea], [c.cx + (i - 1) * c.u * 110 + Math.sin(a) * c.h - c.u * 9, 0], [c.cx + (i - 1) * c.u * 110 + Math.sin(a) * c.h + c.u * 9, 0]], "#d8f6ff")).join("")}</g>` +
      halo(c, "az", c.cx, sea, c.u * 95, "#22d3ff", 0.85) +
      `<defs>${lin(c.id("esp"), ["#8df3ff", "#0f6f93", "#03121e"])}</defs><ellipse cx="${f(c.cx)}" cy="${f(sea + 6 * c.u)}" rx="${f(104 * k)}" ry="${f(26 * k)}" fill="#03101a"/>` +
      [[-86, 20], [-62, 32], [-36, 48], [-4, 62], [30, 50], [58, 34], [82, 22]].map(([x, s]) => spine(c.cx + x * k, s * k)).join("") +
      rect(0, sea, c.w, c.h, "#041a29") +
      halo(c, "az2", c.cx, sea + c.u * 4, c.u * 60, "#22d3ff", 0.6) +
      times(c.thin ? 60 : 44, () => {
        const x = c.r(0, c.w);
        const y = c.r(sea + c.u * 2, c.h);
        const s = c.u * c.r(4, 13);
        return line(`M${f(x - s)} ${f(y)}q${f(s / 2)} ${f(-c.u * 1.6)} ${f(s)} 0t${f(s)} 0`, Math.abs(x - c.cx) < c.u * 80 ? "#7eeaff" : "#1d5a75", c.u * 0.6, 'opacity=".7"');
      })
    );
  },

  reino: (c) => {
    const g = c.h * 0.8;
    const col = (x: number, t: number, cap = true) => `${rect(x - 4 * c.u, g - t, 8 * c.u, t + 4 * c.u, "#8d9a86")}${rect(x - 4 * c.u, g - t, 2.6 * c.u, t + 4 * c.u, "#b9c4ad")}${cap ? rect(x - 6 * c.u, g - t - 4 * c.u, 12 * c.u, 4.5 * c.u, "#a5b19b") : poly([[x - 4 * c.u, g - t], [x - 1 * c.u, g - t - 5 * c.u], [x + 1 * c.u, g - t - 1 * c.u], [x + 4 * c.u, g - t - 3 * c.u], [x + 4 * c.u, g - t + c.u]], "#a5b19b")}`;
    const stone = (x: number, s: number) =>
      `<g transform="translate(${f(x)} ${f(g + 5 * c.u)}) scale(${f(s * c.u)})"><path d="M-11 0C-14-18-10-34-1-37S13-22 12 0z" fill="#4c5d5c"/><path d="M-11 0C-14-18-10-34-1-37-7-26-7-12-5 0z" fill="#6d807b"/><path d="M1-28a5 5 0 11-1 9M0-19v11M-5-12h10" fill="none" stroke="#7dffe0" stroke-width="2" stroke-linecap="round"/></g>`;
    const k = c.thin ? 1.5 : 1;
    return (
      sky(c, ["#2b5f7f", "#7fb7a8", "#f6d79a"]) +
      halo(c, "sol", c.cx + 62 * c.u, c.h * 0.46, c.u * 62, "#fff0bf", 0.95) +
      cloud(c, c.w * 0.2, c.h * 0.26, c.u * 9, "#fff6e0", 0.6) +
      cloud(c, c.w * 0.62, c.h * 0.18, c.u * 7, "#fff6e0", 0.5) +
      ridge(c, c.h * 0.6, c.h * 0.1, c.u * 60, "#5c9186") +
      ridge(c, c.h * 0.7, c.h * 0.05, c.u * 48, "#3f7a5c") +
      ridge(c, g, c.h * 0.025, c.u * 40, "#2f6a3f") +
      col(c.cx - 58 * c.u * k, 46 * c.u) + col(c.cx - 38 * c.u * k, 46 * c.u) +
      path(`M${f(c.cx - 66 * c.u * k)} ${f(g - 48 * c.u)}h${f(36 * c.u * k)}v${f(-6 * c.u)}h${f(-36 * c.u * k)}z`, "#a5b19b") +
      col(c.cx - 6 * c.u, 24 * c.u, false) + col(c.cx + 64 * c.u * k, 38 * c.u, false) +
      halo(c, "p1", c.cx + 28 * c.u, g - 12 * c.u, 30 * c.u, "#5cffd8", 0.7) +
      stone(c.cx + 28 * c.u, c.thin ? 1.1 : 0.95) + stone(c.cx + 46 * c.u * k, 0.55) +
      times(c.w / (c.u * 2.4), (i) => { const x = i * c.u * 2.4; const t = c.u * c.r(4, 11); return line(`M${f(x)} ${f(c.h)}q${f(c.r(-1, 1) * c.u)} ${f(-t * 0.6)} ${f(c.r(-3, 3) * c.u)} ${f(-t)}`, c.r(0, 1) < 0.5 ? "#1f5230" : "#4d9a55", c.u * 0.9); })
    );
  },

  dragoes: (c) => {
    const dragon = (x: number, y: number, s: number, flip = 1) =>
      `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s * flip)} ${f(s)})"><path d="M-46 2C-34-5-22-5-12-1-18-14-30-24-46-28-30-32-12-28-2-8 6-24 22-34 40-34 28-26 20-14 17-3 24-6 30-10 37-10l4-4 1 5c6 1 9 4 10 6-5 2-10 2-14 1C31 6 20 9 8 9-8 9-24 5-34 7l-8 6 1-7-8-2z" fill="#1c1420"/><path d="M-46-28C-30-32-12-28-2-8L-12-1M40-34C28-26 20-14 17-3" fill="none" stroke="#ff9a4d" stroke-width="1.2" opacity=".7"/></g>`;
    return (
      sky(c, ["#243b63", "#b4583c", "#ffc27a"]) +
      halo(c, "sol", c.cx, c.h * 0.6, c.u * 80, "#ffe9b0", 1) +
      circ(c.cx, c.h * 0.6, c.u * 15, "#fff4d2") +
      times(c.thin ? 9 : 6, (i) => cloud(c, ((i + 0.3) * c.w) / (c.thin ? 9 : 6), c.h * c.r(0.2, 0.5), c.u * c.r(5, 9), "#ffb884", 0.5)) +
      dragon(c.cx - 14 * c.u, c.h * 0.36, c.u * (c.thin ? 1.05 : 0.8)) +
      dragon(c.cx + 74 * c.u, c.h * 0.3, c.u * 0.4) + dragon(c.cx - 88 * c.u, c.h * 0.54, c.u * 0.32, -1) +
      poly([[0, c.h], [0, c.h * 0.42], [c.u * 14, c.h * 0.4], [c.u * 26, c.h * 0.56], [c.u * 34, c.h * 0.6], [c.u * 44, c.h]], "#2a1a26") +
      poly([[c.w, c.h], [c.w, c.h * 0.3], [c.w - c.u * 12, c.h * 0.36], [c.w - c.u * 24, c.h * 0.5], [c.w - c.u * 40, c.h * 0.62], [c.w - c.u * 52, c.h]], "#2a1a26") +
      times(c.w / (c.u * 24), (i) => cloud(c, i * c.u * 24 + c.r(-6, 6) * c.u, c.h * 0.94, c.u * c.r(9, 14), i % 2 ? "#ffd9b0" : "#f3a978", 0.95)) +
      times(26, () => circ(c.r(0, c.w), c.r(0, c.h), c.u * c.r(0.4, 1), "#ffdf9e", 'opacity=".85"'))
    );
  },

  galaxia: (c) => {
    const y = c.h * 0.5;
    const s = c.u * (c.thin ? 34 : 21);
    const px = c.cx + c.u * (c.thin ? 120 : 62);
    return (
      sky(c, ["#05050f", "#11103a", "#07071a"]) +
      halo(c, "n1", c.w * 0.3, c.h * 0.7, c.h * 1.1, "#7c3aed", 0.4) + halo(c, "n2", c.w * 0.7, c.h * 0.2, c.h * 1.2, "#0e7490", 0.4) +
      stars(c, c.thin ? 150 : 130) +
      times(c.thin ? 90 : 70, () => {
        const a = c.r(0, 6.283);
        const d0 = c.h * c.r(0.25, 1.4);
        const d1 = d0 * c.r(1.15, 1.6);
        const e = c.thin ? 3.4 : 1.3;
        return line(`M${f(c.cx + Math.cos(a) * d0 * e)} ${f(y + Math.sin(a) * d0)}L${f(c.cx + Math.cos(a) * d1 * e)} ${f(y + Math.sin(a) * d1)}`, c.r(0, 1) < 0.5 ? "#a5c8ff" : "#fff", c.u * c.r(0.4, 1), `opacity="${f(c.r(0.35, 0.9))}"`);
      }) +
      halo(c, "c", c.cx, y, c.u * 34, "#dbeafe", 0.9) +
      `<defs>${lin(c.id("pl"), ["#ffcf9a", "#d9775a", "#5b2a55"], 0.6)}<clipPath id="${c.id("cp")}">${circ(px, y, s, "#000")}</clipPath></defs>` +
      `<g transform="rotate(-18 ${f(px)} ${f(y)})">${circ(px, y, s, `url(#${c.id("pl")})`)}<g clip-path="url(#${c.id("cp")})" opacity=".35">${times(5, (i) => rect(px - s, y - s + i * s * 0.42, s * 2, s * c.r(0.08, 0.2), i % 2 ? "#fff1dc" : "#7a2d4a"))}</g><path d="M${f(px - s * 1.75)} ${f(y)}A${f(s * 1.75)} ${f(s * 0.36)} 0 0 0 ${f(px + s * 1.75)} ${f(y)}" fill="none" stroke="#ffe3c2" stroke-width="${f(s * 0.13)}" opacity=".9"/><path d="M${f(px - s * 1.48)} ${f(y)}A${f(s * 1.48)} ${f(s * 0.27)} 0 0 0 ${f(px + s * 1.48)} ${f(y)}" fill="none" stroke="#c98a76" stroke-width="${f(s * 0.06)}"/></g>`
    );
  },

  teias: (c) => {
    const g = c.h;
    const web = (x: number, sx: number, R: number) => {
      const rays = [2, 22, 42, 62, 88].map((a) => [Math.cos((a * Math.PI) / 180) * sx, Math.sin((a * Math.PI) / 180)]);
      return line(rays.map(([a, b]) => `M${f(x)} 0L${f(x + a * R)} ${f(b * R)}`).join(""), "#fff", c.u * 0.8, 'opacity=".9"') + [0.24, 0.44, 0.66, 0.9].map((k) => line(rays.map(([a, b], i) => { const X = x + a * R * k; const Y = b * R * k; if (!i) return `M${f(X)} ${f(Y)}`; const [pa, pb] = rays[i - 1]; return `Q${f(x + ((a + pa) / 2) * R * k * 0.8)} ${f(((b + pb) / 2) * R * k * 0.8)} ${f(X)} ${f(Y)}`; }).join(""), "#fff", c.u * 0.7, 'opacity=".85"')).join("");
    };
    const block = (n: number, lo: number, hi: number, fill: string, win: string, sw: number) => times(n, (i) => {
      const w = c.w / n;
      const t = c.h * c.r(lo, hi);
      const x = i * w;
      return rect(x, g - t, w + 0.6, t, fill, `stroke="#0b0b18" stroke-width="${f(sw)}"`) + (c.r(0, 1) < 0.3 ? line(`M${f(x + w / 2)} ${f(g - t)}v${f(-c.u * 9)}`, "#0b0b18", sw) : "") + times(Math.floor(t / (c.u * 9)) * 3, (j) => (c.r(0, 1) < 0.55 ? rect(x + w * (0.16 + (j % 3) * 0.26), g - t + c.u * 5 + Math.floor(j / 3) * c.u * 9, w * 0.14, c.u * 4.5, win) : ""));
    });
    const dot = c.u * (c.thin ? 6 : 4);
    return (
      sky(c, ["#1d3fae", "#e0445c", "#ffd166"]) +
      `<defs><pattern id="${c.id("ret")}" width="${f(dot)}" height="${f(dot)}" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">${circ(dot / 2, dot / 2, dot * 0.27, "#0f1f6b")}</pattern>${lin(c.id("mk"), ["#fff", "#000"])}<mask id="${c.id("m")}">${rect(0, 0, c.w, c.h, `url(#${c.id("mk")})`)}</mask></defs>` +
      rect(0, 0, c.w, c.h, `url(#${c.id("ret")})`, `mask="url(#${c.id("m")})" opacity=".55"`) +
      circ(c.cx, c.h * 0.58, c.u * 22, "#fff3c9", `stroke="#0b0b18" stroke-width="${f(c.u * 1.2)}"`) +
      block(c.w / (c.u * 15), 0.28, 0.6, "#5a2a6b", "#ff9a76", c.u) + block(c.w / (c.u * 20), 0.12, 0.42, "#1b1536", "#ffd86b", c.u * 1.2) +
      web(0, 1, c.h * (c.thin ? 1.7 : 0.72)) + web(c.w, -1, c.h * (c.thin ? 1.9 : 0.88)) +
      line(`M${f(c.cx - 40 * c.u)} 0V${f(c.h * 0.34)}`, "#fff", c.u * 0.7) + `<g transform="translate(${f(c.cx - 40 * c.u)} ${f(c.h * 0.36)}) scale(${f(c.u * 0.9)})"><ellipse rx="5" ry="6" fill="#0b0b18"/><circle cy="7" r="3.4" fill="#0b0b18"/><path d="M-4-2l-7-4-2-6M-5 1l-9 0-3 5M-4 4l-6 5 0 6M4-2l7-4 2-6M5 1l9 0 3 5M4 4l6 5 0 6" fill="none" stroke="#0b0b18" stroke-width="1.5"/></g>`
    );
  },

  copa: (c) => {
    const y = c.h * 0.6;
    const flag = (x: number, k: number, s: number) => `<g transform="translate(${f(x)} ${f(y - 4 * c.u)}) rotate(${k}) scale(${f(s * c.u)})"><path d="M0 0V-34" stroke="#e8e8e8" stroke-width="1.6"/><path d="M0-34q8-4 16 0t16 0v18q-8 4-16 0t-16 0z" fill="#17a04a"/><path d="M4-25l12-7 12 7-12 7z" fill="#ffd93b"/><circle cx="16" cy="-25" r="4" fill="#1d4fc4"/></g>`;
    const b = c.u * (c.thin ? 0.72 : 0.62);
    return (
      sky(c, ["#071a3a", "#12407a", "#2f7fb8"]) +
      times(c.thin ? 6 : 4, (i) => { const n = c.thin ? 6 : 4; const x = ((i + 0.5) * c.w) / n; return halo(c, `r${i}`, x, c.h * 0.12, c.u * 40, "#fff", 0.75) + rect(x - 7 * c.u, c.h * 0.08, 14 * c.u, 6 * c.u, "#dfe9f5", `rx="${f(c.u)}"`) + times(4, (j) => circ(x - 5 * c.u + j * 3.3 * c.u, c.h * 0.11, 1.2 * c.u, "#fff")); }) +
      rect(0, c.h * 0.28, c.w, c.h * 0.36, "#0d2447") +
      times((c.w / c.u) * (c.thin ? 1.5 : 2.4), () => circ(c.r(0, c.w), c.r(c.h * 0.3, c.h * 0.61), c.u * c.r(0.9, 1.5), ["#ffd93b", "#17a04a", "#ffd93b", "#f4f6fa", "#1d4fc4", "#0e7a38"][Math.floor(c.r(0, 5.99))], `opacity="${f(c.r(0.55, 1))}"`)) +
      rect(0, y, c.w, 3 * c.u, "#e8edf4") +
      times(c.w / (c.u * 24), (i) => poly([[i * c.u * 24, y + 3 * c.u], [(i + 1) * c.u * 24, y + 3 * c.u], [(i + 1) * c.u * 24 + ((i + 1) * c.u * 24 - c.cx) * 0.5, c.h], [i * c.u * 24 + (i * c.u * 24 - c.cx) * 0.5, c.h]], i % 2 ? "#1f9a47" : "#187e3a")) +
      line(`M${f(c.cx - 60 * c.u)} ${f(c.h * 0.86)}a${f(60 * c.u)} ${f(13 * c.u)} 0 0 1 ${f(120 * c.u)} 0M0 ${f(c.h * 0.86)}H${f(c.w)}`, "#fff", c.u * 0.9, 'opacity=".75"') +
      flag(c.cx - 54 * c.u, -8, 1) + flag(c.cx + 40 * c.u, 7, 1.15) + (c.thin ? flag(c.cx - 130 * c.u, 5, 0.9) + flag(c.cx + 120 * c.u, -6, 1) : "") +
      `<ellipse cx="${f(c.cx)}" cy="${f(c.h * 0.95)}" rx="${f(20 * b)}" ry="${f(3 * b)}" fill="#000" opacity=".35"/><g transform="translate(${f(c.cx)} ${f(c.h * 0.8)}) scale(${f(b)})"><circle r="20" fill="#f8fafc"/><path d="M0-8l7.6 5.5-2.9 9h-9.4l-2.9-9z" fill="#17233f"/><path d="M0-8v-12M7.6-2.5l11.4-4M4.7 6.5l7 10M-4.7 6.5l-7 10M-7.6-2.5L-19-6.5" stroke="#17233f" stroke-width="1.5"/><path d="M-6-19q6 4 12 0M15-13q0 7 4.5 10M12 16q-6-1-10 4M-12 16q6-1 10 4M-15-13q0 7-4.5 10" fill="#17233f"/><circle r="20" fill="none" stroke="#0b1530" stroke-width="1.2"/></g>`
    );
  },

  pantano: (c) => {
    const g = c.h * 0.74;
    const tree = (x: number, s: number, k: number, fill: string) => `<g transform="translate(${f(x)} ${f(g + 6 * c.u)}) scale(${f(s * c.u * k)} ${f(s * c.u)})"><path d="M-9 0C-4-10-5-24-7-36-8-46-16-52-26-56-14-55-7-51-4-46-5-60-10-70-16-80-6-72 0-62 2-50 5-58 12-66 24-70 14-62 8-52 7-38 6-24 6-10 13 0z" fill="${fill}"/><path d="M-22-55q1 9-1 15M20-68q2 8 0 17M-13-76q-1 7 1 13" stroke="${fill}" stroke-width="1.3" fill="none"/></g>`;
    const reed = (x: number) => { const t = c.u * c.r(16, 34); const k = c.r(-3, 3) * c.u; return line(`M${f(x)} ${f(c.h)}Q${f(x)} ${f(c.h - t * 0.6)} ${f(x + k)} ${f(c.h - t)}`, "#1c2a10", c.u * 0.9) + `<ellipse cx="${f(x + k)}" cy="${f(c.h - t - 3 * c.u)}" rx="${f(1.5 * c.u)}" ry="${f(4.2 * c.u)}" fill="#6b4522"/>`; };
    return (
      sky(c, ["#1a2a1c", "#4c6330", "#a8a552"]) +
      halo(c, "lua", c.cx + 20 * c.u, c.h * 0.4, c.u * 58, "#f3efae", 0.8) + circ(c.cx + 20 * c.u, c.h * 0.4, c.u * 9, "#f8f4c4") +
      times(c.w / (c.u * 42), (i) => tree(i * c.u * 42 + c.r(-8, 8) * c.u, c.r(0.6, 0.85), i % 2 ? 1 : -1, "#3c5130")) +
      rect(0, g - 9 * c.u, c.w, 18 * c.u, "#c9cf7c", 'opacity=".16"') +
      times(c.w / (c.u * 95) + 1, (i) => tree(i * c.u * 95 + 14 * c.u, 1.05, i % 2 ? -1 : 1, "#18230f")) +
      ridge(c, g, c.h * 0.02, c.u * 50, "#3a3a18") +
      `<g><ellipse cx="${f(c.cx)}" cy="${f(c.h * 0.9)}" rx="${f(78 * c.u)}" ry="${f(11 * c.u)}" fill="#5b4a23"/><ellipse cx="${f(c.cx)}" cy="${f(c.h * 0.9)}" rx="${f(72 * c.u)}" ry="${f(8.5 * c.u)}" fill="#7a6a33"/>${[34, 20, 9].map((r) => `<ellipse cx="${f(c.cx + 16 * c.u)}" cy="${f(c.h * 0.9)}" rx="${f(r * c.u)}" ry="${f(r * 0.17 * c.u)}" fill="none" stroke="#c9be76" stroke-width="${f(0.8 * c.u)}" opacity=".7"/>`).join("")}${circ(c.cx - 34 * c.u, c.h * 0.89, 3 * c.u, "#94853f", 'opacity=".9"')}${circ(c.cx - 27 * c.u, c.h * 0.91, 1.8 * c.u, "#94853f")}</g>` +
      times(c.w / (c.u * 13), (i) => (Math.abs(i * c.u * 13 - c.cx) < 66 * c.u ? "" : reed(i * c.u * 13 + c.r(-4, 4) * c.u))) +
      times(c.thin ? 34 : 20, (i) => { const x = c.r(0, c.w); const y = c.r(c.h * 0.2, c.h * 0.85); return (i < 9 ? halo(c, `v${i}`, x, y, c.u * 7, "#e6ff7a", 0.8) : "") + circ(x, y, c.u * 1.1, "#f4ffb8"); })
    );
  },

  blocos: (c) => {
    const s = c.u * (c.thin ? 14 : 8);
    const n = Math.ceil(c.w / s);
    let out = sky(c, ["#5aa9f0", "#a9d6fb"]);
    out += rect(c.cx + 5 * s, s * (c.thin ? 0.6 : 1), 2 * s, 2 * s, "#fff6c2") + rect(c.cx + 5.3 * s, s * (c.thin ? 0.9 : 1.3), 1.4 * s, 1.4 * s, "#fffce8");
    out += times(c.w / (s * 14), (i) => { const x = Math.round(i * 14 + c.r(0, 5)) * s; const y = s * (c.thin ? 0.5 : 1.5); return rect(x, y + s * 0.5, 5 * s, s * 0.9, "#fff", 'opacity=".9"') + rect(x + s, y, 2.5 * s, s * 0.6, "#fff", 'opacity=".9"'); });
    let top = c.thin ? 3 : 5;
    const cube = (x: number, y: number, a: string, b: string, d: string) => rect(x, y, s + 0.4, s + 0.4, a) + rect(x, y, s, s * 0.13, b, 'opacity=".75"') + rect(x + s * 0.87, y, s * 0.13, s, d, 'opacity=".55"') + times(c.thin ? 1 : 4, () => rect(x + Math.floor(c.r(0, 6.99)) * (s / 8), y + Math.floor(c.r(1, 6.99)) * (s / 8), s / 8, s / 8, c.r(0, 1) < 0.5 ? b : d, 'opacity=".6"'));
    for (let i = 0; i <= n; i++) {
      if (c.r(0, 1) < 0.4) top = Math.max(c.thin ? 2 : 3, Math.min(c.thin ? 4 : 6, top + (c.r(0, 1) < 0.5 ? -1 : 1)));
      for (let j = 0; j < top; j++) {
        const x = i * s;
        const y = c.h - (j + 1) * s;
        const d = top - 1 - j;
        if (!d) out += cube(x, y, "#7a5433", "#9c7148", "#5a3b21") + rect(x, y, s + 0.4, s * 0.32, "#5fae3a") + times(4, (k) => rect(x + k * (s / 4), y + s * 0.3, s / 4 + 0.3, s * c.r(0.02, 0.2), "#4c9430"));
        else if (d < 2) out += cube(x, y, "#7a5433", "#9c7148", "#5a3b21");
        else {
          out += cube(x, y, "#7d8288", "#a0a5ab", "#5c6167");
          const ore = c.r(0, 1) < 0.16 ? (c.r(0, 1) < 0.5 ? "#5ef0e6" : "#ffd447") : "";
          if (ore) out += times(5, () => rect(x + Math.floor(c.r(1, 6)) * (s / 8), y + Math.floor(c.r(1, 6)) * (s / 8), s / 5, s / 6, ore));
        }
      }
      if (c.r(0, 1) < 0.1 && i % 5 !== 0) {
        const x = i * s;
        const y = c.h - top * s;
        const t = c.thin ? 1 : 2;
        out += times(t, (k) => cube(x, y - (k + 1) * s, "#6b4a2b", "#8a6540", "#4b3219")) + [[-1, 0], [0, 0], [1, 0], [0, 1]].map(([dx, dy]) => cube(x + dx * s, y - (t + 1 + dy) * s, "#3f8a35", "#5fb04f", "#2b6425")).join("");
      }
    }
    return out;
  },

  "sexta-treze": (c) => {
    const g = c.h * 0.74;
    const m = c.cx + c.u * 16;
    const k = c.u * (c.thin ? 1.15 : 0.95);
    return (
      sky(c, ["#0b0716", "#2a1740", "#5d3468"]) + stars(c, 60, 0.6) +
      halo(c, "l", m, c.h * 0.4, c.u * 80, "#e9d8ff", 0.65) + circ(m, c.h * 0.42, c.u * 29, "#f4ead0") +
      [[-9, -8, 5], [8, 4, 7], [-4, 11, 4], [13, -13, 3]].map(([x, y, r]) => circ(m + x * c.u, c.h * 0.42 + y * c.u, r * c.u, "#ddcfae", 'opacity=".7"')).join("") +
      times(c.w / (c.u * 30), (i) => { const x = i * c.u * 30; const t = c.u * c.r(18, 34); return Math.abs(x - c.cx) < c.u * 40 ? "" : rect(x, g - t, c.u * 22, t + 9 * c.u, "#160d22") + poly([[x - 3 * c.u, g - t], [x + 11 * c.u, g - t - 13 * c.u], [x + 25 * c.u, g - t]], "#0f0819") + (c.r(0, 1) < 0.5 ? rect(x + 8 * c.u, g - t * 0.6, 5 * c.u, 6 * c.u, "#ffcf6b", 'opacity=".9"') : ""); }) +
      // a escada encostada
      `<g transform="translate(${f(c.cx - 48 * c.u)} ${f(g + 4 * c.u)}) rotate(14) scale(${f(c.u)})"><path d="M-5 0V-62M5 0V-62${times(8, (i) => `M-5 ${-6 - i * 7}H5`)}" stroke="#7a5638" stroke-width="2" fill="none"/></g>` +
      // muro
      rect(0, g, c.w, c.h - g, "#2b1b33") + rect(0, g, c.w, 3 * c.u, "#4a3154") +
      times((c.w / (c.u * 14)) * 3, (i) => { const row = i % 3; return rect(Math.floor(i / 3) * 14 * c.u + (row % 2 ? 7 * c.u : 0), g + (4.5 + row * 7.5) * c.u, 12.5 * c.u, 6 * c.u, "#38243f", `opacity="${f(c.r(0.6, 1))}"`); }) +
      // o gato
      `<g transform="translate(${f(m)} ${f(g + c.u)}) scale(${f(k * 0.8)})"><path d="M-13 0C-17-14-13-25-8-30L-11-46-3-39Q3-41 8-39L15-46 14-30C19-24 21-12 18 0z" fill="#0a0610"/><path d="M17-2C32 0 36-10 31-20 28-26 33-32 38-29" fill="none" stroke="#0a0610" stroke-width="5" stroke-linecap="round"/><ellipse cx="-2.5" cy="-31" rx="3.2" ry="3.7" fill="#d8ff4a"/><ellipse cx="8" cy="-31" rx="3.2" ry="3.7" fill="#d8ff4a"/><path d="M-2.5-34v6M8-34v6" stroke="#0a0610" stroke-width="1.5"/><path d="M2-26l1.5 1.5L5-26M-9-26l-10-2M-9-24l-10 2M14-26l10-2M14-24l10 2" stroke="#6d5a7c" stroke-width=".9" fill="none"/></g>`
    );
  },

  esgoto: (c) => {
    const bw = c.u * 16;
    const bh = c.u * 8;
    const px = c.cx + 34 * c.u;
    return (
      rect(0, 0, c.w, c.h, "#0d1512") +
      times(Math.ceil(c.h / bh) * Math.ceil(c.w / bw + 1), (i) => { const cols = Math.ceil(c.w / bw + 1); const row = Math.floor(i / cols); return rect((i % cols) * bw - (row % 2 ? bw / 2 : 0), row * bh, bw - c.u, bh - c.u, ["#23352c", "#2a3f34", "#1e2e27", "#304a3b"][Math.floor(c.r(0, 3.99))], `rx="${f(c.u * 0.8)}"`); }) +
      halo(c, "g", c.cx - 26 * c.u, c.h * 0.55, c.u * 90, "#4dff7a", 0.4) + halo(c, "g2", c.cx + 110 * c.u, c.h * 0.4, c.u * 70, "#c05cff", 0.4) +
      // grafite
      `<g transform="translate(${f(c.cx - 52 * c.u)} ${f(c.h * 0.5)}) scale(${f(c.u)})"><path d="M-30 14C-34-6-18-22 0-16 16-26 36-12 30 6 24 20-10 26-30 14z" fill="#37e06a"/><path d="M-24 10C-26-4-14-14 0-9 13-17 28-8 24 5 18 14-8 19-24 10z" fill="#8dffab"/><path d="M-20 16v12M-6 19v18M10 18v9M22 12v16" stroke="#37e06a" stroke-width="3.4" stroke-linecap="round"/><path d="M-13 5l5-11 5 11M4-6v11M4-6l8 5M12-6l8 11M20-6l-8 11" fill="none" stroke="#0d3a1b" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g>` +
      line(`M${f(c.cx + 92 * c.u)} ${f(c.h * 0.68)}l${f(16 * c.u)} ${f(-26 * c.u)} ${f(9 * c.u)} ${f(15 * c.u)} ${f(15 * c.u)} ${f(-27 * c.u)}m${f(-11 * c.u)} ${f(3 * c.u)}l${f(11 * c.u)} ${f(-3 * c.u)} ${f(2 * c.u)} ${f(11 * c.u)}`, "#d98bff", 4 * c.u) +
      // cano grosso e a tampa
      `<defs>${lin(c.id("cano"), ["#7c8a7f", "#48554c", "#232c27"])}</defs>` + rect(0, c.h * 0.03, c.w, 11 * c.u, `url(#${c.id("cano")})`) +
      times(c.w / (c.u * 70) + 1, (i) => rect(i * 70 * c.u + 10 * c.u, c.h * 0.03 - c.u, 5 * c.u, 13 * c.u, "#5e6b62", `rx="${f(c.u)}"`)) +
      `<g transform="translate(${f(px)} ${f(c.h * 0.52)}) scale(${f(c.u * 0.95)})"><circle r="31" fill="#0a0f0c"/><circle r="29" fill="#3b4a41"/><circle r="22" fill="#060908"/><g fill="#d8ff6b"><ellipse cx="-7" cy="0" rx="4" ry="5"/><ellipse cx="8" cy="0" rx="4" ry="5"/></g><circle cx="-6" cy="1" r="1.8" fill="#0a0f0c"/><circle cx="7" cy="1" r="1.8" fill="#0a0f0c"/>${times(8, (i) => circ(Math.cos(i * 0.785) * 25.5, Math.sin(i * 0.785) * 25.5, 1.7, "#8b9a8f"))}</g>` +
      path(`M0 ${f(c.h)}V${f(c.h * 0.88)}${times(Math.ceil(c.w / (c.u * 20)), () => `q${f(5 * c.u)} ${f(-3 * c.u)} ${f(10 * c.u)} 0t${f(10 * c.u)} 0`)}V${f(c.h)}Z`, "#2fae55", 'opacity=".85"') +
      times(6, (i) => `<ellipse cx="${f(c.r(0, c.w))}" cy="${f(c.h * c.r(0.6, 0.85))}" rx="${f(c.u * 26)}" ry="${f(c.u * 9)}" fill="#c8ffd8" opacity="${f(0.05 + i * 0.01)}"/>`)
    );
  },

  amarela: (c) => {
    const g = c.h * 0.8;
    const house = (x: number, s: number, wall: string, roof: string) => `<g transform="translate(${f(x)} ${f(g + 3 * c.u)}) scale(${f(s * c.u)})"><path d="M-16 0V-22H16V0z" fill="${wall}"/><path d="M-20-22L-6-37H6L20-22z" fill="${roof}"/><path d="M8-34v-9h5v13z" fill="#b0563b"/><path d="M-4 0v-12h8V0z" fill="#7b4a2c"/><path d="M-13-17h6v6h-6zM7-17h6v6H7z" fill="#dff4ff" stroke="#fff" stroke-width="1.2"/></g>`;
    const k = c.u * (c.thin ? 1.05 : 0.92);
    return (
      sky(c, ["#4ea6ea", "#bfe5ff"]) +
      times(c.w / (c.u * 62) + 1, (i) => cloud(c, i * 62 * c.u + c.r(0, 26) * c.u, c.h * c.r(0.16, 0.36), c.u * c.r(6, 11), "#fff", 0.96)) +
      ridge(c, c.h * 0.7, c.h * 0.05, c.u * 60, "#8fd06a") +
      times(c.w / (c.u * 46), (i) => { const x = i * 46 * c.u + 10 * c.u; return Math.abs(x - c.cx) < 46 * c.u ? "" : house(x, 1, ["#ffd23f", "#ffe07a", "#f7b733"][i % 3], ["#d1495b", "#6a8fd8", "#4a8f6a"][(i * 2) % 3]); }) +
      ridge(c, g, c.h * 0.012, c.u * 50, "#63b248") +
      `<ellipse cx="${f(c.cx)}" cy="${f(g + 13 * c.u)}" rx="${f(48 * c.u)}" ry="${f(5 * c.u)}" fill="#3f8a30" opacity=".6"/>` +
      `<g transform="translate(${f(c.cx)} ${f(g + 13 * c.u)}) scale(${f(k)})" stroke="#5a3012" stroke-width="1.4" stroke-linejoin="round"><path d="M-34-6V-32Q-34-38-27-38H27Q34-38 34-32V-6z" fill="#c9702c"/><path d="M-1-38V-18M-24-28h.1M24-28h.1M12-28h.1M-12-28h.1" fill="none" stroke-width="1.8" stroke-linecap="round"/><path d="M-32-18H-1V-5H-32zM1-18H32V-5H1z" fill="#de8a43"/><path d="M-42-2V-20Q-42-26-36-26T-31-20V-2zM42-2V-20Q42-26 36-26T31-20V-2z" fill="#b85f20"/><path d="M-36-2v5M36-2v5" stroke-width="3"/><path d="M-34-5H34v5H-34z" fill="#a9561c"/><path d="M9-26l14-3 4 14-14 3z" fill="#ffd23f"/></g>` +
      `<g transform="translate(${f(c.cx - 58 * c.u)} ${f(g + 13 * c.u)}) scale(${f(k * 0.8)})"><path d="M-1.5 0V-46h3V0zM-9 0H9l-3-4H-6z" fill="#5a3012"/><path d="M-11-44L-6-62H6l5 18z" fill="#ffe27a" stroke="#5a3012" stroke-width="1.4"/></g>`
    );
  },

  gelo: (c) => {
    const shard = (x: number, y: number, s: number, a: number, up = -1) => `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(a)}) scale(${f(s)} ${f(s * -up)})"><path d="M-7 0L-6-34 0-46 6-33 7 0z" fill="#8fd0ee"/><path d="M-7 0L-6-34 0-46-1 0z" fill="#d8f3ff"/><path d="M2 0L0-46 6-33 7 0z" fill="#5aa7d6"/></g>`;
    const aur = (y: number, color: string, o: number) => { let d = `M0 ${f(y)}`; const st = c.u * 40; const p = Array.from({ length: Math.ceil(c.w / st) + 1 }, () => c.r(-9, 9) * c.u); p.forEach((v, i) => (d += `S${f(i * st + st * 0.5)} ${f(y + v)} ${f((i + 1) * st)} ${f(y + v * 0.4)}`)); return path(`${d}V${f(y - 44 * c.u)}H0Z`, color, `opacity="${o}"`); };
    const cluster = (x: number, k: number) => [[-26, 0.7, -24], [-13, 1.05, -10], [0, 1.5, 0], [14, 1.1, 11], [26, 0.65, 25]].map(([dx, s, a]) => shard(x + dx * k * c.u, c.h * 0.94, s * k * c.u, a)).join("");
    return (
      sky(c, ["#0a1638", "#1c4478", "#79bfe0"]) +
      `<defs><linearGradient id="${c.id("a1")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6ff0c8" stop-opacity="0"/><stop offset="1" stop-color="#6ff0c8"/></linearGradient><linearGradient id="${c.id("a2")}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b79bff" stop-opacity="0"/><stop offset="1" stop-color="#b79bff"/></linearGradient></defs>` +
      stars(c, 70, 0.6) + aur(c.h * 0.42, `url(#${c.id("a2")})`, 0.5) + aur(c.h * 0.54, `url(#${c.id("a1")})`, 0.5) +
      ridge(c, c.h * 0.66, c.h * 0.13, c.u * 26, "#3b78a8", true) + ridge(c, c.h * 0.78, c.h * 0.07, c.u * 20, "#8cc6e4", true) +
      ridge(c, c.h * 0.9, c.h * 0.015, c.u * 50, "#e6f6ff") +
      cluster(c.cx, c.thin ? 1 : 0.92) + (c.thin ? cluster(c.cx - 190 * c.u, 0.6) + cluster(c.cx + 170 * c.u, 0.7) : cluster(c.w * 0.12, 0.5) + cluster(c.w * 0.9, 0.55)) +
      times(c.thin ? 40 : 14, () => shard(c.r(0, c.w), 0, c.u * c.r(0.12, 0.42), 0, 1)) +
      times(50, () => circ(c.r(0, c.w), c.r(0, c.h), c.u * c.r(0.4, 1), "#fff", 'opacity=".8"'))
    );
  },

  premiacao: (c) => {
    const fold = c.u * 9;
    const cur = (x0: number, n: number) => times(n, (i) => rect(x0 + i * fold, 0, fold + 0.5, c.h * 0.86, `url(#${c.id("cor")})`));
    const side = c.thin ? Math.ceil(c.w / fold) : 9;
    const k = c.u * (c.thin ? 0.8 : 0.72);
    return (
      `<defs>${lin(c.id("cor"), ["#5e0f18", "#c22a37", "#8d1a25", "#4b0a12"], 1, 0)}${lin(c.id("ouro"), ["#fff3b8", "#f0b429", "#a86a08"], 0.7)}${lin(c.id("fx"), ["#fff6d8", "#fff6d800"])}</defs>` +
      rect(0, 0, c.w, c.h, "#160409") + (c.thin ? cur(0, side) : cur(0, side) + cur(c.w - side * fold, side) + halo(c, "f", c.cx, c.h * 0.4, c.h * 0.9, "#7a1f2b", 0.7)) +
      `<g opacity=".34">${[-70, -26, 26, 70].map((x) => poly([[c.cx + x * 1.9 * c.u - 3 * c.u, 0], [c.cx + x * 1.9 * c.u + 3 * c.u, 0], [c.cx + x * 0.25 * c.u + 20 * c.u, c.h], [c.cx + x * 0.25 * c.u - 20 * c.u, c.h]], `url(#${c.id("fx")})`)).join("")}</g>` +
      rect(0, c.h * 0.86, c.w, c.h * 0.14, "#3a1a10") + rect(0, c.h * 0.86, c.w, 1.5 * c.u, "#8a4a26") +
      halo(c, "t", c.cx, c.h * 0.5, c.u * 54, "#ffd978", 0.75) +
      `<g transform="translate(${f(c.cx)} ${f(c.h * 0.88)}) scale(${f(k)})"><path d="M-22 0h44v-9h-44z" fill="#2a1518"/><path d="M-15-9h30v-8h-30z" fill="#4a2428"/><path d="M-5-17q3-10 0-20h10q-3 10 0 20z" fill="url(#${c.id("ouro")})"/><path d="M-20-82h40v14Q20-38 0-36-20-38-20-68z" fill="url(#${c.id("ouro")})"/><path d="M-20-76h-12q0 22 16 24M20-76h12q0 22-16 24" fill="none" stroke="#e0a11e" stroke-width="4"/><path d="M0-74l4 8.5 9.2 1.2-6.7 6.5 1.7 9.2L0-53l-8.2 4.4 1.7-9.2-6.7-6.5 9.2-1.2z" fill="#fff7d6"/><path d="M-14-78q-1 22 6 32" stroke="#fffbe6" stroke-width="2.6" fill="none" opacity=".8"/></g>` +
      times(c.thin ? 80 : 60, () => { const x = c.r(0, c.w); const y = c.r(0, c.h * 0.95); return rect(x, y, 2.4 * c.u, 1.2 * c.u, ["#ffd978", "#fff3c4", "#e0a11e"][Math.floor(c.r(0, 2.99))], `transform="rotate(${f(c.r(0, 180))} ${f(x)} ${f(y)})" opacity=".85"`); })
    );
  },

  anel: (c) => {
    const g = c.h * 0.82;
    const mx = c.cx + c.u * (c.thin ? 90 : 38);
    const s = c.u * (c.thin ? 0.95 : 0.85);
    const rx = c.cx - c.u * (c.thin ? 20 : 34);
    return (
      sky(c, ["#120a0e", "#3a1814", "#a8431a"]) +
      halo(c, "f", mx, c.h * 0.24, c.u * 74, "#ff8a2b", 0.95) +
      times(12, () => cloud(c, c.r(0, c.w), c.h * c.r(0.06, 0.24), c.u * c.r(8, 15), "#1c0f12", 0.55)) +
      ridge(c, c.h * 0.7, c.h * 0.1, c.u * 24, "#4a2119", true) +
      `<g transform="translate(${f(mx)} ${f(g + 8 * c.u)}) scale(${f(s)})"><path d="M-86 0L-52-26-34-34-17-66-8-62 0-67 9-63 18-66 32-38 50-28 88 0z" fill="#1b0f10"/><path d="M-17-66L-34-34-52-26-86 0h40l22-28z" fill="#33191a"/><path d="M-11-64Q0-58 13-65L6-50 9-38 1-24 5-10-6-22-3-36-8-48z" fill="#ff7a1f"/><path d="M-6-62Q1-58 8-63L3-49 5-38 0-28-1-40z" fill="#ffd36b"/></g>` +
      ridge(c, g, c.h * 0.04, c.u * 22, "#241113", true) + ridge(c, c.h * 0.93, c.h * 0.03, c.u * 30, "#12080a") +
      // o caminho
      path(`M${f(c.cx - 12 * c.u)} ${f(c.h)}C${f(c.cx + 10 * c.u)} ${f(c.h * 0.93)} ${f(c.cx - 8 * c.u)} ${f(c.h * 0.9)} ${f(mx - 24 * c.u)} ${f(g)}C${f(c.cx - 2 * c.u)} ${f(c.h * 0.91)} ${f(c.cx + 22 * c.u)} ${f(c.h * 0.94)} ${f(c.cx + 9 * c.u)} ${f(c.h)}Z`, "#7a4a2b", 'opacity=".75"') +
      `<defs>${lin(c.id("o"), ["#fff1a8", "#f2b22a", "#8a4d05", "#f7cf5a"], 1)}</defs>` + halo(c, "br", rx, c.h * 0.62, c.u * 40, "#ffcf5a", 0.6) +
      `<g transform="translate(${f(rx)} ${f(c.h * 0.62)}) scale(${f(c.u * (c.thin ? 1.05 : 0.95))})"><ellipse rx="21" ry="23" fill="none" stroke="url(#${c.id("o")})" stroke-width="8"/><ellipse rx="25" ry="27" fill="none" stroke="#5e3503" stroke-width=".9"/><ellipse rx="17" ry="19" fill="none" stroke="#5e3503" stroke-width=".9"/><path d="M-19-10A21 23 0 01-4-22.5" fill="none" stroke="#fffbe0" stroke-width="2.6" stroke-linecap="round"/><path d="M8 21l2-3 2 2 2-4 2 2 1-4 2 1 0-4" fill="none" stroke="#ff7a1f" stroke-width="1.3"/></g>` +
      times(40, () => circ(c.r(0, c.w), c.r(c.h * 0.1, c.h), c.u * c.r(0.3, 0.9), "#ffb25a", 'opacity=".85"'))
    );
  },

  sotao: (c) => {
    const g = c.h * 0.84;
    const k = c.u * 0.78;
    const win = (x: number, y: number, on = false) => `<path d="M${x - 4} ${y}v-9q0-4 4-4t4 4v9z" fill="${on ? "#ffd98a" : "#241a33"}" stroke="#0c0814" stroke-width="1"/><path d="M${x} ${y}v-13M${x - 4} ${y - 6}h8" stroke="#0c0814" stroke-width=".8"/>`;
    return (
      sky(c, ["#0e0b1f", "#33264d", "#8a4a63"]) + stars(c, 50, 0.5) +
      halo(c, "l", c.cx - 70 * c.u, c.h * 0.26, c.u * 44, "#f4e3ff", 0.7) + circ(c.cx - 70 * c.u, c.h * 0.26, 9 * c.u, "#f7efdc") +
      times(c.w / (c.u * 15), (i) => { const x = i * 15 * c.u + c.r(-3, 3) * c.u; return Math.abs(x - c.cx) < 66 * c.u ? "" : pine(x, g + 4 * c.u, c.u * c.r(38, 66), "#17102a"); }) +
      halo(c, "s", c.cx, c.h * 0.24, c.u * 32, "#ffb347", 0.8) +
      `<g transform="translate(${f(c.cx)} ${f(g + 4 * c.u)}) scale(${f(k)})"><path d="M-56 0V-44H56V0z" fill="#3b2a50"/><path d="M-62-44L-46-66H46L62-44z" fill="#1c1329"/><path d="M-20 0V-72H20V0z" fill="#47335f"/><path d="M-26-70L0-104 26-70z" fill="#1c1329"/><path d="M-54-62h8v-14h-8zM42-62h8v-16h-8z" fill="#2a1c3b"/><circle cy="-82" r="6" fill="#ffd98a" stroke="#0c0814" stroke-width="1.2"/><path d="M0-88v12M-6-82H6" stroke="#0c0814" stroke-width="1"/><path d="M-3-78q3-7 6 0v4h-6z" fill="#3b1420"/>${win(-46, -20)}${win(-32, -20, true)}${win(32, -20)}${win(46, -20)}${win(-11, -46)}${win(11, -46)}${win(0, -46)}<path d="M-7 0V-20Q0-27 7-20V0z" fill="#7a1f33" stroke="#0c0814" stroke-width="1.2"/><circle cx="4" cy="-10" r="1.2" fill="#ffd98a"/><path d="M-24 0h48l4 4h-56z" fill="#6a5580"/></g>` +
      ridge(c, g + 5 * c.u, c.h * 0.012, c.u * 40, "#1a1228") +
      times(c.w / (c.u * 6), (i) => { const x = i * 6 * c.u; return Math.abs(x - c.cx) < 12 * c.u ? "" : line(`M${f(x)} ${f(c.h)}V${f(c.h * 0.85)}`, "#07040d", c.u) + poly([[x - 1.5 * c.u, c.h * 0.86], [x, c.h * 0.81], [x + 1.5 * c.u, c.h * 0.86]], "#07040d"); }) +
      rect(0, c.h * 0.9, c.cx - 11 * c.u, c.u, "#07040d") + rect(c.cx + 11 * c.u, c.h * 0.9, c.w, c.u, "#07040d")
    );
  },

  caco: (c) => {
    const y = c.h * 0.5;
    const worlds = [["#ff9d5c", "#7a1f4b"], ["#6fe7ff", "#143a8a"], ["#b7ff8a", "#0f5c46"], ["#ffd6f2", "#7b3fd0"], ["#ffe08a", "#b4430c"], ["#c9d6ff", "#1e1b4b"]];
    const n = c.thin ? 46 : 26;
    return (
      sky(c, ["#07060f", "#1b1440", "#07060f"]) + stars(c, 110) +
      halo(c, "c", c.cx, y, c.h * (c.thin ? 1.6 : 0.8), "#8f7bff", 0.75) +
      `<defs>${worlds.map((w, i) => lin(c.id(`w${i}`), w, 0.5)).join("")}</defs>` +
      times(n, (i) => {
        const a = c.r(0, 6.283);
        const d = c.r(0.2, 1);
        const x = c.cx + Math.cos(a) * d * c.w * 0.52;
        const yy = y + Math.sin(a) * d * c.h * 0.52;
        const s = c.u * c.r(6, 15) * (0.6 + d * 0.8);
        const pts = wobble(c, x, yy, s, 4 + (i % 3));
        const id = c.id(`k${i}`);
        return `<clipPath id="${id}">${poly(pts, "#000")}</clipPath><g clip-path="url(#${id})">${poly(pts, `url(#${c.id(`w${i % 6}`)})`)}${circ(x + s * 0.2, yy - s * 0.25, s * 0.28, "#fff", 'opacity=".75"')}${poly([[x - s * 1.2, yy + s], [x - s * 0.4, yy + s * 0.05], [x + s * 0.1, yy + s * 0.45], [x + s * 0.6, yy + s * 0.12], [x + s * 1.3, yy + s]], "#0b0920", 'opacity=".6"')}</g>${poly(pts, "none", `stroke="#fff" stroke-width="${f(c.u * 0.7)}" stroke-linejoin="round" opacity=".85"`)}`;
      }) +
      times(9, (i) => { let x = c.cx; let yy = y; let d = `M${f(x)} ${f(yy)}`; const a = (i / 9) * 6.283; for (let j = 0; j < 5; j++) { x += Math.cos(a + c.r(-0.6, 0.6)) * c.u * 17 * (c.thin ? 2 : 1); yy += Math.sin(a + c.r(-0.6, 0.6)) * c.u * 11; d += `L${f(x)} ${f(yy)}`; } return line(d, "#e9e4ff", c.u * 0.9, 'opacity=".8"'); }) +
      halo(c, "m", c.cx, y, c.u * 26, "#fff", 1)
    );
  },

  portas: (c) => {
    const g = c.h * 0.86;
    const k = c.u * (c.thin ? 0.82 : 0.74);
    const gap = c.u * (c.thin ? 105 : 62);
    const door = (x: number, cor: string, frame: string, leaf: string, inner: string, round = false) => {
      const top = round ? "Q-22-88 0-88T22-66" : "V-88H22V-66";
      return halo(c, `p${Math.round(x)}`, x, g - 34 * k, c.u * 50, cor, 0.7) + poly([[x - 22 * k, g], [x + 22 * k, g], [x + 40 * k, c.h], [x - 40 * k, c.h]], cor, 'opacity=".4"') + `<g transform="translate(${f(x)} ${f(g)}) scale(${f(k)})"><path d="M-28 0V${round ? "-68Q-28-95 0-95T28-68V0" : "-95H28V0"}z" fill="${frame}"/><path d="M-22 0V-66${top}V0z" fill="${leaf}"/>${inner}</g>`;
    };
    return (
      rect(0, 0, c.w, c.h, "#120d1c") + `<defs>${lin(c.id("par"), ["#241a38", "#392a52"])}${lin(c.id("cos"), ["#6fe7ff", "#5b3fd0", "#120a3a"], 0.6)}</defs>` + rect(0, 0, c.w, g, `url(#${c.id("par")})`) +
      times(c.w / (c.u * 18), (i) => rect(i * 18 * c.u, 0, c.u * 0.8, g, "#1b1329", 'opacity=".7"')) + rect(0, g - 2 * c.u, c.w, 3 * c.u, "#5a4478") + rect(0, g + c.u, c.w, c.h, "#1a1226") +
      times(c.thin ? 9 : 4, (i) => { const x = ((i + 0.5) * c.w) / (c.thin ? 9 : 4); return Math.abs(x - c.cx) < gap * 1.3 && c.thin ? "" : halo(c, `v${i}`, x, c.h * 0.2, c.u * 20, "#ffcf7a", 0.45); }) +
      door(c.cx - gap, "#ff9a3c", "#6b5a4a", "#4b2f1a", `<path d="M-22-60H22M-22-20H22" stroke="#2b190c" stroke-width="2"/><path d="M-8 0V-84M8 0V-84" stroke="#2b190c" stroke-width="1.4"/><circle cy="-42" r="8" fill="none" stroke="#f7c948" stroke-width="3.6"/><path d="M-5.5-47a8 8 0 014-3" stroke="#fffbe0" stroke-width="1.5" fill="none"/>`, true) +
      door(c.cx, "#8f7bff", "#4a4f78", `url(#${c.id("cos")})`, `<g fill="#fff"><circle cx="-12" cy="-70" r="1.2"/><circle cx="9" cy="-60" r="1.6"/><circle cx="-4" cy="-30" r="1.1"/><circle cx="13" cy="-22" r="1.3"/></g><path d="M0-88l-5 17 9 9-13 17 11 12-7 14 9 19M-5-71l-14-5M-9-45l-12 7M6-33l15-8M4-62l16 6" fill="none" stroke="#fff" stroke-width="1.7"/>`) +
      door(c.cx + gap, "#ff5c7a", "#e8ddd0", "#8e1f36", `<path d="M-15-80H-3v24h-12zM3-80h12v24H3zM-15-48H-3v40h-12zM3-48h12v40H3z" fill="none" stroke="#5c0f20" stroke-width="2"/><circle cx="16" cy="-42" r="2.6" fill="#f7c948"/><path d="M14.5-34h3l1 6h-5z" fill="#1c0610"/>`)
    );
  },
};

function seeded(seed: string): Rnd {
  let s = 2166136261;
  for (const ch of seed) s = Math.imul(s ^ ch.charCodeAt(0), 16777619) >>> 0;
  return (a, b) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return a + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (b - a);
  };
}

/** O miolo do <svg> da cena. `uid` separa os degradês de duas cenas na mesma página. */
export function drawScene(id: SceneId, w: number, h: number, uid: string): string {
  const thin = w / h > 6;
  return SCENES[id]({ w, h, u: h / 100, r: seeded(id), id: (s) => `${uid}-${s}`, cx: w * (thin ? 0.7 : 0.5), thin });
}
export const SCENE_IDS = Object.keys(SCENES) as SceneId[];
