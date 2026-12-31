// Mascote do servidor: o motor que desenha os pontos (WebGL puro, sem biblioteca).
// O trabalho é todo da placa de vídeo: a posição de cada ponto sai do shader, e o processador só manda uns números
// por quadro. Para não pesar: 24 quadros por segundo parado, 60 só durante uma troca de forma, e NENHUM quadro
// quando a janela perde o foco (jogando), a aba some ou o desenho sai da tela.
import { isWatching, onCalmChange } from "./assistindo";
import { STRIDE } from "./mascote-pontos";

const VERT = `
attribute vec3 a; attribute vec3 ca; attribute vec2 na;
attribute vec3 b; attribute vec3 cb; attribute vec2 nb;
attribute float s;
uniform float u_m, u_t, u_sleep, u_beat, u_jump, u_px, u_show, u_yaw;
uniform vec3 u_accent;
uniform vec4 u_place;
varying vec4 v;
float h(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  float d = s * .42;
  float k = clamp((u_m - d) / .58, 0., 1.);
  k = k * k * (3. - 2. * k);
  vec3 p = mix(a, b, k);
  vec3 c = mix(ca, cb, k);
  vec2 n = mix(na, nb, k);
  // no caminho os pontos fazem uma curva em volta do eixo em vez de ir em linha reta
  float mid = sin(k * 3.14159);
  float an = mid * (1.6 + 1.4 * h(s * 91.7)) * (h(s * 13.1) > .5 ? 1. : -1.);
  vec2 q = p.xz; float si = sin(an), co = cos(an);
  p.xz = vec2(q.x * co - q.y * si, q.x * si + q.y * co) * (1. + mid * .55 * h(s * 57.3));
  p.y += mid * (h(s * 31.9) - .5) * .7;
  p.xy = p.xy * u_place.w + u_place.xy;
  // respiração (barriga mexe, pés não), batida da música e pulinho
  float up = smoothstep(-1., .7, p.y);
  float br = sin(u_t * mix(1.9, 1.05, u_sleep));
  p.y += br * up * mix(.012, .022, u_sleep);
  p.x *= 1. + br * .012 * (1. - abs(p.y));
  p.y = mix(p.y, (p.y + 1.) * (1. - .075 * u_beat) - 1., 1.);
  p.x *= 1. + .06 * u_beat;
  p.x += sin(u_t * .9) * .03 * up * (1. - u_sleep);
  // dormindo: se encolhe, alarga embaixo e a cabeça pende para um lado
  p.y = mix(p.y, (p.y + 1.) * .72 - 1. - .1 * up * up * max(p.x + .4, 0.), u_sleep);
  p.x = mix(p.x, p.x * (1.1 - .06 * up) + .2 * up * up, u_sleep);
  p.y += u_jump;
  // vira um pouco para os lados: uma imagem só tem a frente, então nunca dá a volta
  float yaw = u_yaw, cy = cos(yaw), sy = sin(yaw);
  p = vec3(p.x * cy + p.z * sy, p.y, p.z * cy - p.x * sy);
  // luz: principal de cima à esquerda, contraluz na cor do servidor e sombra suave embaixo
  vec3 N = normalize(vec3(n.x * cy + sy, n.y, 1.));
  float key = max(dot(N, normalize(vec3(-.45, .65, .7))), 0.);
  float rim = pow(1. - clamp(N.z, 0., 1.), 2.2);
  float ao = mix(.74, 1., smoothstep(-1.05, -.35, p.y));
  c = c * c * (.42 + .82 * key) * ao;
  c += u_accent * u_accent * rim * .55 + vec3(1.) * pow(max(dot(N, normalize(vec3(-.3, .55, 1.15))), 0.), 26.) * .1;
  c = c / (c + .92) * 1.92;
  c = sqrt(max(c, 0.));
  c = mix(c, vec3(dot(c, vec3(.3, .55, .15))), -.12);
  c *= 1. - .42 * u_sleep;
  c += u_accent * mid * .35;
  float w = 1. / (1. - p.z * .16);
  gl_Position = vec4(p.xy * .88 * w, -p.z * .5, 1.);
  float edge = smoothstep(u_show * 1.25, u_show * 1.25 - .25, s);
  gl_PointSize = u_px * w * u_place.z * (1. - mid * .45) * (.86 + .28 * h(s * 7.7));
  v = vec4(clamp(c, 0., 1.), edge * (1. - mid * .25));
}`;
const FRAG = `
precision mediump float;
varying vec4 v;
void main(){
  vec2 q = gl_PointCoord - .5;
  float r = dot(q, q);
  if (r > .25 || v.a < .02) discard;
  gl_FragColor = vec4(v.rgb * (1. - r * .5), 1.) * v.a;
}`;

