const BOTTLE = 1000, CUP = 300, TARGET = 5;
const LEVELS = LiquidAI.levels;
const $ = id => document.getElementById(id);

let you, cpu, round, phase, cupYou, cupCpu;
let level = 0;        // índice em LEVELS = número do nível
let hist = [];        // rounds já revelados, do ponto de vista da CPU (os níveis altos aprendem com isso)
try {
  // a escada foi reordenada: níveis salvos em versões antigas não valem mais
  level = +localStorage.getItem('liquid-level-v3') || 0;
  level = Math.max(0, Math.min(LEVELS.length - 1, level || 0));
} catch (e) {}

/* ---------- som (sintetizado com Web Audio, sem arquivos) ---------- */
let ac = null, muted = false;
try { muted = localStorage.getItem('liquid-mute') === '1'; } catch (e) {}

function tone(freq, dur, { type = 'square', vol = 0.07, delay = 0, to = 0 } = {}) {
  if (muted) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    const t = ac.currentTime + delay;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ac.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  } catch (e) {}
}
const seq = (notes, step, opts) => notes.forEach((f, i) => tone(f, step * 1.6, { ...opts, delay: i * step }));

const sfx = {
  pour: ml => tone(180 + ml * 2.6, 0.07, { type: 'sine', vol: 0.09 }),
  send: () => seq([440, 660], 0.07),
  barrierUp: () => tone(70, 0.6, { type: 'sawtooth', vol: 0.05, to: 900 }),
  barrierDown: () => tone(700, 0.5, { type: 'sawtooth', vol: 0.04, to: 60 }),
  win: () => seq([523, 659, 784, 1047], 0.09),
  lose: () => seq([392, 311, 233, 175], 0.11, { type: 'sawtooth', vol: 0.05 }),
  tie: () => seq([330, 330], 0.16, { type: 'triangle', vol: 0.1 }),
  matchWin: () => seq([523, 659, 784, 1047, 784, 1047, 1319], 0.12),
  matchLose: () => seq([330, 294, 262, 220, 196, 147], 0.16, { type: 'sawtooth', vol: 0.05 }),
};

function renderMute() {
  $('mute').textContent = muted ? 'SOM: OFF' : 'SOM: ON';
  $('mute').setAttribute('aria-pressed', String(!muted));
}

function reset() {
  you = { ml: BOTTLE, wins: 0 };
  cpu = { ml: BOTTLE, wins: 0 };
  round = 1;
  cupYou = cupCpu = 0;
  $('overlay').classList.remove('show');
  renderLevels();
  startRound();
}

function startRound() {
  phase = 'pour';
  cupYou = cupCpu = 0;
  const s = $('slider');
  s.max = Math.min(CUP, you.ml);
  s.value = 0;
  s.disabled = you.ml === 0;
  const a = $('amount');
  a.max = s.max;
  a.disabled = s.disabled;
  a.value = 0;
  if (!a.disabled && matchMedia('(pointer: fine)').matches) { a.focus(); a.select(); }
  $('action').textContent = 'ENVIAR';
  $('action').disabled = false;
  $('verdict').textContent = '';
  $('barrier').classList.remove('open');
  render();
}

function render() {
  $('round').textContent = `ROUND ${round} · NÍVEL ${level}`;
  $('cpuName').textContent = $('cpuScoreName').textContent = LEVELS[level].name;
  pips('pipsYou', you.wins);
  pips('pipsCpu', cpu.wins);
  fill('youBottle', you.ml - cupYou, BOTTLE);
  fill('youCup', cupYou, CUP);
  fill('cpuBottle', cpu.ml - cupCpu, BOTTLE);
  fill('cpuCup', cupCpu, CUP);
  const a = $('amount');   // não atrapalha a digitação (campo vazio = 0)
  if (!(document.activeElement === a && a.value === '' && cupYou === 0) && a.value !== String(cupYou)) a.value = cupYou;
  $('barrierInfo').textContent = LEVELS[level].name + ' · GARRAFA ' + cpu.ml + ' ml';
}

function fill(id, ml, max) {
  $(id).style.height = (ml / max * 100) + '%';
  $(id + 'Ml').textContent = ml + ' ml';
}

function pips(id, n) {
  $(id).innerHTML = Array.from({ length: TARGET }, (_, i) =>
    `<div class="pip${i < n ? ' on' : ''}"></div>`).join('');
}

/* ---------- IA: decide sem ver o copo do jogador (estratégias em ai.js) ---------- */
function cpuChoice() {
  const s = { a: cpu.ml, b: you.ml, wa: cpu.wins, wb: you.wins, hist };
  let v;
  try { v = LEVELS[level].play(s); }
  catch (e) { console.error(e); v = LiquidAI.strategies.heuristic(s); }
  return Math.max(0, Math.min(Math.min(CUP, cpu.ml), Math.round(v) || 0));
}

function setLevel(n) {
  level = Math.max(0, Math.min(LEVELS.length - 1, n));
  hist = [];
  try { localStorage.setItem('liquid-level-v3', level); } catch (e) {}
  reset();
}

function renderLevels() {
  $('levels').querySelectorAll('button').forEach((b, i) => {
    b.classList.toggle('on', i === level);
    b.setAttribute('aria-pressed', String(i === level));
  });
}

