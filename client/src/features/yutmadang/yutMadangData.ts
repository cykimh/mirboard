import type { YutCard, YutResult } from '@/types/yutmadang';

/**
 * 윷판 29칸의 그림 좌표(0~100 정사각, 룰 §1 그림) — 참먹이(0)는 오른쪽 아래, 바깥길은 위로 올라가 시계 반대 방향.
 * 화면 그림 전용이다 — 길·도착은 서버가 계산한다.
 */
export const NODE_XY: ReadonlyArray<readonly [number, number]> = (() => {
  const pts: Array<[number, number]> = [];
  const lo = 8;
  const hi = 92;
  const step = (hi - lo) / 5;
  // 0~4: 오른쪽 변 아래 → 위, 5 = 오른쪽 위
  for (let i = 0; i <= 5; i++) pts[i] = [hi, hi - step * i];
  // 6~10: 위 변 오른쪽 → 왼쪽, 10 = 왼쪽 위
  for (let i = 1; i <= 5; i++) pts[5 + i] = [hi - step * i, lo];
  // 11~15: 왼쪽 변 위 → 아래, 15 = 왼쪽 아래
  for (let i = 1; i <= 5; i++) pts[10 + i] = [lo, lo + step * i];
  // 16~19: 아래 변 왼쪽 → 오른쪽
  for (let i = 1; i <= 4; i++) pts[15 + i] = [lo + step * i, hi];
  const c = 50;
  const lerp = (a: readonly [number, number], b: readonly [number, number], t: number): [number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ];
  const center: [number, number] = [c, c];
  pts[20] = lerp(pts[5], center, 1 / 3);
  pts[21] = lerp(pts[5], center, 2 / 3);
  pts[22] = center;
  pts[23] = lerp(center, pts[15], 1 / 3);
  pts[24] = lerp(center, pts[15], 2 / 3);
  pts[25] = lerp(pts[10], center, 1 / 3);
  pts[26] = lerp(pts[10], center, 2 / 3);
  pts[27] = lerp(center, pts[0], 1 / 3);
  pts[28] = lerp(center, pts[0], 2 / 3);
  return pts;
})();

/** 판의 선 — 바깥 네모와 두 대각선. */
export const BOARD_LINES: ReadonlyArray<readonly [number, number]> = [
  [0, 5],
  [5, 10],
  [10, 15],
  [15, 0],
  [5, 15],
  [10, 0],
];

export const BOK_NODES: ReadonlySet<number> = new Set([5, 10, 15, 22]);
export const CORNER_NODES: ReadonlySet<number> = new Set([0, 5, 10, 15, 22]);

/** 칸 이름(화면 — 전통 이름을 쉽게). 번호는 프로토콜. */
export const NODE_NAME: readonly string[] = [
  '참먹이',
  '도',
  '개',
  '걸',
  '윷',
  '모',
  '뒷도',
  '뒷개',
  '뒷걸',
  '뒷윷',
  '뒷모',
  '찌도',
  '찌개',
  '찌걸',
  '찌윷',
  '찌모',
  '날도',
  '날개',
  '날걸',
  '날윷',
  '모도',
  '모개',
  '방',
  '속윷',
  '속모',
  '뒷모도',
  '뒷모개',
  '사려',
  '안찌',
];

export const RESULT_NAME: Record<YutResult, string> = {
  BACK_DO: '빽도',
  DO: '도',
  GAE: '개',
  GEOL: '걸',
  YUT: '윷',
  MO: '모',
};

export const RESULT_STEPS: Record<YutResult, number> = { BACK_DO: -1, DO: 1, GAE: 2, GEOL: 3, YUT: 4, MO: 5 };

export type CardTiming = 'PRE' | 'POST' | 'MOVE' | 'HELD';

export interface CardInfo {
  name: string;
  timing: CardTiming;
  group: '던지기' | '움직임' | '방해' | '지키기' | '역전';
  /** 카드에 적는 한 줄(룰 §9 를 짧게 — 우리 말로). */
  text: string;
}

export const TIMING_LABEL: Record<CardTiming, string> = {
  PRE: '던지기 전',
  POST: '던진 뒤',
  MOVE: '옮길 때',
  HELD: '지녀 두기',
};

