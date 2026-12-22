// 게임 11종을 봇 판으로 끝까지 돌려 연출·소리·끊김·판 끝을 재는 수동 도구. 계측 빌드(fxAudit.vite.mjs)를 preview 로 띄워 둔 채:
//   FX_BASE=http://localhost:5240 FX_OUT=/어디든 node e2e/fxAudit.mjs tichu,omok
//     FX_MODE=shots(기본 — 순간마다 연속 화면) | perf(화면 저장 없이 프레임만)   FX_CPU=4   FX_VIEW=phone|pc   FX_MAX=분(perf 는 시간이 차면 끝)
//     FX_PAR=3 동시에 몇 판   FX_TAG=꼬리표   FX_WIN=0 (오목을 일부러 진다)
// 결과: <FX_OUT>/<게임>-<꼬리표>/log.json(이벤트·소리·연출·긴 프레임을 같은 시계로) + frames/*.jpg
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const BASE = process.env.FX_BASE ?? 'http://localhost:5240';
const OUT = process.env.FX_OUT ?? '/tmp/fx';
const MODE = process.env.FX_MODE ?? 'shots';
const CPU = Number(process.env.FX_CPU ?? 1);
const VIEW = process.env.FX_VIEW ?? 'phone';
const PAR = Number(process.env.FX_PAR ?? 1);
const TAG = process.env.FX_TAG ?? `${MODE}-${VIEW}${CPU > 1 ? `-x${CPU}` : ''}`;
const MAX_MIN = Number(process.env.FX_MAX ?? (MODE === 'perf' ? 3 : 25));
const WIN = process.env.FX_WIN !== '0';

const INJECT = process.env.FX_INJECT ? JSON.parse(readFileSync(process.env.FX_INJECT, 'utf8')) : null;
const GAMES = {
  tichu: { type: 'TICHU', bots: 3, settings: { targetScore: 100, turnSeconds: 30 } },
  skull: { type: 'SKULL_KING', bots: 2, settings: { turnSeconds: 30 } },
  onecard: { type: 'ONE_CARD', bots: 3, settings: { turnSeconds: 10 } },
  yacht: { type: 'YACHT', bots: 1, settings: { turnSeconds: 45 } },
  omok: { type: 'OMOK', bots: 1, settings: { turnSeconds: 30, options: { BOT_LEVEL: 'EASY' } } },
  cloud: { type: 'CLOUD_ROUTE', bots: 1, settings: { turnSeconds: 30, options: { MATCH_LENGTH: 'SHORT' } } },
  artillery: { type: 'ARTILLERY', bots: 1, settings: { turnSeconds: 20 } },
  dambaduk: { type: 'DAMBADUK', bots: 1, settings: { turnSeconds: 30, options: { BOT_LEVEL: 'EASY' } } },
  starsquare: { type: 'STAR_SQUARE', bots: 1, settings: { options: { MATCH_LENGTH: 'SHORT', DIFFICULTY: 'EASY', BOT_LEVEL: 'EASY' } } },
  wordtemp: { type: 'WORD_TEMP', bots: 2, settings: { turnSeconds: 60, options: { MATCH_LENGTH: 'SHORT' } } },
  yut: { type: 'YUT_MADANG', bots: 1, settings: { turnSeconds: 30 } },
};

/** 화면을 연속으로 남길 순간 — 이벤트 이름(게임 공통) 가운데 자주 나는 것은 앞 몇 번만. */
const SHOTS = {
  tichu: { TICHU_DECLARED: 3, WISH_MADE: 2, TRICK_TAKEN: 3, DRAGON_GIVEN: 2, PLAYER_FINISHED: 3, ROUND_ENDED: 3, MATCH_ENDED: 1, BOMB: 3 },
  skull: { BIDS_REVEALED: 2, TRICK_TAKEN: 4, ROUND_ENDED: 4, MATCH_ENDED: 1 },
  onecard: { RACE_OPENED: 2, RACE_RESOLVED: 3, CARDS_DRAWN_MANY: 3, PLAYER_ELIMINATED: 2, MATCH_ENDED: 1 },
  yacht: { DICE_ROLLED: 3, SCORED: 4, MATCH_ENDED: 1 },
  omok: { STONE_PLACED: 2, MATCH_ENDED: 1 },
  cloud: { TOLL_PAID: 4, LAND_BOUGHT: 2, TAKEN_OVER: 2, LETTER_DRAWN: 2, PLAYER_ELIMINATED: 1, ASSETS_LIQUIDATED: 1, FESTIVAL_HOSTED: 1, MATCH_ENDED: 1 },
  artillery: { UNITS_REVEALED: 1, SHOT_RESOLVED: 5, UNIT_ELIMINATED: 1, MATCH_ENDED: 1 },
  dambaduk: { STONE_MOVED: 3, SEAT_OUT: 1, MATCH_ENDED: 1 },
  starsquare: { MATCH_ENDED: 1 },
  wordtemp: { HINT_REVEALED: 4, MATCH_ENDED: 1 },
  yut: { YUT_THROWN: 3, YUT_NAK: 1, PIECE_MOVED: 2, CAPTURE: 4, CARD_USED: 3, MATCH_ENDED: 1 },
};

