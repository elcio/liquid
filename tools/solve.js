/* Resolve o jogo por programação dinâmica e grava ../values.js.
 * Estado: (a, b, wa, wb) em unidades de U ml (padrão 10). V = chance de A vencer a partida com
 * jogo ótimo dos dois lados (empate de partida = 0.5). Cada estado é um jogo de matriz
 * (lances simultâneos); o empate de round repete o estado, então V aparece na própria
 * diagonal e é achado por bisseção.
 * Uso: node tools/solve.js [U] */
const fs = require('fs'), path = require('path');
const { solveGame } = require('../ai.js');

const U = +process.argv[2] || 10, N = 1000 / U + 1;
const MAXB = 300 / U;                  // copo de 300 ml
const V = new Float64Array(N * N * 25).fill(NaN);
const idx = (a, b, wa, wb) => ((a * N + b) * 5 + wa) * 5 + wb;
const A = new Float64Array((MAXB + 1) * (MAXB + 1));

let solved = 0;
const t0 = Date.now();
for (let T = 0; T <= 2 * (N - 1); T++) {
  for (let a = Math.max(0, T - (N - 1)); a <= Math.min(N - 1, T); a++) {
    const b = T - a;
    for (let wa = 0; wa < 5; wa++) for (let wb = 0; wb < 5; wb++) {
      const i = idx(a, b, wa, wb);
      if (!Number.isNaN(V[i])) continue;
      let v;
      if (a === 0 && b === 0) v = wa > wb ? 1 : wa < wb ? 0 : 0.5;
      else if (a === 0) v = 0;         // garrafa seca: o outro leva
      else if (b === 0) v = 1;
      else {
        const m = Math.min(MAXB, a) + 1, n = Math.min(MAXB, b) + 1;
        for (let x = 0; x < m; x++) for (let y = 0; y < n; y++) {
          if (x > y) A[x * n + y] = wa === 4 ? 1 : V[idx(a - x, b - y, wa + 1, wb)];
          else if (x < y) A[x * n + y] = wb === 4 ? 0 : V[idx(a - x, b - y, wa, wb + 1)];
        }
        let lo = 0, hi = 1;
        v = 0.5;
        for (let it = 0; it < 40 && hi - lo > 1e-6; it++) {
          v = (lo + hi) / 2;
          for (let k = 0; k < Math.min(m, n); k++) A[k * n + k] = v;
          const g = solveGame(A, m, n, false).value;
          if (g > v) lo = Math.max(lo, Math.min(g, hi)); else hi = Math.min(hi, Math.max(g, lo));
          if (Math.abs(g - v) < 1e-7) { lo = hi = g; }
          v = (lo + hi) / 2;
        }
        solved++;
      }
      V[i] = v;
      V[idx(b, a, wb, wa)] = 1 - v;
    }
  }
}

const out = Buffer.alloc(V.length * 2);
for (let i = 0; i < V.length; i++) out.writeUInt16LE(Math.round(Math.min(1, Math.max(0, V[i])) * 65535), i * 2);
fs.writeFileSync(path.join(__dirname, '..', 'values.js'),
  `/* gerado por tools/solve.js — valores do jogo resolvido, grade de ${U} ml */\nvar LIQUID_U = ${U};\nvar LIQUID_V = "${out.toString('base64')}";\n`);

console.log(`${solved} jogos de matriz resolvidos em ${((Date.now() - t0) / 1000).toFixed(1)}s`);
const show = (a, b, wa, wb) => console.log(`V(${a}ml, ${b}ml, ${wa}x${wb}) = ${V[idx(a / U, b / U, wa, wb)].toFixed(4)}`);
show(1000, 1000, 0, 0); show(1000, 1000, 1, 0); show(800, 1000, 1, 0); show(700, 1000, 1, 0); show(200, 1000, 4, 0); show(500, 500, 2, 2);