export const CARD_INFO: Record<YutCard, CardInfo> = {
  OGOKBAP: { name: '오곡밥', timing: 'PRE', group: '던지기', text: '이번 차례 첫 던지기를 두 번 던지고 좋은 쪽을 골라요.' },
  JWIBULNORI: { name: '쥐불놀이', timing: 'PRE', group: '던지기', text: '이번 차례엔 걸이 나와도 한 번 더 던져요.' },
  DEOWIPALGI: {
    name: '더위팔기',
    timing: 'POST',
    group: '던지기',
    text: '마지막 결과를 다시 던져요. 버린 결과는 다음 사람의 첫 던지기가 돼요.',
  },
  YEONNALLIGI: {
    name: '연날리기',
    timing: 'MOVE',
    group: '움직임',
    text: '결과 하나 대신, 말을 앞쪽 가장 가까운 꺾이는 칸(모·뒷모·방)으로 날려요. 그 칸의 복 카드도 받아요.',
  },
  NEOLTTWIGI: { name: '널뛰기', timing: 'PRE', group: '움직임', text: '내 말뭉치 하나와 상대 말뭉치 하나의 자리를 바꿔요. 잡지는 않아요.' },
  GANGGANGSULLAE: {
    name: '강강술래',
    timing: 'PRE',
    group: '움직임',
    text: '판 위 내 말뭉치가 모두 한 칸씩 앞으로. 잡으면 한 번 더(1번).',
  },
  JIREUMGIL: {
    name: '지름길 열쇠',
    timing: 'MOVE',
    group: '움직임',
    text: '이번 이동은 꺾이는 칸을 지나가기만 해도 지름길로 꺾어요.',
  },
  JULDARIGI: { name: '줄다리기', timing: 'PRE', group: '방해', text: '상대 말뭉치 하나를 두 칸 뒤로 당겨요(도보다 뒤로는 안 가요).' },
  JANGSEUNG: {
    name: '장승',
    timing: 'PRE',
    group: '방해',
    text: '빈 칸에 장승을 세워요. 두 바퀴 동안 상대 말은 그 칸을 지나가지도 서지도 못하고 바로 앞에서 멈춰요.',
  },
  KKACHI: { name: '까치 소식', timing: 'PRE', group: '방해', text: '상대 한 사람의 카드 1장을 무작위로 버리게 해요.' },
  BUJEOK: { name: '부적', timing: 'PRE', group: '지키기', text: '내 말뭉치 하나가 내 다음 차례까지 잡히지 않아요.' },
  SUMBAKKOKJIL: {
    name: '숨바꼭질',
    timing: 'PRE',
    group: '지키기',
    text: '내 말뭉치 하나를 다음 차례까지 숨겨요. 그동안 못 움직이지만 잡히지도 않아요.',
  },
  AENGMAGI: {
    name: '액막이',
    timing: 'HELD',
    group: '지키기',
    text: '들고 있으면, 내 말이 잡혀도 대기 대신 도 칸으로 돌아가요. 한 번 막고 버려져요.',
  },
  BOKJUMEONI: { name: '복주머니', timing: 'PRE', group: '역전', text: '대기 말 하나를 모 칸에 놓고 한 번 더 던져요.' },
  CHAMMEOGI: {
    name: '참먹이',
    timing: 'MOVE',
    group: '역전',
    text: '이번 이동으로 나기까지 두 칸 이내로 모자라면 그대로 나요.',
  },
  GOSSAUM: {
    name: '고싸움',
    timing: 'PRE',
    group: '역전',
    text: '내 말뭉치 앞 가장 가까운 상대 말뭉치와 겨뤄요. 업힌 말이 적은 쪽이 대기로.',
  },
};

/** 카드 계급(D-373) — 봇 시뮬레이션(쓴 사람 승률 차이 + 시작 카드 실험, 룰 §17.1)으로 매긴 화면 표시. 서버에는 없다(나오는 비율 등급과 무관). */
export type CardTier = 'SS' | 'S' | 'A' | 'B' | 'C';

export const CARD_TIER: Record<YutCard, CardTier> = {
  CHAMMEOGI: 'SS',
  GOSSAUM: 'SS',
  JWIBULNORI: 'S',
  KKACHI: 'S',
  SUMBAKKOKJIL: 'S',
  BUJEOK: 'S',
  GANGGANGSULLAE: 'S',
  NEOLTTWIGI: 'S',
  OGOKBAP: 'A',
  DEOWIPALGI: 'A',
  JIREUMGIL: 'A',
  JULDARIGI: 'A',
  YEONNALLIGI: 'A',
  BOKJUMEONI: 'A',
  JANGSEUNG: 'A',
  AENGMAGI: 'B',
};

/** 편 색 이름(화면) — 색 + 모양으로 가른다(색약). */
export const SIDE_NAME = ['붉은 편', '푸른 편', '노란 편', '초록 편'] as const;
export const SIDE_KEY = ['red', 'blue', 'yellow', 'green'] as const;
