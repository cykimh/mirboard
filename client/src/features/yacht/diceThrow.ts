/**
 * D-380 — 가운데 판 굴림의 장면(패턴·주사위마다 궤적·회전·착지 순서)과 멈춘 주사위의 작은 기울기.
 *
 * 값은 전부 **결정적**이다 — 굴림을 가리키는 서버 값(눈·고정·굴림 수)으로 만든 시드에서 뽑으므로 같은 굴림은 누가 보든(내 차례·남의 차례·관전)
 * 다시 그리든 같은 장면이다(`Math.random` 금지). 박자는 여기서 정하지 않는다 — 바닥에 닿는 시각(키프레임 42·72·94%)·한 개 길이·엇갈림은
 * `DiceTray` 의 `ROLL_*` 상수와 CSS(`20-yacht-table.css` 의 `yt-salon-throw`)가 그대로 쥐고, 여기서는 그 틀 안의 위치·높이·회전만 고른다
 * (굴림 소리 `ROLL_SFX_*` 박자가 흔들리지 않게). 위치는 주사위 크기(`--yt-die-size`)·한 칸(`--yt-step`)의 배수, 각도는 deg.
 */

export type ThrowPattern = 'pour' | 'toss' | 'bank' | 'slide' | 'gather' | 'spin';

/**
 * 패턴 여섯 가지 — 컵에서 쏟기, 높이 던져 크게 튀기, 벽(판 가장자리)에 맞고 되돌아오기, 낮게 굴러 미끄러지기, 한데 모였다 흩어지기,
 * 팽이처럼 돌며 내려앉기. 각각 컵 쪽(왼쪽·오른쪽)이 갈린다.
 */
export const THROW_PATTERNS: readonly ThrowPattern[] = ['pour', 'toss', 'bank', 'slide', 'gather', 'spin'];

export type ThrowSide = 'left' | 'right';

/** 주사위 한 개의 궤적. 위치는 자기 칸 기준(+ 오른쪽·아래), 바닥에 닿는 시각은 패턴과 무관하게 같다. */
export interface DieThrow {
  /** 몇 번째로 떨어지나(0~4, 한 굴림 안에서 한 번씩). 엇갈림 `order × ROLL_STAGGER_MS`. */
  order: number;
  /** 출발점 x — 칸 수(`--yt-step` 배수) + 주사위 크기 배수. */
  fromSlots: number;
  fromX: number;
  /** 출발점 높이(주사위 크기 배수, 음수 = 위). */
  fromY: number;
  /** 출발 크기. */
  fromScale: number;
  /** 첫 착지(42%) x. */
  hit1X: number;
  /** 첫 튐 꼭대기(58%). */
  hop1X: number;
  hop1Y: number;
  /** 두 번째 착지(72%) x. */
  hit2X: number;
  /** 두 번째 튐 꼭대기(84%). */
  hop2X: number;
  hop2Y: number;
  /** 바닥에 닿을 때 눌리는 정도. */
  squash: number;
  /** 튀어 오를 때 크기(높이 던지면 조금 커 보인다). */
  hopScale: number;
  /** 튈 때 그림자 크기(높이 뜰수록 작다). */
  shadow1: number;
  shadow2: number;
  /** 출발 회전(deg) — 첫 착지까지 거의 다 풀린다. */
  rx: number;
  ry: number;
  rz: number;
  /** 도착 직전 흔들림(deg) — 58% 에서 이 값, 72% 반대로 절반, 84% 조금, 100% 0(앞면 = 서버 눈). */
  wx: number;
  wy: number;
  wz: number;
}

export interface ThrowPlan {
  seed: number;
  pattern: ThrowPattern;
  side: ThrowSide;
  dice: DieThrow[];
}