const ATTRS: [string, number, number, "from" | "to" | "seed"][] = [
  ["a", 3, 0, "from"],
  ["ca", 3, 12, "from"],
  ["na", 2, 24, "from"],
  ["b", 3, 0, "to"],
  ["cb", 3, 12, "to"],
  ["nb", 2, 24, "to"],
  ["s", 1, 0, "seed"],
];

export interface Hat {
  points: Float32Array;
  x: number;
  y: number;
  scale: number;
}

export interface MotorOpts {
  accent: [number, number, number];
  /** a máquina não deu conta: quem usa troca pela imagem parada */
  onSlow?: () => void;
}

const FAST = 1000 / 60;
const CALM = 1000 / 24;
const MORPH = 1150;

/** Pontos espalhados em volta, de onde a figura se monta. */
export function scatter(shape: Float32Array): Float32Array {
  const out = shape.slice();
  for (let i = 0; i < out.length; i += STRIDE) {
    const a = i * 2.399;
    const r = 0.25 + Math.sqrt((i * 0.618) % 1) * 0.72;
    out[i] = Math.cos(a) * r;
    out[i + 1] = Math.sin(a) * r;
    out[i + 2] = Math.sin(i) * 0.4;
  }
  return out;
}

export class Motor {
  private gl: WebGLRenderingContext;
  private prog: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private from: WebGLBuffer;
  private to: WebGLBuffer;
  private seed: WebGLBuffer;
  private hatBuf: WebGLBuffer;
  private hat: Hat | null = null;
  private hatShow = 0;
  private count = 0;
  private morphAt = 0;
  private morphing = false;
  private raf = 0;
  private last = 0;
  private clock = 0;
  private sleep = 0;
  private jumpAt = -1e9;
  private seen = true;
  private slow: number[] = [];
  private io: IntersectionObserver;
  private dead = false;
  sleeping = false;
  dancing = false;
  /** momentos de festa rodam mesmo com a janela sem foco (some sozinho em segundos) */
  always = false;
  private offCalm = () => {};