/** 페이지 안 계측 — 모든 기록의 시계는 performance.now() 하나. */
function probe() {
  const L = (window.__fxLog = { ev: [], cue: [], node: [], voice: [], anim: [], frame: [], long: [], marks: [], origin: performance.timeOrigin, kf: {} });
  const now = () => Math.round(performance.now() * 10) / 10;
  window.__fxCue = (name, d) => L.cue.push({ t: now(), name, ...d });
  // 소리 노드 — 실제 울리는 시각(예약분 포함)
  const wrapStart = (proto, kind) => {
    const start = proto.start;
    proto.start = function (when = 0, ...r) {
      const c = this.context;
      L.node.push({ t: now(), at: Math.round(now() + Math.max(0, when - c.currentTime) * 1000), kind, state: c.state });
      return start.call(this, when, ...r);
    };
  };
  if (window.OscillatorNode) wrapStart(OscillatorNode.prototype, 'osc');
  if (window.AudioBufferSourceNode) wrapStart(AudioBufferSourceNode.prototype, 'buf');
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    L.voice.push({ t: now(), src: (this.src || '').slice(-60) });
    return play.call(this);
  };
  if (window.speechSynthesis) {
    const speak = speechSynthesis.speak.bind(speechSynthesis);
    speechSynthesis.speak = (u) => { L.voice.push({ t: now(), say: u.text }); return speak(u); };
  }
  // STOMP 프레임(서버 → 화면)
  const WS = window.WebSocket;
  window.WebSocket = class extends WS {
    constructor(...a) {
      super(...a);
      this.addEventListener('message', (m) => {
        const raw = typeof m.data === 'string' ? m.data : '';
        let list = [raw];
        if (raw[0] === 'a') { try { list = JSON.parse(raw.slice(1)); } catch { return; } }
        for (const f of list) {
          if (!f.startsWith('MESSAGE')) continue;
          const i = f.indexOf('\n\n');
          try {
            const e = JSON.parse(f.slice(i + 2).replace(/\0$/, ''));
            if (!e.type) continue;
            const body = JSON.stringify(e.payload ?? {});
            const x = { t: now(), type: e.type, p: body.length < 900 ? e.payload : { cut: body.slice(0, 300), seat: e.payload?.seat } };
            L.ev.push(x);
            window.__fxEvent?.(x);
            if (e.type === 'MATCH_ENDED') watchEnd();
          } catch { /* 하트비트 등 */ }
        }
      });
    }
  };
  // 결과 카드가 언제 눈에 보이고(반 넘게 올라옴) 언제 멈췄나
  const watchEnd = () => {
    if (L.watching) return; L.watching = true; let prev = -1, still = 0, shown = false;
    const look = () => {
      const el = document.querySelector('.game-end');
      if (el) {
        const r = el.getBoundingClientRect(), c = getComputedStyle(el);
        const seen = c.visibility !== 'hidden' && Number(c.opacity) > 0.5 && r.top < innerHeight - Math.min(120, r.height / 2);
        if (seen && !shown) { shown = true; L.marks.push({ t: now(), m: 'endcard' }); }
        if (shown) { still = Math.abs(r.top - prev) < 0.5 ? still + 1 : 0; prev = r.top; if (still > 8) { L.marks.push({ t: now(), m: 'endcard-still' }); return; } }
      }
      requestAnimationFrame(look);
    };
    look();
  };
  // 연출 — 새 이름은 키프레임이 건드리는 속성도 한 번
  const seen = new Set();
  const note = (e, kind) => {
    const el = e.target;
    const name = e.animationName ?? e.propertyName;
    L.anim.push({ t: now(), k: kind, n: name, c: (el.className?.baseVal ?? el.className ?? '').toString().slice(0, 60) });
    if (kind === 'a' && !seen.has(name)) {
      seen.add(name);
      const a = el.getAnimations?.().find((x) => x.animationName === name);
      if (a?.effect) {
        const tm = a.effect.getComputedTiming();
        L.kf[name] = { props: [...new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k)))].filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)), dur: tm.duration, iter: String(tm.iterations), c: L.anim.at(-1).c };
      }
    }
  };
  addEventListener('animationstart', (e) => note(e, 'a'), true);
  addEventListener('transitionrun', (e) => { if (!/^(color|background-color|opacity|transform|border)/.test(e.propertyName) || e.elapsedTime) note(e, 't'); }, true);
  const wa = Element.prototype.animate;
  Element.prototype.animate = function (k, o) {
    const props = [...new Set((Array.isArray(k) ? k : [k]).flatMap((x) => Object.keys(x ?? {})))];
    L.anim.push({ t: now(), k: 'w', n: props.join('+'), d: typeof o === 'number' ? o : o?.duration, c: (this.className?.baseVal ?? this.className ?? '').toString().slice(0, 60) });
    return wa.call(this, k, o);
  };
  // 프레임
  let last = 0;
  const tick = (t) => {
    if (last) {
      const d = t - last;
      L.n = (L.n ?? 0) + 1;
      if (d > 25) L.frame.push({ t: Math.round(t), d: Math.round(d * 10) / 10 });
    }
    last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        L.long.push({ t: Math.round(e.startTime), d: Math.round(e.duration), style: Math.round(e.startTime + e.duration - (e.styleAndLayoutStart || e.startTime + e.duration)), s: [...(e.scripts ?? [])].sort((a, b) => b.duration - a.duration).slice(0, 2).map((s) => [Math.round(s.duration), s.invoker?.slice(0, 50), s.sourceFunctionName, Math.round(s.forcedStyleAndLayoutDuration)]) });
      }
    }).observe({ type: 'long-animation-frame', buffered: true });
  } catch { /* 옛 브라우저 */ }
}