/** 문자열 → 32비트 해시(FNV-1a). */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 시드 → 0 이상 1 미만 수열(mulberry32). 같은 시드면 같은 수열. */
function sequence(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 굴림 하나를 가리키는 시드 — 굴린 뒤의 눈·고정·굴림 수(전부 서버가 모두에게 보내는 값). 클라마다 다른 값(굴림 신호 번호 등)은 섞지 않는다.
 */
export function throwSeed(dice: readonly number[], held: readonly boolean[], rolls: number): number {
  return hash(`${dice.join('')}|${held.map((h) => (h ? 1 : 0)).join('')}|${rolls}`);
}

const round = (n: number, digits: number) => {
  const k = 10 ** digits;
  const v = Math.round(n * k) / k;
  return v === 0 ? 0 : v; // -0 을 0 으로
};

/** 시드 하나로 장면 전체를 정한다. */
export function throwPlan(seed: number): ThrowPlan {
  const rnd = sequence(seed);
  const between = (a: number, b: number) => a + rnd() * (b - a);
  const spread = (a: number) => between(-a, a);
  const sign = () => (rnd() < 0.5 ? -1 : 1);

  const pattern = THROW_PATTERNS[Math.floor(rnd() * THROW_PATTERNS.length)];
  const side: ThrowSide = rnd() < 0.5 ? 'left' : 'right';
  // s — 컵 쪽(+1 오른쪽). 컵 주둥이는 맨 끝 칸 바깥쪽 위.
  const s = side === 'right' ? 1 : -1;
  const cupSlot = side === 'right' ? 4 : 0;

  const dice: DieThrow[] = Array.from({ length: 5 }, (_, i) => {
    const toCup = cupSlot - i;
    // 기본 — 컵에서 쏟아져 컵 쪽으로 조금 밀려 닿고 두 번 튄다(D-204 의 원래 장면).
    const t: DieThrow = {
      order: 0,
      fromSlots: toCup,
      fromX: s * 0.2 + spread(0.15),
      fromY: -between(0.85, 1.15),
      fromScale: 0.5,
      hit1X: s * between(0.1, 0.22),
      hop1X: s * between(0.02, 0.08),
      hop1Y: -between(0.26, 0.38),
      hit2X: -s * between(0.02, 0.06),
      hop2X: -s * 0.01,
      hop2Y: -between(0.07, 0.12),
      squash: between(0.09, 0.12),
      hopScale: 1,
      shadow1: 0,
      shadow2: 0,
      rx: sign() * between(430, 650),
      ry: sign() * between(400, 650),
      rz: spread(90),
      wx: sign() * between(12, 24),
      wy: sign() * between(12, 24),
      wz: spread(8),
    };
    switch (pattern) {
      case 'pour':
        break;
      case 'toss': {
        // 위에서 던져 크게 튀긴다 — 높이 떠 있을 때 커 보이고, 첫 튐이 높다.
        t.fromSlots = toCup * between(0.35, 0.6);
        t.fromX = spread(0.3);
        t.fromY = -between(1.9, 2.4);
        t.fromScale = between(1.15, 1.3);
        t.hit1X = spread(0.12);
        t.hop1X = spread(0.1);
        t.hop1Y = -between(0.55, 0.75);
        t.hit2X = spread(0.06);
        t.hop2X = spread(0.03);
        t.hop2Y = -between(0.18, 0.26);
        t.squash = between(0.13, 0.17);
        t.hopScale = between(1.06, 1.12);
        t.rx = sign() * between(620, 900);
        t.ry = sign() * between(520, 800);
        t.rz = spread(180);
        break;
      }
      case 'bank': {
        // 컵 반대쪽으로 지나쳐 가장자리에 맞고 되돌아온다.
        t.fromY = -between(0.7, 0.9);
        t.fromScale = 0.55;
        t.hit1X = -s * between(0.45, 0.65);
        t.hop1X = -s * between(0.15, 0.25);
        t.hop1Y = -between(0.22, 0.32);
        t.hit2X = s * between(0.06, 0.12);
        t.hop2X = s * between(0.02, 0.04);
        t.hop2Y = -between(0.06, 0.1);
        t.ry = -s * between(480, 700);
        t.rz = spread(60);
        break;
      }
      case 'slide': {
        // 낮게 던져 구르다 미끄러져 선다 — 튐이 작고 가로로 구른다(세로축 회전).
        t.fromX = s * between(0.5, 0.8);
        t.fromY = -between(0.3, 0.45);
        t.fromScale = 0.6;
        t.hit1X = s * between(0.4, 0.55);
        t.hop1X = s * between(0.25, 0.35);
        t.hop1Y = -between(0.06, 0.12);
        t.hit2X = s * between(0.1, 0.16);
        t.hop2X = s * between(0.03, 0.06);
        t.hop2Y = -between(0.02, 0.04);
        t.squash = between(0.04, 0.06);
        t.rx = spread(60);
        t.ry = -s * between(540, 760);
        t.rz = spread(40);
        t.wx = spread(6);
        t.wy = sign() * between(8, 14);
        break;
      }
      case 'gather': {
        // 판 가운데로 한데 쏟아졌다가 제 자리로 흩어진다(바깥으로 살짝 지나쳤다 돌아온다).
        const c = 2 - i;
        t.hit1X = c * between(0.5, 0.65) + spread(0.08);
        t.hop1X = -c * between(0.12, 0.2) + spread(0.04);
        t.hop1Y = -between(0.3, 0.42);
        t.hit2X = -c * between(0.04, 0.07);
        t.hop2X = -c * 0.015;
        t.hop2Y = -between(0.08, 0.12);
        break;
      }
      case 'spin': {
        // 낮게 떨어져 팽이처럼 돌며 내려앉는다(바닥과 평행한 회전이 크다).
        t.fromY = -between(0.8, 1.0);
        t.fromScale = 0.55;
        t.hit1X = s * between(0.05, 0.12);
        t.hop1X = s * 0.03;
        t.hop1Y = -between(0.14, 0.2);
        t.hit2X = spread(0.04);
        t.hop2X = 0;
        t.hop2Y = -between(0.04, 0.07);
        t.squash = between(0.07, 0.09);
        t.rx = spread(200);
        t.ry = spread(200);
        t.rz = sign() * between(560, 900);
        t.wx = spread(8);
        t.wy = spread(8);
        t.wz = sign() * between(14, 26);
        break;
      }
    }
    // 그림자 — 높이 뜰수록 작다(높이 0.32 → 0.6).
    t.shadow1 = Math.min(0.97, Math.max(0.3, 1 - Math.abs(t.hop1Y) * 1.25));
    t.shadow2 = Math.min(0.97, Math.max(0.3, 1 - Math.abs(t.hop2Y) * 1.25));
    return t;
  });

  // 착지 순서 — 컵에 가까운 주사위부터(던지기·모이기는 가운데부터), 이웃 둘을 한두 번 바꿔 줄지어 떨어지지 않게.
  const rank = Array.from({ length: 5 }, (_, i) => i).sort((a, b) => {
    const key = (i: number) => (pattern === 'toss' || pattern === 'gather' ? Math.abs(2 - i) : Math.abs(cupSlot - i));
    return key(a) - key(b) || a - b;
  });
  const swaps = 1 + Math.floor(rnd() * 2);
  for (let k = 0; k < swaps; k++) {
    const at = Math.floor(rnd() * 4);
    [rank[at], rank[at + 1]] = [rank[at + 1], rank[at]];
  }
  rank.forEach((die, order) => {
    dice[die].order = order;
  });

  return { seed, pattern, side, dice };
}

/** 주사위 버튼에 얹는 CSS 변수(굴러오는 주사위만). 이름은 `20-yacht-table.css` 의 `.yt-theme-salon .yt-die` 기본값과 같다. */
export function throwVars(t: DieThrow): Record<string, string | number> {
  const n = (v: number) => String(round(v, 3));
  const deg = (v: number) => `${round(v, 1)}deg`;
  return {
    '--yt-o': t.order,
    '--yt-fs': n(t.fromSlots),
    '--yt-fx': n(t.fromX),
    '--yt-fy': n(t.fromY),
    '--yt-fk': n(t.fromScale),
    '--yt-h1x': n(t.hit1X),
    '--yt-p1x': n(t.hop1X),
    '--yt-p1y': n(t.hop1Y),
    '--yt-h2x': n(t.hit2X),
    '--yt-p2x': n(t.hop2X),
    '--yt-p2y': n(t.hop2Y),
    '--yt-sq': n(t.squash),
    '--yt-hk': n(t.hopScale),
    '--yt-sh1': n(t.shadow1),
    '--yt-sh2': n(t.shadow2),
    '--yt-rx': deg(t.rx),
    '--yt-ry': deg(t.ry),
    '--yt-rz': deg(t.rz),
    '--yt-wx': deg(t.wx),
    '--yt-wy': deg(t.wy),
    '--yt-wz': deg(t.wz),
  };
}

/** 멈춘 주사위의 기울기 상한(deg)·어긋남 상한(px). */
export const REST_TILT_DEG = 3;
export const REST_SHIFT_PX = 2;

/**
 * 멈춘 주사위가 줄 맞춰 놓인 느낌을 덜어 주는 작은 기울기·어긋남. (자리, 눈)으로만 정한다 — 고정한 주사위는 눈이 그대로라 굴려도 자세가
 * 바뀌지 않고, 다시 그려도·남이 봐도 같다. 그림(`.yt-die-face`)의 `rotate`·`translate` 낱 속성으로만 쓰여 누름 영역(버튼)은 그대로다.
 */
export function restPose(index: number, face: number): { rotate: number; x: number; y: number } {
  const rnd = sequence(hash(`rest|${index}|${face}`));
  return {
    rotate: round((rnd() * 2 - 1) * REST_TILT_DEG, 2),
    x: round((rnd() * 2 - 1) * REST_SHIFT_PX, 2),
    y: round((rnd() * 2 - 1) * REST_SHIFT_PX * 0.75, 2),
  };
}

export function restVars(index: number, face: number): Record<string, string> {
  const p = restPose(index, face);
  return { '--yt-rest-r': `${p.rotate}deg`, '--yt-rest-x': `${p.x}px`, '--yt-rest-y': `${p.y}px` };
}
