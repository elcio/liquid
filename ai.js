/* LIQUID — inteligências da CPU.
 * Funciona no navegador (window.LiquidAI) e no Node (module.exports), para o torneio.
 *
 * Toda estratégia recebe o estado do ponto de vista de quem joga:
 *   { a: meu líquido, b: líquido do adversário, wa: minhas vitórias, wb: vitórias dele,
 *     hist: rounds anteriores [{ mine, theirs, a, b, wa, wb }] }
 * e devolve quantos ml colocar no copo. Nenhuma vê a jogada atual do adversário.
 */
(function () {
'use strict';

const CUP = 300, TARGET = 5, STEP = 5;
let V = null, U = 10, N = 101;   // tabela de valores do jogo resolvido (tools/solve.js)

function loadV(b64, unit) {
  const s = atob(b64);
  U = unit; N = 1000 / U + 1;
  V = new Uint16Array(s.length / 2);
  for (let i = 0; i < V.length; i++) V[i] = s.charCodeAt(2 * i) | (s.charCodeAt(2 * i + 1) << 8);
}

const vAt = (i, j, wa, wb) => V[((i * N + j) * 5 + wa) * 5 + wb] / 65535;

/* chance de eu vencer a partida a partir do estado, com jogo ótimo dos dois lados */
function interp(a, b, wa, wb) {
  const fa = a / U, fb = b / U;
  const i0 = Math.min(N - 1, Math.floor(fa)), j0 = Math.min(N - 1, Math.floor(fb));
  const i1 = Math.min(N - 1, i0 + 1), j1 = Math.min(N - 1, j0 + 1);
  const ta = fa - i0, tb = fb - j0;
  return (1 - ta) * ((1 - tb) * vAt(i0, j0, wa, wb) + tb * vAt(i0, j1, wa, wb)) +
         ta * ((1 - tb) * vAt(i1, j0, wa, wb) + tb * vAt(i1, j1, wa, wb));
}

/* valor do estado logo após um round decidido (ninguém chegou a 5 ainda) */
function after(a, b, wa, wb) {
  if (a <= 0 && b <= 0) return wa > wb ? 1 : wa < wb ? 0 : 0.5;
  if (a <= 0 && b >= 5) return 0;
  if (b <= 0 && a >= 5) return 1;
  return interp(a, b, wa, wb);
}

/* valor, para mim, de eu pôr x e o adversário pôr y */
function payoff(s, x, y, self) {
  if (x === y) return self;
  if (x > y) return s.wa + 1 >= TARGET ? 1 : after(s.a - x, s.b - y, s.wa + 1, s.wb);
  return s.wb + 1 >= TARGET ? 0 : after(s.a - x, s.b - y, s.wa, s.wb + 1);
}

/* ---------- jogo de soma zero em matriz, por simplex ----------
 * A: Float64Array m×n (linha maximiza). Devolve { value, p, q }. */
let buf = new Float64Array(0), basis = new Int32Array(0);
function solveGame(A, m, n, wantStrat) {
  const cols = n + m + 1, last = cols - 1, rows = m + 1;
  if (buf.length < rows * cols) buf = new Float64Array(rows * cols);
  if (basis.length < m) basis = new Int32Array(m);
  const T = buf;
  for (let i = 0; i < m; i++) {
    const r = i * cols;
    for (let j = 0; j < n; j++) T[r + j] = A[i * n + j] + 1;
    for (let k = 0; k < m; k++) T[r + n + k] = k === i ? 1 : 0;
    T[r + last] = 1;
    basis[i] = n + i;
  }
  const o = m * cols;
  for (let j = 0; j < cols; j++) T[o + j] = j < n ? -1 : 0;

  for (let it = 0; it < 20000; it++) {
    const bland = it > 400;                 // anti-ciclagem se demorar
    let enter = -1, most = -1e-9;
    for (let j = 0; j < last; j++) {
      if (T[o + j] < most) { enter = j; if (bland) break; most = T[o + j]; }
    }
    if (enter < 0) break;
    let leave = -1, best = Infinity;
    for (let i = 0; i < m; i++) {
      const aij = T[i * cols + enter];
      if (aij > 1e-9) {
        const r = T[i * cols + last] / aij;
        if (r < best - 1e-12 || (r <= best + 1e-12 && leave >= 0 && basis[i] < basis[leave])) { best = r; leave = i; }
      }
    }
    if (leave < 0) break;
    const lr = leave * cols, pv = T[lr + enter];
    for (let j = 0; j < cols; j++) T[lr + j] /= pv;
    for (let i = 0; i <= m; i++) {
      if (i === leave) continue;
      const r = i * cols, f = T[r + enter];
      if (f !== 0) for (let j = 0; j < cols; j++) T[r + j] -= f * T[lr + j];
    }
    basis[leave] = enter;
  }
  const v = 1 / T[o + last];
  const res = { value: v - 1 };
  if (wantStrat) {
    const p = new Array(m), q = new Array(n).fill(0);
    for (let i = 0; i < m; i++) {
      p[i] = Math.max(0, T[o + n + i] * v);
      if (basis[i] < n) q[basis[i]] = Math.max(0, T[i * cols + last] * v);
    }
    res.p = p; res.q = q;
  }
  return res;
}

/* ---------- utilidades ---------- */
const rnd = (a, b) => a + Math.random() * (b - a);
const rint = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
function sample(p) {
  let t = 0; for (const x of p) t += x;
  let r = Math.random() * t;
  for (let i = 0; i < p.length; i++) { r -= p[i]; if (r <= 0) return i; }
  return p.length - 1;
}

/* lances candidatos numa grade de g ml; acima de (máximo do adversário + 1) é desperdício */
function candidates(cap, oppCap, g) {
  let xs = [];
  for (let x = 0; x <= cap; x += g) xs.push(x);
  if (xs[xs.length - 1] !== cap) xs.push(cap);
  if (oppCap < cap) { xs = xs.filter(x => x <= oppCap); xs.push(oppCap + 1); }
  return xs;
}

/* equilíbrio de Nash do round atual, usando a tabela para avaliar o futuro */
function nash(s, g) {
  const cap = Math.min(CUP, s.a), oc = Math.min(CUP, s.b);
  const xs = candidates(cap, oc, g), ys = candidates(oc, cap, g);
  const m = xs.length, n = ys.length, M = new Float64Array(m * n);
  const self = interp(s.a, s.b, s.wa, s.wb);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) M[i * n + j] = payoff(s, xs[i], ys[j], self);
  const sol = solveGame(M, m, n, true);
  return { xs, ys, M, p: sol.p, q: sol.q, cap, oc, a: s.a, g, self };
}

/* o lance é espalhado dentro da célula da grade, para não ser batido por "grade + 1" */
function spread(x, d) {
  if (!d.g || x === d.cap || (d.oc < d.cap && x === d.oc + 1)) return [x, x];
  let hi = Math.min(x + d.g - 1, d.cap, d.a - 1);
  if (d.oc < d.cap) hi = Math.min(hi, d.oc + 1);
  return [x, Math.max(x, hi)];
}

/* política = s => { d, p }: distribuição p sobre d.xs. Vira estratégia jogável; .dist expõe
 * a distribuição exata de lances (usada pelo oráculo do torneio para medir explorabilidade). */
function playable(policy) {
  const f = s => {
    const r = policy(s), [lo, hi] = spread(r.d.xs[sample(r.p)], r.d);
    return rint(lo, hi);
  };
  f.dist = s => {
    const r = policy(s), out = new Map();
    r.p.forEach((pi, i) => {
      if (pi <= 1e-9) return;
      const [lo, hi] = spread(r.d.xs[i], r.d), w = pi / (hi - lo + 1);
      for (let x = lo; x <= hi; x++) out.set(x, (out.get(x) || 0) + w);
    });
    return out;
  };
  return f;
}

/* ---------- estratégias simples ---------- */
const fixed200 = s => Math.min(200, s.a);

function heuristic(s) {
  const cap = Math.min(CUP, s.a), oppCap = Math.min(CUP, s.b);
  const need = TARGET - s.wa, oppNeed = TARGET - s.wb;
  if (cap === 0) return 0;
  if (oppCap === 0) return Math.min(cap, STEP);
  const mine = s.a / need, theirs = s.b / oppNeed;
  const sure = cap > oppCap ? oppCap + STEP : null;
  let v;
  if (sure !== null && (need === 1 || oppNeed === 1 || sure <= mine * 1.6)) v = sure;
  else if (need === 1 || oppNeed === 1) v = cap;
  else {
    const r = Math.random();
    if (r < 0.18) v = rnd(0, 15);
    else if (r < 0.75) v = Math.max(mine, theirs) * rnd(0.85, 1.35);
    else v = Math.max(mine, theirs) * rnd(1.3, 1.9);
  }
  v = Math.round(v / STEP) * STEP;
  return Math.max(0, Math.min(cap, v));
}

/* divide o que tem pelo que falta ganhar */
function budget(s) {
  const cap = Math.min(CUP, s.a);
  return Math.max(0, Math.min(cap, Math.round(s.a / (TARGET - s.wa) * rnd(0.9, 1.3))));
}

/* cobre o último lance do adversário */
function counter(s) {
  const cap = Math.min(CUP, s.a), oc = Math.min(CUP, s.b);
  if (s.wa === TARGET - 1 || s.wb === TARGET - 1) return Math.min(cap, oc + 1);
  let v;
  if (!s.hist.length) v = rnd(150, 250);
  else if (Math.random() < 0.15) v = rnd(0, 10);
  else v = s.hist[s.hist.length - 1].theirs + rnd(5, 30);
  v = Math.min(Math.round(v), cap, oc + 1);
  if (v >= s.a && s.a > 5) v = s.a - 5;      // não seca a própria garrafa
  return Math.max(0, v);
}

/* ---------- trio de regras fixas ---------- */
/* primeiro round da partida (o histórico atravessa partidas; empate no round 1 não conta) */
function firstRound(s) {
  if (s.wa || s.wb || s.a !== 1000 || s.b !== 1000) return false;
  const l = s.hist[s.hist.length - 1];
  return !(l && l.a === 1000 && l.b === 1000 && !l.wa && !l.wb && l.mine === l.theirs);
}

/* abre entre 50 e 150; depois, o menor entre: último lance do adversário + 1,
 * metade da garrafa e min(garrafa, 40) */
function drip(s) {
  const l = s.hist[s.hist.length - 1];
  if (!l || firstRound(s)) return rint(50, Math.min(150, s.a));
  return Math.max(0, Math.min(l.theirs + 1, Math.floor(s.a / 2), Math.min(s.a, 40)));
}

/* com mais líquido que o adversário, joga a diferença; senão, joga como o de cima */
function balance(s) {
  return s.a <= s.b ? drip(s) : Math.min(CUP, s.a - s.b);
}

/* como o de cima, com duas travas */
function guard(s) {
  let v = balance(s);
  if (s.a > s.b * (TARGET - s.wa)) v = Math.min(CUP, s.a, s.b + 1);   // já dá para cobrir tudo
  if (v >= s.a && s.wa < TARGET - 1) v = Math.floor(v / 2);           // não seca a garrafa antes do 4º ponto
  return v;
}

/* ---------- família Nash ---------- */
const nashPolicy = g => s => { const d = nash(s, g); return { d, p: d.p }; };
const nashG = g => playable(nashPolicy(g));
/* grade grossa sem espalhar: joga certo, mas só em múltiplos de g — um padrão explorável */
const nashCoarse = g => playable(s => { const d = nash(s, g); d.g = 0; return { d, p: d.p }; });
const nash10 = nashG(10);
const soft = pH => s => (Math.random() < pH ? heuristic(s) : nash10(s));

/* ---------- modelo do adversário ----------
 * Vários "palpiteiros" preveem o próximo lance do adversário a partir do histórico; cada um
 * ganha peso conforme acertou no passado (mistura bayesiana). Um deles é o "não sei"
 * (uniforme): se o adversário for imprevisível, ele domina e a confiança cai a zero. */
const KW = 20;                               // largura do núcleo, em ml
const sgn = r => Math.sign(r.theirs - r.mine);

function experts(H, k, st) {                 // previsões para o round k, vendo só H[0..k-1]
  if (k === 0) return [null, null, null, null, null, null];
  const prev = H[k - 1];
  const hist = [];
  for (let t = k - 1, age = 0; t >= 0 && age < 30; t--, age++) hist.push([H[t].theirs, Math.pow(0.9, age)]);
  let cd = 0, cn = 0, br = 0, bn = 0, od = 0, on = 0, sd = 0, sn = 0;
  const o = sgn(prev), need = TARGET - st.wb;
  for (let t = 0; t < k; t++) {
    const r = H[t];
    if (r.b > 0) { br += r.theirs / (r.b / (TARGET - r.wb)); bn++; }
    if (TARGET - r.wb === need) { sd += r.theirs / Math.max(1, Math.min(CUP, r.b)); sn++; }
    if (t > 0) {
      cd += r.theirs - H[t - 1].mine; cn++;
      if (sgn(H[t - 1]) === o) { od += r.theirs - H[t - 1].theirs; on++; }
    }
  }
  return [
    [[prev.theirs, 1]],                                        // repete o último lance
    hist,                                                      // lances habituais
    [[prev.mine + (cn ? cd / cn : 12), 1]],                    // cobre o meu último lance
    bn ? [[br / bn * st.b / need, 1]] : null,                  // fração do orçamento
    on ? [[prev.theirs + od / on, 1]] : null,                  // reage a ganhar/perder
    sn ? [[sd / sn * Math.min(CUP, st.b), 1]] : null,          // mesmo placar, mesma fração do copo
  ];
}

function density(pts, y, c) {
  const u = 1 / (c + 1);
  if (!pts) return u;
  let t = 0, w = 0;
  for (const [p, pw] of pts) {
    const d = Math.abs(y - Math.max(0, Math.min(c, p)));
    if (d < KW) t += pw * (1 - d / KW) / KW;
    w += pw;
  }
  return 0.85 * t / w + 0.15 * u;
}

/* devolve { e: distribuição prevista sobre ys, conf: confiança de 0 a 1 } */
function model(s, ys) {
  const H = s.hist, n = H.length, K = 6;
  const logw = new Array(K + 1).fill(0);     // índice K = uniforme
  for (let t = Math.max(1, n - 40); t < n; t++) {
    const r = H[t], c = Math.min(CUP, r.b), ex = experts(H, t, r), dec = Math.pow(0.93, n - 1 - t);
    for (let k = 0; k < K; k++) logw[k] += dec * Math.log(density(ex[k], r.theirs, c));
    logw[K] += dec * Math.log(1 / (c + 1));
  }
  const top = Math.max(...logw), w = logw.map(l => Math.exp(l - top));
  const ws = w.reduce((x, y) => x + y, 0);
  const c = Math.min(CUP, s.b), ex = experts(H, n, s);
  const e = ys.map(y => {
    let t = w[K] / (c + 1);
    for (let k = 0; k < K; k++) t += w[k] * density(ex[k], y, c);
    return t;
  });
  const es = e.reduce((x, y) => x + y, 0);
  return { e: e.map(x => x / es), conf: (1 - w[K] / ws) * Math.min(1, n / 6) };
}

/* Resposta de Nash restrita: supõe que o adversário segue o modelo com probabilidade rho e
 * joga contra mim (pior caso) no resto. rho = 0 é Nash puro; quanto maior, mais explora o
 * padrão previsto e mais se expõe. rho cresce com a confiança do modelo. */
const rnrPolicy = (g, rhoMax) => s => {
  const d = nash(s, g);
  if (!s.hist.length) return { d, p: d.p };
  const { e, conf } = model(s, d.ys), rho = rhoMax * conf;
  if (rho < 0.02) return { d, p: d.p };
  const m = d.xs.length, n = d.ys.length, R = new Float64Array(m * n);
  for (let i = 0; i < m; i++) {
    let ev = 0;
    for (let j = 0; j < n; j++) ev += d.M[i * n + j] * e[j];
    for (let j = 0; j < n; j++) R[i * n + j] = rho * ev + (1 - rho) * d.M[i * n + j];
  }
  return { d, p: solveGame(R, m, n, true).p };
};
const rnr = (g, rhoMax) => playable(rnrPolicy(g, rhoMax));

const strategies = {
  fixed200, heuristic, budget, counter, drip, balance, guard,
  soft75: soft(0.75), soft50: soft(0.5), soft25: soft(0.25),
  nash50: nashCoarse(50),
  nash: nash10, nash5: nashG(5),
  rnr20: rnr(5, 0.2), rnr35: rnr(5, 0.35), rnr50: rnr(5, 0.5), rnr65: rnr(5, 0.65),
};

/* totalmente aleatório */
const random = s => rint(0, Math.min(CUP, s.a));
strategies.random = random;

/* nome de cada algoritmo, para o jogador saber contra quem joga */
const names = {
  random: 'CAOS', drip: 'CONTA-GOTAS', heuristic: 'APOSTADOR', fixed200: 'METRÔNOMO',
  soft75: 'APRENDIZ', balance: 'BALANÇA', soft50: 'TÁTICO', guard: 'SENTINELA',
  soft25: 'ESTRATEGISTA', nash: 'EQUILIBRISTA', nash5: 'ESFINGE',
  rnr20: 'OBSERVADOR', rnr35: 'ANALISTA', rnr50: 'ORÁCULO',
};

/* Níveis do jogo. Nível 0: aleatório. Ímpares: algoritmos puros, na ordem do torneio
 * todos-contra-todos (tools/tournament.js). Pares: intermediários, alternam uma jogada
 * do nível de baixo com uma do nível de cima. */
const ladder = ['drip', 'heuristic', 'fixed200', 'soft75', 'balance', 'soft50', 'guard',
  'soft25', 'nash', 'nash5', 'rnr20', 'rnr35', 'rnr50'];
const alternate = (lo, hi) => { let k = 0; return s => (k++ % 2 ? hi : lo)(s); };
const levels = [{ key: 'random', name: names.random, play: random }];
ladder.forEach((k, i) => {
  if (i > 0) {
    const lo = ladder[i - 1];
    levels.push({ key: lo + '/' + k, name: names[lo] + ' + ' + names[k], play: alternate(strategies[lo], strategies[k]) });
  }
  levels.push({ key: k, name: names[k], play: strategies[k] });
});

const api = { CUP, TARGET, loadV, solveGame, interp, after, payoff, nash, model, strategies, levels, rnr, nashG };
if (typeof LIQUID_V !== 'undefined') loadV(LIQUID_V, LIQUID_U);
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.LiquidAI = api;
})();