/** 한 걸음 — 스토어를 읽어 둘 수 있으면 두고, 진짜로 눌러야 하는 것은 선택자로 돌려준다. */
function step({ game, seat, win, words }) {
  const S = window.__fxStores ?? {};
  const st = (n) => S[n]?.getState();
  const send = (a) => window.__fxSend?.(a);
  const mem = (window.__fxMem ??= {});
  // 사람처럼 — 그 차례를 본 지 THINK 뒤에 한 번, 답이 없으면 ms 뒤 다시. (0.7초보다 빨리 두면 서버의 봇 루프가 겹쳐 봇이 빨라진다)
  const THINK = 1000;
  const once = (key, ms = 1500, think = THINK) => { const n = performance.now(); if (mem.k !== key) { mem.k = key; mem.seen = n; mem.at = -1e9; } if (n - mem.seen < think || n - mem.at < ms) return false; mem.at = n; return true; };
  if (window.__fxLog.marks.some((m) => m.m === 'endcard')) return { end: true };
  const vis = (sel) => [...document.querySelectorAll(sel)].find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.disabled && e.getAttribute('aria-disabled') !== 'true'; });
  const tap = (e) => { if (!e) return false; e.click(); return true; };

  if (game === 'tichu') {
    const s = st('useTichuStore'); const t = s?.tableView; const h = s?.privateHand; if (!t || !h) return {};
    const me = h.seat;
    tap(vis('.pass-received-close'));
    const nk = (c) => (c.special ? { MAHJONG: 1, DOG: 0, PHOENIX: 14.5, DRAGON: 15 }[c.special] : c.rank);
    const hand = [...h.cards].sort((a, b) => nk(a) - nk(b));
    if (t.phase === 'DEALING') { if (!t.readySeats.includes(me) && once(`r${t.roundNumber}${t.dealingCardCount}`, 1200)) send({ '@action': 'READY' }); return {}; }
    if (t.phase === 'PASSING') {
      if (t.passingSubmittedSeats.includes(me) || hand.length < 14 || !once(`p${t.roundNumber}`, 3000)) return {};
      const low = hand.filter((c) => !c.special);
      send({ '@action': 'PASS_CARDS', toLeft: low[0], toPartner: low[2], toRight: low[1] }); return {};
    }
    const ask = vis('[role=dialog] button');
    if (t.currentTop?.cards?.some((c) => c.special === 'DRAGON') && ask) { const b = [...document.querySelectorAll('[role=dialog] button')].find((x) => /왼쪽|오른쪽|주기|넘/.test(x.textContent)); if (b && once('dragon')) tap(b); }
    if (t.phase !== 'PLAYING' || t.currentTurnSeat !== me) return {};
    if (hand.length === 14 && t.declarations?.[me] === 'NONE' && !mem.decl && mem.round !== t.roundNumber) { mem.round = t.roundNumber; send({ '@action': 'DECLARE_TICHU' }); return {}; }
    if (!once(`t${hand.length}${JSON.stringify(t.currentTop?.cards ?? 0)}${t.currentTopSeat}`, 2500)) return {};
    mem.try = mem.tk === hand.length + ':' + (t.currentTop?.rank ?? '-') + t.currentTopSeat ? (mem.try ?? 0) + 1 : 0; mem.tk = hand.length + ':' + (t.currentTop?.rank ?? '-') + t.currentTopSeat;
    const by = {}; for (const c of hand) if (!c.special) (by[c.rank] ??= []).push(c);
    const groups = Object.values(by).sort((a, b) => a[0].rank - b[0].rank);
    const top = t.currentTop; const play = (cards, extra = {}) => send({ '@action': 'PLAY_CARD', cards, ...extra });
    const wish = t.activeWishRank;
    if (!top || t.currentTopSeat === me && !top) {
      if (mem.try > 2) return play([hand[mem.try % hand.length]]);
      if (wish && by[wish]) return play([by[wish][0]]) || {};
      const mj = hand.find((c) => c.special === 'MAHJONG'); if (mj) return play([mj], { wishRank: 10 }) || {};
      const run = []; for (let r = 2; r <= 14; r++) { if (by[r]) run.push(by[r][0]); else { if (run.length >= 5) break; run.length = 0; } }
      if (run.length >= 5) return play([...run]) || {};
      const tr = groups.find((g) => g.length === 3), pr = groups.find((g) => g.length === 2);
      if (tr && pr) return play([...tr, ...pr]) || {}; if (tr) return play(tr) || {}; if (pr) return play(pr) || {};
      const dog = hand.find((c) => c.special === 'DOG'); if (dog) return play([dog]) || {};
      play([hand[0]]); return {};
    }
    const bomb = groups.find((g) => g.length === 4);
    if (mem.try === 0) {
      if (bomb && top.type !== 'BOMB' && top.type !== 'STRAIGHT_FLUSH_BOMB') { play(bomb); return {}; }
      if (wish && by[wish] && top.type === 'SINGLE' && wish > top.rank) { play([by[wish][0]]); return {}; }
      if (t.currentTopSeat % 2 !== me % 2) {
        if (top.type === 'SINGLE') { const c = hand.find((x) => nk(x) > (top.rank ?? 0) && x.special !== 'DOG' && x.special !== 'MAHJONG'); if (c) { play([c]); return {}; } }
        const n = { PAIR: 2, TRIPLE: 3 }[top.type]; if (n) { const g = groups.find((x) => x.length >= n && x[0].rank > top.rank); if (g) { play(g.slice(0, n)); return {}; } }
      }
    }
    send({ '@action': 'PASS_TRICK' }); return {};
  }
  if (game === 'skull') {
    const s = st('useSkullKingStore'); if (!s || s.mySeat < 0) return {};
    if (s.phase === 'BIDDING') { const mine = s.seats.find((x) => x.seat === s.mySeat); if (!mine?.hasBid && s.myBid === null && s.hand.length === s.handSize && once('b' + s.roundNumber, 2500)) { const strong = s.hand.filter((c) => c.special ? c.special !== 'ESCAPE' : c.suit === 'BLACK' ? c.rank > 7 : c.rank > 12).length; send({ '@action': 'PLACE_BID', bid: Math.min(strong, s.handSize) }); } return {}; }
    if (s.phase !== 'PLAYING' || s.currentTurnSeat !== s.mySeat || !s.hand.length) return {};
    if (!once(`c${s.roundNumber}-${s.hand.length}-${s.trick.length}`, 1200)) return {};
    mem.i = mem.ck === s.roundNumber + ':' + s.hand.length ? mem.i + 1 : 0; mem.ck = s.roundNumber + ':' + s.hand.length;
    const mine = s.seats.find((x) => x.seat === s.mySeat); const need = (mine?.bid ?? 0) > (mine?.tricksWon ?? 0);
    const lead = s.trick.find((x) => x.card.suit)?.card.suit; const pow = (c) => (c.special ? { SKULL_KING: 40, PIRATE: 35, TIGRESS: 33, MERMAID: 30, ESCAPE: -1 }[c.special] : (c.suit === 'BLACK' ? 15 : 0) + c.rank);
    const legal = s.hand.filter((c) => c.special || !lead || c.suit === lead || !s.hand.some((x) => x.suit === lead)).sort((a, b) => need ? pow(b) - pow(a) : pow(a) - pow(b));
    const c = legal[mem.i % legal.length]; send({ '@action': 'PLAY_CARD', card: c, ...(c.special === 'TIGRESS' ? { declaredAs: need ? 'PIRATE' : 'ESCAPE' } : {}) }); return {};
  }
  if (game === 'onecard') {
    const s = st('useOneCardStore'); if (!s || s.mySeat < 0 || s.result) return {};
    if (s.race) { if (!s.press && (mem.race !== s.race.raceId)) { mem.race = s.race.raceId; if (Math.random() < 0.8) tap(document.querySelector('.oc-race-btn')); } return {}; }
    if (s.turnSeat !== s.mySeat || !once('o' + s.turnEpoch, 2500)) return {};
    const strength = (c) => (c.joker === 'COLOR' ? 4 : c.joker === 'BLACK' ? 3 : c.rank === 1 ? 2 : c.rank === 2 ? 1 : 0);
    const top = s.topCard, base = s.declaredSuit ?? top?.suit;
    const ok = s.hand.filter((c) => s.attackStack > 0 ? strength(c) > 0 && strength(c) >= strength(top) && (c.joker || c.rank === top.rank || c.suit === base) : c.joker || top?.joker || c.suit === base || c.rank === top?.rank);
    const c = ok.sort((a, b) => strength(b) - strength(a))[0];
    if (!c) send({ '@action': 'DRAW' }); else send({ '@action': 'PLAY_CARD', card: c, ...(c.rank === 7 && !c.joker ? { declaredSuit: s.hand.find((x) => x !== c && x.suit)?.suit ?? 'HEART' } : {}) });
    return {};
  }
  if (game === 'yacht') {
    const s = st('useYachtStore'); if (!s || s.turnSeat !== s.ownSeat || s.result) return {};
    if (s.rollInFlight) return {};
    if (s.rolls > 0 && s.lastRollSeen !== s.rollNonce && mem.rn !== s.rollNonce) { mem.rn = s.rollNonce; mem.rt = performance.now(); }
    if (s.rolls > 0 && performance.now() - mem.rt < 1300) return {};
    if (s.rolls === 0) return once('y0' + s.round, 2500) ? { click: '.yt-roll-main', hold: s.round % 3 === 0 ? 900 : 0 } : {};
    const cand = Object.entries(s.candidates).sort((a, b) => b[1] - a[1]);
    const count = {}; (s.dice ?? []).forEach((d) => (count[d] = (count[d] ?? 0) + 1));
    if (s.rolls < 3 && (cand[0]?.[1] ?? 0) < 25) {
      const best = Object.entries(count).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
      const dice = [...document.querySelectorAll('.yt-dice .yt-die')];
      const want = (s.dice ?? []).findIndex((d, i) => String(d) === best && !s.held[i]);
      if (want >= 0 && dice[want] && once(`h${s.rollNonce}${want}`, 1500, 150)) { tap(dice[want]); return {}; }
      if (want < 0) return once('yr' + s.rollNonce, 2500, 400) ? { click: '.yt-roll-main' } : {};
      return {};
    }
    const btn = [...document.querySelectorAll('.yt-pick')].sort((a, b) => Number(b.textContent) - Number(a.textContent))[0];
    if (btn && once('s' + s.round, 2500, 300)) tap(btn);
    return {};
  }
  if (game === 'omok') {
    const s = st('useOmokStore'); if (!s || s.turnSeat !== seat || s.result || s.pending) return {};
    if (!once('m' + s.moves.length, 2500)) return {};
    const N = 19, g = new Map(); s.moves.forEach((m, i) => g.set(m.x + ',' + m.y, i % 2)); const my = s.moves.length % 2;
    const bad = new Set(s.forbidden.map((f) => f.x + ',' + f.y));
    const line = (x, y, c) => { let best = 0; for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) { let n = 1, open = 0; for (const d of [1, -1]) { let k = 1; while (g.get(x + dx * d * k + ',' + (y + dy * d * k)) === c) { n++; k++; } const ex = x + dx * d * k, ey = y + dy * d * k; if (ex >= 0 && ey >= 0 && ex < N && ey < N && !g.has(ex + ',' + ey)) open++; } best += n >= 5 ? 1e6 : n === 4 ? (open === 2 ? 5e4 : open ? 5e3 : 0) : n === 3 ? (open === 2 ? 4e3 : open ? 300 : 0) : n === 2 ? (open === 2 ? 200 : 20) : open; } return best; };
    let best = null, bs = -1;
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) { const k = x + ',' + y; if (g.has(k) || bad.has(k)) continue; let v = win ? line(x, y, my) * 1.1 + line(x, y, 1 - my) - (Math.abs(x - 9) + Math.abs(y - 9)) * 0.1 : Math.random() + (y === 0 || x === 0 ? 1 : 0); if (v > bs) { bs = v; best = { x, y }; } }
    const slam = s.moves.length % 6 === 4; s.markPending(best, slam); send({ '@action': 'PLACE_STONE', ...best, ...(slam ? { slam: true } : {}) }); return {};
  }
  if (game === 'cloud') {
    const s = st('useCloudRouteStore'); if (!s || s.turnSeat !== seat || !s.pending || s.result) return {};
    const b = [...document.querySelectorAll('.cr-btn')].filter((e) => !e.disabled && e.getBoundingClientRect().width > 0); if (!b.length) return {};
    const main = b.find((e) => e.classList.contains('cr-btn-main')) ?? b[0];
    if (once(`${s.turnEpoch}${s.pending.kind}`, 2500, 1300)) tap(main); return {};
  }
  if (game === 'artillery') {
    const s = st('useArtilleryStore'); if (!s) return {};
    if (s.phase === 'PICKING') { if (!s.myPick) { const b = document.querySelector('.ar-pick-card'); if (once('pick')) tap(b); } return {}; }
    if (s.replay?.report?.seat === seat && mem.rep !== s.replay.report) { mem.rep = s.replay.report; const sh = mem.rep.stages[0]?.shots.at(-1); if (sh && mem.shot) { const err = (sh.impactX - mem.shot.tx) * mem.shot.dir; mem.pow = Math.max(15, Math.min(100, mem.shot.power - Math.max(-14, Math.min(14, err / 7)))); } }
    if (s.phase !== 'AIMING' || s.turnSeat !== seat || s.result || s.replay && !document.querySelector('.ar-fire:not(:disabled)')) return {};
    if (!once('f' + s.turnNo, 6000)) return {};
    const me = s.units.find((u) => u.seat === seat), foe = s.units.filter((u) => u.alive && u.seat !== seat).sort((a, b) => Math.abs(a.x - me.x) - Math.abs(b.x - me.x))[0]; if (!foe) return {};
    const dir = Math.sign(foe.x - me.x) || 1; const power = Math.round(mem.pow ?? Math.min(90, 25 + Math.sqrt(Math.abs(foe.x - me.x)) * 2.4));
    mem.shot = { tx: foe.x, dir, power }; send({ '@action': 'FIRE', moveDx: 0, angle: dir > 0 ? 50 : 130, power, shell: me.pumpkins > 0 && s.turnNo > 4 ? 'PUMPKIN' : 'PEA' }); s.setPending?.(true); return {};
  }
  if (game === 'dambaduk') {
    const t = document.querySelector('.db-status')?.textContent ?? ''; if (!t.startsWith('내 차례')) return {};
    if (!once('d' + t + document.querySelectorAll('.db-cell-on').length, 1500)) return {};
    if (t.includes('놓을 빈 칸')) { const on = [...document.querySelectorAll('.db-cell.db-cell-on')]; const c = on[Math.floor(on.length / 2)]; tap(c); setTimeout(() => tap(c), 120); return {}; }
    return { seq: ['.db-cell-on[aria-label*="옮길 수 있음"]', '.db-cell-on[aria-label*="갈 수 있는 칸"]', '.db-wall-pad button:not([disabled])'] };
  }
  if (game === 'starsquare') {
    const cells = [...document.querySelectorAll('[role=grid][aria-label="내 판"] [role=gridcell][data-cell]')]; if (!cells.length) return {};
    const lab = cells.map((e) => e.getAttribute('aria-label') ?? ''); const val = lab.map((l) => Number(/열 (\d+)/.exec(l)?.[1] ?? 0)); const n = Math.sqrt(val.length), nn = n * n, M = n * (nn + 1) / 2;
    const cl = val.map((v, i) => (lab[i].includes('(단서)') ? v : 0)); const key = cl.join();
    if (mem.key !== key) { const ls = []; for (let i = 0; i < n; i++) { ls.push([...Array(n)].map((_, j) => i * n + j)); ls.push([...Array(n)].map((_, j) => j * n + i)); } ls.push([...Array(n)].map((_, j) => j * n + j)); ls.push([...Array(n)].map((_, j) => j * n + n - 1 - j)); const g = [...cl], used = new Set(g.filter(Boolean)); const ok = () => ls.every((l) => { const v = l.map((c) => g[c]), s = v.reduce((a, b) => a + b, 0); return v.includes(0) ? s < M : s === M; }); const go = (i) => { if (i === nn) return true; if (g[i]) return go(i + 1); for (let v = 1; v <= nn; v++) { if (used.has(v)) continue; g[i] = v; used.add(v); if (ok() && go(i + 1)) return true; used.delete(v); g[i] = 0; } return false; }; mem.ans = go(0) ? g : null; mem.key = key; }
    if (!mem.ans || !cl.some(Boolean)) return {}; const i = val.findIndex((v, k) => v !== mem.ans[k]); if (i < 0 || !once('q' + key + i, 700, 250)) return {};
    tap(cells[i]); const v = mem.ans[i]; setTimeout(() => tap([...document.querySelectorAll('.sq-table button')].find((b) => new RegExp(`^${v}( |$)`).test(b.getAttribute('aria-label') ?? b.textContent.trim()))), 150); return {};
  }
  if (game === 'wordtemp') {
    const ph = document.querySelector('.wt-table')?.getAttribute('data-phase'); mem.used ??= {};
    if (ph === 'WORD_SELECT') { if (!document.querySelector('.wt-cand-picked') && once('w', 1500)) tap(vis('.wt-cand')); return {}; }
    if (ph === 'HINT') { const ans = document.querySelector('.wt-answer-word')?.textContent.trim(); const inp = document.querySelector('input[aria-label="힌트 낱말"], .wt-table input'); if (!ans || !inp || inp.disabled) return {}; const floor = Number(/(\d+)/.exec(document.querySelector('.wt-round-now .wt-round-floor')?.textContent ?? '')?.[1] ?? 60); return { hint: { ans, floor } }; }
    if (ph === 'GUESS') { const b = [...document.querySelectorAll('.wt-table button')].find((x) => x.textContent.trim() === '패스' && !x.disabled); if (b && once('g' + document.querySelectorAll('.wt-hint').length, 3000, 2000)) tap(b); return {}; }
    return {};
  }
  if (game === 'yut') {
    const d = document.querySelector('[role=dialog]'); const lab = d?.getAttribute('aria-label') ?? '';
    if (d && once('yd' + lab, 1200)) { if (/시작 카드/.test(lab)) return { click: '[role=dialog] .ym-card' }; if (/복 칸/.test(lab)) return { click: '[role=dialog] .ym-card' }; if (/오곡밥/.test(lab)) return { click: '[role=dialog] .ym-choice' }; }
    if (d) return {};
    const t = document.querySelector('.ym-status')?.textContent ?? '';
    if (t.startsWith('갈 곳')) { if (once('yg' + t, 1500, 400)) return { click: '.ym-mark' }; return {}; }
    if (t.startsWith('옮길 말')) { if (!once('yp' + t, 1500, 700)) return {}; if (vis('.ym-stack-pickable')) return { click: '.ym-stack-pickable' }; return { text: '새 말 내기' }; }
    const s = st('useYutMadangStore'); mem.cards ??= 0;
    const use = vis('.ym-hand .ym-card-usable'); if (use && mem.cards < 6 && mem.ct !== t + (s?.turn?.no ?? 0)) { mem.ct = t + (s?.turn?.no ?? 0); mem.cards++; return { yutCard: true }; }
    if (vis('.ym-throw-main') && once('yt' + (s?.turn?.no ?? 0) + (s?.turn?.throwsLeft ?? 0) + (s?.fxSeq ?? 0), 2500, 900)) return { click: '.ym-throw-main', hold: (mem.th = (mem.th ?? 0) + 1) % 3 === 0 ? 700 : 0 };
    return {};
  }
  return {};
}