  static create(canvas: HTMLCanvasElement, opts: MotorOpts): Motor | null {
    // sem placa de vídeo de verdade o navegador desenharia na CPU: melhor a imagem parada
    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: true, stencil: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: true });
    if (!gl) return null;
    try {
      return new Motor(canvas, gl, opts);
    } catch {
      return null;
    }
  }

  private constructor(
    private canvas: HTMLCanvasElement,
    gl: WebGLRenderingContext,
    private opts: MotorOpts,
  ) {
    this.gl = gl;
    const prog = gl.createProgram()!;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, FRAG],
    ] as const) {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      gl.attachShader(prog, sh);
      gl.deleteShader(sh);
    }
    ATTRS.forEach(([name], i) => gl.bindAttribLocation(prog, i, name));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "shader");
    this.prog = prog;
    for (const k of ["m", "t", "sleep", "beat", "jump", "px", "show", "yaw", "accent", "place"]) this.u[k] = gl.getUniformLocation(prog, `u_${k}`);
    [this.from, this.to, this.seed, this.hatBuf] = [0, 0, 0, 0].map(() => gl.createBuffer()!);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.io = new IntersectionObserver((e) => {
      this.seen = !!e[e.length - 1]?.isIntersecting;
      this.wake();
    });
    this.io.observe(canvas);
    this.offCalm = onCalmChange(this.wake);
    window.addEventListener("focus", this.wake);
    document.addEventListener("visibilitychange", this.wake);
    canvas.addEventListener("webglcontextlost", this.lost);
  }

  private lost = (e: Event) => {
    e.preventDefault();
    if (!this.dead) this.opts.onSlow?.();
  };

  /** Troca de forma. A primeira se monta a partir de pontos soltos. As duas precisam ter a mesma quantidade. */
  shape(points: Float32Array, instant = false) {
    const gl = this.gl;
    const n = points.length / STRIDE;
    if (n !== this.count) {
      this.count = n;
      const s = new Float32Array(n);
      for (let i = 0; i < n; i++) s[i] = (i * 0.61803398875) % 1;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.seed);
      gl.bufferData(gl.ARRAY_BUFFER, s, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.to);
      gl.bufferData(gl.ARRAY_BUFFER, scatter(points), gl.STATIC_DRAW);
    }
    [this.from, this.to] = [this.to, this.from];
    gl.bindBuffer(gl.ARRAY_BUFFER, this.to);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
    this.morphAt = instant ? -1e9 : performance.now();
    this.morphing = true;
    this.slow = [];
    this.wake();
  }

  wear(hat: Hat | null) {
    if (hat) {
      this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.hatBuf);
      this.gl.bufferData(this.gl.ARRAY_BUFFER, hat.points, this.gl.STATIC_DRAW);
    }
    this.hat = hat;
    this.wake();
  }

  jump() {
    this.jumpAt = performance.now();
    this.wake();
  }

  /** Um pedaço de quadro só é gasto quando alguém está olhando. */
  private awake() {
    return !this.dead && this.seen && !document.hidden && (this.always || this.morphing || (document.hasFocus() && !isWatching()));
  }

  wake = () => {
    if (this.raf || !this.awake()) return;
    this.last = 0;
    this.raf = requestAnimationFrame(this.frame);
  };

  private frame = (now: number) => {
    this.raf = 0;
    if (!this.awake()) return;
    const busy = this.morphing || now - this.jumpAt < 900;
    const gap = this.last ? now - this.last : CALM;
    // 0.7: o navegador chama no ritmo do monitor; sem folga, um quadro de 24 viraria um de 20
    if (gap < (busy ? FAST * 0.7 : CALM - 4)) {
      this.raf = requestAnimationFrame(this.frame);
      return;
    }
    if (busy && this.last && this.measure(gap)) return;
    this.last = now;
    this.clock += Math.min(gap, 100) / 1000;
    this.sleep += ((this.sleeping ? 1 : 0) - this.sleep) * (1 - Math.exp((-3 * Math.min(gap, 100)) / 1000));
    this.draw(now);
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Troca de forma abaixo de ~22 quadros por segundo: a máquina está apertada, desiste. */
  private measure(gap: number) {
    if (gap < 400) this.slow.push(gap);
    if (this.slow.length < 24) return false;
    const mid = [...this.slow].sort((a, b) => a - b)[12];
    this.slow = [];
    if (mid < 45) return false;
    this.opts.onSlow?.();
    return true;
  }

  private bind(from: WebGLBuffer, to: WebGLBuffer) {
    const gl = this.gl;
    ATTRS.forEach(([, size, offset, which], i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, which === "seed" ? this.seed : which === "from" ? from : to);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, which === "seed" ? 0 : STRIDE * 4, offset);
    });
  }

  private draw(now: number) {
    const { gl, u, canvas } = this;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const px = Math.round(canvas.clientWidth * dpr);
    if (!px || !this.count) return;
    if (canvas.width !== px) canvas.width = canvas.height = px;
    gl.viewport(0, 0, px, px);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.prog);
    const m = Math.min(1, (now - this.morphAt) / MORPH);
    if (m >= 1) this.morphing = false;
    const j = (now - this.jumpAt) / 1000;
    const jump = j < 0.9 ? Math.abs(Math.sin((j / 0.9) * Math.PI * 2)) * 0.2 * (1 - j / 0.9) : 0;
    // o som do YouTube fica dentro do player e não dá para ouvir daqui: a dança é num ritmo fixo (~112 por minuto)
    const beat = this.dancing ? Math.pow(0.5 + 0.5 * Math.cos(this.clock * Math.PI * 2 * 1.87), 3) : 0;
    gl.uniform1f(u.m, m);
    gl.uniform1f(u.t, this.clock);
    gl.uniform1f(u.sleep, this.sleep);
    gl.uniform1f(u.beat, beat);
    gl.uniform1f(u.jump, jump + (this.dancing ? (1 - beat) * 0.05 : 0));
    gl.uniform1f(u.yaw, Math.sin(this.clock * (this.dancing ? 2.9 : 0.55)) * (this.dancing ? 0.3 : 0.2) * (1 - this.sleep));
    // tamanho do ponto: cobre a figura sem buraco, qualquer que seja a quantidade
    gl.uniform1f(u.px, Math.max(1.6, (px * 1.72) / Math.sqrt(this.count)));
    gl.uniform1f(u.show, 1);
    gl.uniform3fv(u.accent, this.opts.accent);
    gl.uniform4f(u.place, 0, 0, 1, 1);
    this.bind(this.from, this.to);
    gl.drawArrays(gl.POINTS, 0, this.count);
    this.hatShow += ((this.hat && !this.morphing ? 1 : 0) - this.hatShow) * 0.14;
    if (this.hat && this.hatShow > 0.02) {
      const h = this.hat;
      gl.uniform1f(u.m, 1);
      gl.uniform1f(u.show, this.hatShow);
      gl.uniform4f(u.place, h.x, h.y + h.scale * 0.8, Math.max(0.75, h.scale * 1.35), h.scale);
      this.bind(this.hatBuf, this.hatBuf);
      gl.drawArrays(gl.POINTS, 0, Math.min(this.count, h.points.length / STRIDE));
    }
  }

  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.io.disconnect();
    this.offCalm();
    window.removeEventListener("focus", this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    for (const b of [this.from, this.to, this.seed, this.hatBuf]) this.gl.deleteBuffer(b);
    this.gl.deleteProgram(this.prog);
  }
}