/* ---------- fluxo ---------- */
function send() {
  phase = 'reveal';
  $('slider').disabled = true;
  $('amount').disabled = true;
  $('action').disabled = true;
  cupCpu = cpuChoice();
  hist.push({ mine: cupCpu, theirs: cupYou, a: cpu.ml, b: you.ml, wa: cpu.wins, wb: you.wins });
  if (hist.length > 60) hist.shift();
  render();
  sfx.send();
  $('barrier').classList.add('open');
  setTimeout(sfx.barrierUp, 120);

  setTimeout(() => {
    const v = $('verdict');
    const tie = cupYou === cupCpu;
    if (tie) {
      v.textContent = 'EMPATE · O LÍQUIDO VOLTA';
      v.style.color = '#fff';
      sfx.tie();
      $('action').textContent = 'REPETIR ROUND';
    } else if (cupYou > cupCpu) {
      you.wins++;
      sfx.win();
      v.textContent = `VOCÊ VENCEU O ROUND · ${cupYou} × ${cupCpu}`;
      v.style.color = 'var(--you)';
      $('action').textContent = 'PRÓXIMO ROUND';
    } else {
      cpu.wins++;
      sfx.lose();
      v.textContent = `CPU VENCEU O ROUND · ${cupYou} × ${cupCpu}`;
      v.style.color = 'var(--cpu)';
      $('action').textContent = 'PRÓXIMO ROUND';
    }
    phase = tie ? 'tie' : 'done';
    render();
    if (you.wins === TARGET || cpu.wins === TARGET) setTimeout(endGame, 1300);
    else { $('action').disabled = false; $('action').focus(); }
  }, 750);
}

function next() {
  if (phase === 'done') {           // líquido do copo é descartado
    you.ml -= cupYou;
    cpu.ml -= cupCpu;
    round++;
  }                                 // no empate, volta para a garrafa
  cupYou = cupCpu = 0;
  $('action').disabled = true;
  $('barrier').classList.remove('open');
  sfx.barrierDown();
  render();
  setTimeout(() => {
    if (you.ml === 0 && cpu.ml === 0) endGame();
    else if (cpu.ml === 0 && you.ml >= 5) endGame('you');   // garrafa seca: o outro leva a partida
    else if (you.ml === 0 && cpu.ml >= 5) endGame('cpu');   // ninguém tem mais líquido
    else startRound();
  }, 650);
}

function endGame(dryWinner) {
  const w = dryWinner || (you.wins > cpu.wins ? 'you' : cpu.wins > you.wins ? 'cpu' : null);
  const t = $('endTitle');
  if (w === 'you') { t.textContent = 'VOCÊ VENCEU'; t.style.color = 'var(--you)'; sfx.matchWin(); }
  else if (w === 'cpu') { t.textContent = LEVELS[level].name.includes('+') ? 'CPU VENCEU' : LEVELS[level].name + ' VENCEU'; t.style.color = 'var(--cpu)'; sfx.matchLose(); }
  else { t.textContent = 'EMPATE'; t.style.color = '#fff'; sfx.tie(); }
  const dry = dryWinner === 'you' ? 'A GARRAFA DA CPU SECOU<br>'
    : dryWinner === 'cpu' ? 'SUA GARRAFA SECOU<br>'
    : you.wins < TARGET && cpu.wins < TARGET ? 'AS DUAS GARRAFAS SECARAM<br>' : '';
  $('endText').innerHTML = `${dry}PLACAR ${you.wins} × ${cpu.wins}<br>SOBROU: VOCÊ ${you.ml} ml · CPU ${cpu.ml} ml`;
  const up = w === 'you' && level < LEVELS.length - 1;
  $('nextLevel').hidden = !up;
  $('overlay').classList.add('show');
  (up ? $('nextLevel') : $('again')).focus();
}

$('slider').addEventListener('input', e => {
  if (phase !== 'pour') return;
  cupYou = +e.target.value;
  sfx.pour(cupYou);
  $('sideYou').classList.add('pouring');
  render();
});
$('slider').addEventListener('change', () => $('sideYou').classList.remove('pouring'));
$('amount').addEventListener('input', e => {
  if (phase !== 'pour') return;
  const max = Math.min(CUP, you.ml);
  const v = Math.max(0, Math.min(max, Math.floor(+e.target.value) || 0));
  if (v !== cupYou) sfx.pour(v);
  cupYou = v;
  $('slider').value = v;
  render();
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.repeat) return;
  if (e.target.closest && e.target.closest('.mute, .levels')) return;
  e.preventDefault();
  if ($('overlay').classList.contains('show')) ($('nextLevel').hidden ? $('again') : $('nextLevel')).click();
  else if (!$('action').disabled) $('action').click();
});
$('action').addEventListener('click', () => phase === 'pour' ? send() : next());
$('again').addEventListener('click', reset);
$('nextLevel').addEventListener('click', () => setLevel(level + 1));
$('levels').insertAdjacentHTML('beforeend', LEVELS.map((l, i) => `<button aria-label="Nível ${i}: ${l.name}" title="${l.name}">${i}</button>`).join(''));
$('levels').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) { setLevel([...$('levels').querySelectorAll('button')].indexOf(b)); b.blur(); }
});
$('mute').addEventListener('click', () => {
  muted = !muted;
  try { localStorage.setItem('liquid-mute', muted ? '1' : '0'); } catch (e) {}
  renderMute();
  if (!muted) sfx.send();
});
renderMute();

reset();