const SETTLE = { tichu: 350, skull: 350, onecard: 300, yacht: 300, omok: 400, cloud: 350, artillery: 400, dambaduk: 350, starsquare: 300, wordtemp: 400, yut: 250 };

function loadWords() {
  const m = new Map();
  for (const line of gunzipSync(readFileSync(fileURLToPath(new URL('../../server/src/main/resources/wordtemp/table-v2.tsv.gz', import.meta.url)))).toString().split('\n')) {
    if (!line || line[0] === '#') continue;
    const [a, p] = line.split('\t');
    m.set(a, p.split(',').map((x) => { const i = x.lastIndexOf(':'); return [x.slice(0, i), Number(x.slice(i + 1))]; }).sort((x, y) => x[1] - y[1]));
  }
  return m;
}

async function run(browser, name) {
  const G = GAMES[name];
  const dir = `${OUT}/${name}-${TAG}`;
  mkdirSync(`${dir}/frames`, { recursive: true });
  const phone = VIEW === 'phone';
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 860 }, deviceScaleFactor: phone && MODE === 'perf' ? 3 : 1, isMobile: phone, hasTouch: phone, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror ' + e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text().slice(0, 200)));
  page.on('response', (r) => r.status() >= 400 && errs.push(`${r.status()} ${new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/, ':id')}`));
  page.on('dialog', (d) => void d.accept().catch(() => {}));
  const counts = {}; const windows = []; const ring = []; let ended = null; let lastEv = Date.now();
  await page.exposeFunction('__fxEvent', (x) => {
    lastEv = Date.now();
    let k = x.type; const p = x.p ?? {};
    if (k === 'PLAYED' && /BOMB/.test(p.hand?.type ?? '')) k = 'BOMB';
    if (k === 'CARDS_DRAWN' && (p.count ?? 1) > 1) k = 'CARDS_DRAWN_MANY';
    if (k === 'PIECE_MOVED' && /"captured":\[\[/.test(p.cut ?? JSON.stringify(p))) k = 'CAPTURE';
    if (k === 'MATCH_ENDED') ended = Date.now();
    counts[k] = (counts[k] ?? 0) + 1;
    if (MODE === 'shots' && counts[k] <= (SHOTS[name][k] ?? 0)) windows.push({ k: `${k}${counts[k]}`, at: Date.now(), until: Date.now() + (k === 'MATCH_ENDED' ? 8000 : 3800) });
  });
  await page.addInitScript(probe);
  let saved = 0;
  if (MODE === 'shots') {
    const cdp = await ctx.newCDPSession(page);
    cdp.on('Page.screencastFrame', (f) => {
      void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
      const t = Math.round((f.metadata.timestamp ?? Date.now() / 1000) * 1000);
      for (const w of windows) if (t <= w.until && t >= w.at - 100 && t - (w.last ?? 0) >= 90) { w.last = t; saved++; writeFileSync(`${dir}/frames/${w.k}+${String(Math.max(0, t - w.at)).padStart(5, '0')}.jpg`, Buffer.from(f.data, 'base64')); }
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 60, everyNthFrame: 2 });
  }
  const info = { game: name, tag: TAG, errs };
  try {
    await page.goto(`${BASE}/login`);
    await page.getByRole('button', { name: '게스트로 바로 체험하기' }).click();
    await page.waitForURL(/\/games$/);
    const auth = await page.evaluate(() => JSON.parse(localStorage.getItem('mirboard.auth')));
    const api = async (m, path, data) => { const r = await page.request.fetch(`${BASE}${path}`, { method: m, data, headers: { Authorization: `Bearer ${auth.token}` } }); if (!r.ok()) throw new Error(`${m} ${path} ${r.status()} ${await r.text()}`); return r.json().catch(() => null); };
    const room = await api('POST', '/api/rooms', { name: 'fx', gameType: G.type });
    await api('PUT', `/api/rooms/${room.roomId}/settings`, G.settings);
    await api('POST', `/api/rooms/${room.roomId}/bots?count=${G.bots}`);
    await page.goto(`${BASE}/rooms/${room.roomId}`);
    await page.getByRole('heading', { name: /^참가자/ }).waitFor();
    await page.getByRole('heading', { name: /^참가자/ }).click(); // 소리 잠금 풀기(사용자 동작)
    info.roomId = room.roomId;
    if (CPU > 1) { const c2 = await ctx.newCDPSession(page); await c2.send('Emulation.setCPUThrottlingRate', { rate: CPU }); }
    await page.getByRole('button', { name: /명으로 시작$/ }).click();
    await page.locator('.game-surface').waitFor({ timeout: 25000 });
    const after = await api('GET', `/api/rooms/${room.roomId}`);
    const seat = after.playerIds.indexOf(auth.user.userId);
    info.seat = seat;
    await page.evaluate(() => window.__fxLog.marks.push({ t: performance.now(), m: 'board' }));
    const words = name === 'wordtemp' ? loadWords() : null; const used = {};
    const T0 = Date.now(); let stuckShot = false; let first = true;
    while (Date.now() - T0 < MAX_MIN * 60_000) {
      if (first && Date.now() - T0 > 2500) { first = false; await page.screenshot({ path: `${dir}/board.jpg`, quality: 70, type: 'jpeg' }).catch(() => {}); }
      let r = {};
      try { r = (await page.evaluate(step, { game: name, seat, win: WIN })) ?? {}; } catch (e) { errs.push('step ' + String(e).slice(0, 200)); }
      if (r.end) break;
      // FX_INJECT — 봇 판에서 드문 순간을 화면에만 흘린다(서버 상태는 그대로). [{wait, type, payload}] JSON 파일, 판의 카드가 몇 번 나온 뒤 시작.
      if (INJECT && Object.values(counts).reduce((a, b) => a + b, 0) > 60) {
        for (const e of INJECT) {
          await page.waitForTimeout(e.wait ?? 3000);
          await page.evaluate((x) => { const l = window.__fxLog; l.marks.push({ t: performance.now(), m: 'inject ' + x.type }); const s = window.__fxSinks[Object.keys(window.__fxSinks).find((k) => k.toLowerCase().includes(x.sink))]; s.applyEvent({ eventId: 'inject' + Math.random(), seq: null, type: x.type, ts: Date.now(), payload: x.payload }); window.__fxEvent({ type: x.type, p: x.payload }); }, e);
        }
        await page.waitForTimeout(7500); break;
      }
      const q = { timeout: 1500 };
      try {
        if (r.click) { const l = page.locator(r.click).first(); if (r.hold) { const b = await l.boundingBox(); if (b) { await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(r.hold); await page.mouse.up(); } } else await l.click({ ...q, force: name === 'yut' }); }
        if (r.text) await page.getByRole('button', { name: new RegExp(r.text) }).first().click(q);
        if (r.seq) for (const sel of r.seq) { const l = page.locator(sel); const n = await l.count(); await l.nth(Math.floor(Math.random() * n)).click(q); }
        if (r.yutCard) { await page.locator('.ym-hand .ym-card-usable').first().click(q); const use = page.locator('.ym-card-sheet').getByRole('button', { name: '쓰기' }); if (await use.isEnabled(q).catch(() => false)) await use.click(q); else await page.locator('.ym-card-sheet').getByRole('button', { name: '닫기' }).click(q); await page.waitForTimeout(300); const tg = page.locator('.ym-mark, .ym-stack-pickable, .ym-target-seat'); if (await tg.count()) await tg.first().click(q); }
        if (r.hint) {
          const { ans, floor } = r.hint; const u = (used[ans] ??= new Set());
          const list = (words.get(ans) ?? []).filter(([w]) => !u.has(w) && !w.includes(ans) && !(w.length >= 2 && ans.includes(w)));
          const low = list.filter(([, t]) => t < floor), high = list.filter(([, t]) => t >= floor);
          const pick = u.size % 3 < 2 ? low.at(-1 - (u.size % 3) * 3) ?? high[0] : high[0] ?? low.at(-1);
          if (pick) { u.add(pick[0]); await page.getByRole('textbox', { name: '힌트 낱말' }).fill(pick[0], q); await page.keyboard.press('Enter'); await page.waitForTimeout(2200); }
          else await page.getByRole('button', { name: '그만 내기' }).click(q);
        }
      } catch { /* 누르는 사이 단계가 넘어갔다 */ }
      if (Date.now() - lastEv > 75_000 && !stuckShot) { stuckShot = true; errs.push(`75초 동안 이벤트 없음 @${Math.round((Date.now() - T0) / 1000)}s`); await page.screenshot({ path: `${dir}/STUCK.png` }); }
      await page.waitForTimeout(SETTLE[name]);
    }
    info.minutes = Math.round((Date.now() - T0) / 6000) / 10;
    info.finished = await page.evaluate(() => window.__fxLog.marks.some((m) => m.m === 'endcard')).catch(() => false);
    if (info.finished) {
      await page.waitForTimeout(Math.max(500, (ended ?? Date.now()) + 7000 - Date.now()));
      info.end = await page.evaluate(() => { const e = document.querySelector('.game-end'), r = e.getBoundingClientRect(), v = innerHeight; const b = document.querySelector('.game-surface')?.getBoundingClientRect(); return { title: e.querySelector('.game-end-title')?.textContent, reason: e.querySelector('.game-end-reason')?.textContent, buttons: [...e.querySelectorAll('button')].map((x) => { const q = x.getBoundingClientRect(); return [x.textContent || x.getAttribute('aria-label'), Math.round(q.width), Math.round(q.height), q.bottom <= v]; }), top: Math.round(r.top), h: Math.round(r.height), vh: v, boardH: Math.round(b?.height ?? 0), overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
      await page.screenshot({ path: `${dir}/end.jpg`, type: 'jpeg', quality: 75 });
      if (MODE === 'shots') { await page.getByRole('button', { name: '대기실로' }).click({ timeout: 3000 }).catch((e) => errs.push('대기실로 버튼 ' + String(e).slice(0, 80))); info.backToLobby = await page.getByRole('heading', { name: /^참가자/ }).waitFor({ timeout: 5000 }).then(() => true, () => false); }
    } else await page.screenshot({ path: `${dir}/unfinished.jpg`, type: 'jpeg', quality: 75 }).catch(() => {});
  } catch (e) { info.fail = String(e).slice(0, 400); await page.screenshot({ path: `${dir}/FAIL.png` }).catch(() => {}); }
  const log = await page.evaluate(() => window.__fxLog).catch(() => null);
  writeFileSync(`${dir}/log.json`, JSON.stringify({ info, counts, windows, log }));
  console.log(name, JSON.stringify({ ...info, frames: saved, counts }));
  await ctx.close();
}

const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
// 드문 순간 주입은 shots 모드에서만 쓴다.
const jobs = (process.argv[2] ?? Object.keys(GAMES).join(',')).split(',');
await Promise.all(Array.from({ length: PAR }, async () => { let j; while ((j = jobs.shift())) await run(browser, j); }));
await browser.close();
