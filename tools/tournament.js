/* Torneio entre as estratégias de ../ai.js.
 *  - todos contra todos;
 *  - contra "sparrings" que imitam manias humanas (não viram nível, só servem de régua);
 *  - contra o oráculo: conhece o código do adversário (não o sorteio) e joga a melhor
 *    resposta. Mede o quanto cada estratégia é explorável — 50% = inexplorável.
 * Uso: node tools/tournament.js [partidas por confronto] [estratégias separadas por vírgula]
 * Com RR=1 no ambiente, roda só o todos-contra-todos. */
const fs = require('fs'), path = require('path');
const AI = require('../ai.js');
const src = fs.readFileSync(path.join(__dirname, '..', 'values.js'), 'utf8');
AI.loadV(src.match(/"([^"]+)"/)[1], +src.match(/LIQUID_U = (\d+)/)[1]);

const GAMES = +process.argv[2] || 200;
const names = process.argv[3] ? process.argv[3].split(',') : Object.keys(AI.strategies);
const S = AI.strategies;
const clamp = (v, ml) => Math.max(0, Math.min(Math.min(300, ml), Math.round(v) || 0));
const rnd = (a, b) => a + Math.random() * (b - a);
const last = s => s.hist[s.hist.length - 1];
const safe = (v, s) => (v >= s.a && s.a > 5 && s.wa < 4 ? s.a - 5 : v);   // não seca a garrafa à toa

/* ---------- sparrings: manias humanas ---------- */
const sparring = {
  /* cobre por pouco o último lance da CPU */
  tit: s => safe(s.hist.length ? last(s).theirs + rnd(1, 12) : rnd(100, 200), s),
  /* números redondos */
  anchor: s => safe([50, 100, 150, 200, 250][Math.floor(Math.random() * 5)], s),
  /* ganhou: baixa um pouco; perdeu: sobe bastante */
  winstay: s => {
    if (!s.hist.length) return 150;
    const r = last(s);
    return safe(r.mine > r.theirs ? r.mine - rnd(5, 25) : r.mine + rnd(25, 60), s);
  },
  /* alterna lance alto e sacrifício */
  zigzag: s => safe(s.hist.length % 2 ? rnd(0, 10) : rnd(180, 260), s),
  /* economiza no começo e aperta no fim */
  saver: s => safe(s.wb < 2 ? rnd(0, 40) : s.a / (5 - s.wa) * rnd(1, 1.4), s),
  /* sempre perto do mesmo valor */
  steady: s => safe(rnd(140, 170), s),
  /* aleatório puro */
  uniform: s => safe(rnd(0, Math.min(300, s.a)), s),
  /* joga em volta da média do que a CPU costuma pôr */
  mean: s => {
    if (s.hist.length < 2) return 120;
    const h = s.hist.slice(-8), m = h.reduce((t, r) => t + r.theirs, 0) / h.length;
    return safe(m + rnd(5, 35), s);
  },
};

/* ---------- oráculo ---------- */
const flip = h => h.map(r => ({ mine: r.theirs, theirs: r.mine, a: r.b, b: r.a, wa: r.wb, wb: r.wa }));
const oracle = target => s => {
  const dist = target.dist({ a: s.b, b: s.a, wa: s.wb, wb: s.wa, hist: flip(s.hist) });
  const self = AI.interp(s.a, s.b, s.wa, s.wb), cap = Math.min(300, s.a);
  let best = -1, arg = 0;
  for (let y = 0; y <= cap; y++) {
    let ev = 0;
    for (const [x, p] of dist) ev += p * AI.payoff(s, y, x, self);
    if (ev > best + 1e-9) { best = ev; arg = y; }
  }
  return arg;
};

/* devolve 1 (A vence), 0 (B vence) ou 0.5 */
function match(A, B, hA, hB) {
  let a = 1000, b = 1000, wa = 0, wb = 0, ties = 0;
  for (;;) {
    const x = clamp(A({ a, b, wa, wb, hist: hA }), a);
    const y = clamp(B({ a: b, b: a, wa: wb, wb: wa, hist: hB }), b);
    hA.push({ mine: x, theirs: y, a, b, wa, wb });
    hB.push({ mine: y, theirs: x, a: b, b: a, wa: wb, wb: wa });
    if (hA.length > 60) { hA.shift(); hB.shift(); }
    if (x === y) { if (++ties > 40) return 0.5; continue; }
    ties = 0;
    if (x > y) wa++; else wb++;
    a -= x; b -= y;
    if (wa === 5) return 1;
    if (wb === 5) return 0;
    if (a === 0 && b === 0) return wa > wb ? 1 : wa < wb ? 0 : 0.5;
    if (a === 0 && b >= 5) return 0;
    if (b === 0 && a >= 5) return 1;
  }
}
function series(A, B, games) {
  let s = 0;
  const hA = [], hB = [];             // a memória persiste entre partidas do confronto
  for (let g = 0; g < games; g++) s += match(A, B, hA, hB);
  return s / games;
}

const n = names.length, R = names.map(() => new Array(n).fill(null));
for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
  R[i][j] = series(S[names[i]], S[names[j]], GAMES); R[j][i] = 1 - R[i][j];
}
const avg = R.map(r => r.reduce((t, v) => t + (v ?? 0), 0) / (n - 1));
const spNames = process.env.RR ? [] : Object.keys(sparring);
const SP = names.map(k => spNames.map(sp => series(S[k], sparring[sp], GAMES)));
const spAvg = SP.map(r => r.reduce((t, v) => t + v, 0) / r.length);
const OR = names.map(k => (S[k].dist && !process.env.RR ? series(S[k], oracle(S[k]), Math.min(GAMES, 150)) : null));

const order = names.map((_, i) => i).sort((x, y) => avg[y] - avg[x]);
const pad = (s, w) => String(s).padStart(w);
const pct = v => (v === null ? '—' : Math.round(v * 100));
console.log(`${GAMES} partidas por confronto — % de vitórias da linha contra a coluna\n`);
console.log(pad('', 10) + order.map(j => pad(names[j].slice(0, 6), 7)).join('') + pad('MÉDIA', 8));
for (const i of order)
  console.log(pad(names[i], 10) + order.map(j => pad(pct(R[i][j]), 7)).join('') + pad((avg[i] * 100).toFixed(1), 8));
if (!process.env.RR) console.log('\ncontra os sparrings (manias humanas) e contra o oráculo\n');
if (!process.env.RR) console.log(pad('', 10) + spNames.map(k => pad(k.slice(0, 7), 8)).join('') + pad('MÉDIA', 8) + pad('ORÁCULO', 9));
if (!process.env.RR) for (const i of order)
  console.log(pad(names[i], 10) + SP[i].map(v => pad(pct(v), 8)).join('') + pad((spAvg[i] * 100).toFixed(1), 8) + pad(pct(OR[i]), 9));
