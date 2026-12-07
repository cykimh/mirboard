import { playSfxFile } from './sfxFiles';
import { getAudioCtx, isSfxMuted, sfxOut } from './useSfx';

/**
 * D-267 — 게임판 일반 동작 효과음(게임 중립). 전부 Web Audio 합성이고 외부 파일이 없다 — D-372: 운영자가 그 소리 칸
 * (`soundSlots`)에 파일을 올렸으면 {@link playTableSfx} 가 합성 대신 그 파일을 울린다(`sfxFiles.playSfxFile`). 소리 성격은 D-271(밝고 통통 튀는 캐주얼 게임).
 *
 * <p>쓰는 법: 게임마다 순수 함수가 "공개 이벤트 + 적용 전후 상태 → {@link TableCueCall} 목록"을 정하고(`onecardSfx`·`omokSfx`),
 * 게임 sink 가 **실제 이벤트를 적용한 직후에만** {@link playCues} 를 부른다. resync 스냅샷·첫 렌더는 sink 의 다른 길이라 울리지 않는다.
 *
 * <p>재생 규칙은 여기 한 곳에 있다 — 음소거(`mirboard.sfxMuted`)를 따르고, 같은 소리는 {@link TABLE_SFX_MIN_GAP_MS} 안에 다시 울리지
 * 않으며, 동시에 {@link TABLE_SFX_MAX_VOICES} 개까지만 울린다(봇이 빠르게 둘 때 쌓이지 않게. 판 종료음과 `priority` 알림은 예외). 소리는 연출 끄기·
 * 동작 줄이기와 무관하다(D-207 과 같다).
 */
export type TableCue =
  // 카드
  | 'card.play'
  | 'card.draw'
  | 'card.attack'
  | 'card.suit'
  | 'card.reverse'
  | 'card.skip'
  | 'card.again'
  | 'deck.shuffle'
  // 경쟁 창(원카드!/잡기!) — 짧게만. 목소리는 따로 얹힌다(D-265).
  | 'race.open'
  | 'race.called'
  | 'race.caught'
  // 돌
  | 'stone.place'
  | 'move.rejected'
  // 담바둑(D-279) — 돌이 판 위를 미끄러지는 소리, 담 한 칸이 쌓이는 소리, 집이 새로 생기는(넓어지는) 소리.
  | 'stone.slide'
  | 'wall.build'
  | 'home.made'
  // 주사위·점수표·버튼(D-268 얏추) — 누른 사람 손끝의 짧은 "뽁".
  | 'die.hold'
  | 'die.release'
  | 'score.commit'
  // 상단 보너스 +35 가 처음 붙음(D-340 얏추) — 칸 적기 "딩-동"보다 한 뼘 큰 마림바 오름 + 반짝임.
  | 'score.bonus'
  | 'ui.tap'
  // 차례 마감 직전(D-293 얏추) — 3·2 는 짧은 "똑", 1 은 조금 높게.
  | 'clock.tick'
  | 'clock.last'
  // 좌석·판
  | 'seat.out'
  | 'match.win'
  | 'match.lose'
  | 'match.draw'
  | 'match.resign'
  // 별자리 수판(D-286) — 유리 실로폰 같은 맑은 "팅". 별 켜기·끄기·되돌리기, 별자리 선, 완성, 별똥별(누군가 완성), 새벽(마감), 밤하늘 열림.
  | 'star.place'
  | 'star.erase'
  | 'star.undo'
  | 'star.line'
  | 'star.complete'
  | 'star.solved'
  | 'star.closing'
  | 'star.open'
  // 별자리 시간 끝(D-339) — 마감·제한 시간이 다 된 순간의 "땡" 한 음.
  | 'star.timeup'
  // 낱말 온도(D-319) — 유리 온도계: 보내기 "뽁", 내 힌트 채점(온도만큼 높은 음), 공개(수은주가 차오르는 미끄럼 + 온도 음), 96 이상 보글보글,
  // 정답·오답, 차례 끝의 정답 공개.
  | 'temp.send'
  | 'temp.scored'
  | 'temp.reveal'
  | 'temp.boil'
  | 'temp.correct'
  | 'temp.wrong'
  | 'temp.answer'
  // 낱말 온도 연출(D-328) — 기준 통과의 절정, 추리 시작 알림, 출제자 득점, 새 라운드, 다음 차수·마지막 차수, 답이 뒤집히는 박자.
  | 'temp.pass'
  | 'temp.call'
  | 'temp.setter'
  | 'temp.round'
  | 'temp.attempt'
  | 'temp.final'
  | 'temp.flip'
  // 윷마당(D-350) — 나무 가락이 통통 부딪는 소리: 손안에서 흔들기, 멍석에 떨어짐(결과마다 다른 가락), 말 놓기·업기·잡기·잡힘·남, 카드 쓰기, 복 칸.
  | 'yut.shake'
  | 'yut.land'
  | 'piece.step'
  | 'piece.stack'
  | 'piece.capture'
  | 'piece.home'
  | 'piece.finish'
  | 'card.use'
  | 'bok.open'
  // 대기실(D-333) — 누가 들어왔다(톡 튀는 두 음), 카운트다운 끝 "시작!". 판 끝(D-331) — 계급 상승 팡파르.
  | 'lobby.join'
  | 'lobby.go'
  | 'tier.up';

export interface TableCueCall {
  cue: TableCue;
  /** 크기 배율(기본 1) — 남의 동작은 조금 작게. */
  gain?: number;
  /** `card.draw` — 먹은 장수(최대 {@link DRAW_REPEAT_MAX} 번 반복). `temp.flip` — 뒤집히는 답 수(최대 {@link FLIP_REPEAT_MAX}). */
  count?: number;
  /**
   * `card.attack` — 세기 1~3. `star.line` — 새로 이어진 줄 수 1~3. `temp.scored`·`temp.reveal`·`temp.pass` — 온도 0~100(높을수록 높은 음).
   * `temp.setter`·`temp.attempt` — 차수 1~5(높을수록 높은 음). `yut.land` — 윷 결과 0~5(빽도·도·개·걸·윷·모 — {@link YUT_LAND_LEVEL}).
   */
  level?: number;
  /** 이만큼 뒤에 울린다(초). */
  delaySec?: number;
  /**
   * 놓치면 안 되는 소리 — 동시 재생 상한에 걸려도 울린다(세기는 한다, 판 종료음과 같은 대우). 같은 소리의 최소 간격·음소거는
   * 그대로 따른다. 아껴 쓸 것 — 사람이 지금 무언가를 해야 한다는 알림(D-328 — 낱말 온도 "추리 시작")과, 방금 일어난 결과의
   * 주인공 소리(D-336 — 정답·득점·완성·집 생김)에만. 소리 표는 한 이벤트에 우선권 소리를 하나만 낸다(우선권끼리는 다투지 않는다).
   */
  priority?: boolean;
}

/** 같은 소리가 다시 울리기까지의 최소 간격. */
export const TABLE_SFX_MIN_GAP_MS = 80;
/** 동시에 울리는 소리 수의 상한(판 종료음 `match.*` 은 세지만 막지 않는다). */
export const TABLE_SFX_MAX_VOICES = 3;
/** 여러 장 먹기의 반복 상한. */
export const DRAW_REPEAT_MAX = 4;
/** 낱말 온도 — 답이 뒤집히는 "톡"의 반복 상한과 간격(초 — CSS `wt-flip-in` 의 줄 간격 90ms 와 같은 값, D-328). */
export const FLIP_REPEAT_MAX = 5;
export const FLIP_STEP_SEC = 0.09;
/** 전체 크기(D-271 — 0.8 에서 올렸다. 겹칠 때의 꼭대기는 `sfxOut` 의 압축기가 누른다). */
const MASTER = 1;

interface ToneSpec {
  f: number;
  /** 있으면 이 주파수로 미끄러진다. */
  to?: number;
  /** 미끄러지는 데 걸리는 시간(초). 없으면 음 길이 전체 — 짧게 주면 "뽁" 하고 튀는 소리가 된다. */
  glide?: number;
  at: number;
  dur: number;
  peak: number;
  type?: OscillatorType;
}

function tone(ctx: AudioContext, s: ToneSpec) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = s.type ?? 'sine';
  osc.frequency.setValueAtTime(s.f, s.at);
  if (s.to !== undefined) osc.frequency.exponentialRampToValueAtTime(s.to, s.at + (s.glide ?? s.dur));
  gain.gain.setValueAtTime(0.0001, s.at);
  gain.gain.linearRampToValueAtTime(s.peak, s.at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, s.at + s.dur);
  osc.connect(gain).connect(sfxOut(ctx));
  osc.start(s.at);
  osc.stop(s.at + s.dur + 0.02);
}

/** "뽁" — 아래에서 `f` 로 빠르게 튀어 오르는 둥근 사인 한 방울(캐주얼 게임의 기본 클릭). */
function pop(ctx: AudioContext, at: number, f: number, peak: number, dur = 0.07) {
  tone(ctx, { f: f * 0.62, to: f, glide: Math.min(0.035, dur * 0.5), at, dur, peak });
}

/** 마림바처럼 통통 튀는 한 음 — 바탕음 + 짧게 꺼지는 두 옥타브 위 배음. */
function pluck(ctx: AudioContext, at: number, f: number, peak: number, dur: number) {
  tone(ctx, { f, at, dur, peak });
  tone(ctx, { f: f * 4, at, dur: Math.max(0.03, dur * 0.3), peak: peak * 0.22 });
}

/** 나무 "톡" — 짧게 떨어지는 세모파 바탕 + 살짝 튀는 사인 한 방울(윷가락·나무 말). */
function woodTok(ctx: AudioContext, at: number, f: number, peak: number, dur = 0.06) {
  tone(ctx, { f: f * 1.5, to: f, glide: 0.02, at, dur, peak, type: 'triangle' });
  tone(ctx, { f: f * 2.76, at, dur: Math.max(0.025, dur * 0.4), peak: peak * 0.3 });
}

/** 소리 하나를 예약하고 길이(초)를 돌려준다. `g` 는 크기 배율, `t` 는 시작 시각. */
type Recipe = (ctx: AudioContext, t: number, g: number, call: TableCueCall) => number;

/** 통통 튀는 음 여럿을 `step` 간격으로. 마지막 음은 `lastDur` 만큼 길게. */
function plucks(ctx: AudioContext, t: number, freqs: number[], step: number, dur: number, peak: number, lastDur = dur): number {
  freqs.forEach((f, i) => pluck(ctx, t + i * step, f, peak, i === freqs.length - 1 ? lastDur : dur));
  return (freqs.length - 1) * step + lastDur;
}

/**
 * D-271 — 소리 성격은 밝고 통통 튀는 캐주얼 게임이다: 잡음(스침·딸깍) 대신 둥근 사인 "뽁"·마림바풍 "통"·미끄럼 휘파람을 쓴다.
 * 거친 파형(sawtooth·square)과 흰 잡음은 쓰지 않는다.
 */
const RECIPES: Record<TableCue, Recipe> = {
  // 카드 내기 — 둥근 "뽁" + 아주 작은 윗소리.
  'card.play': (ctx, t, g) => {
    pop(ctx, t, 660, 0.17 * g, 0.09);
    tone(ctx, { f: 1320, to: 990, at: t, dur: 0.03, peak: 0.045 * g, type: 'triangle' });
    return 0.09;
  },
  // 먹기 — 위로 미끄러지는 짧은 휘파람. 장수만큼 한 음씩 높여 반복(최대 4번).
  'card.draw': (ctx, t, g, call) => {
    const n = Math.max(1, Math.min(DRAW_REPEAT_MAX, Math.round(call.count ?? 1)));
    for (let i = 0; i < n; i++) {
      tone(ctx, { f: 520 + i * 70, to: 980 + i * 130, at: t + i * 0.08, dur: 0.1, peak: 0.13 * g });
    }
    return (n - 1) * 0.08 + 0.1;
  },
  // 공격 카드 — 통통한 "보잉". 누적이 클수록 낮은 음이 하나씩 더 붙는다.
  'card.attack': (ctx, t, g, call) => {
    const level = Math.max(1, Math.min(3, Math.round(call.level ?? 1)));
    pop(ctx, t, 520, 0.12 * g, 0.06);
    for (let i = 0; i < level; i++) {
      tone(ctx, { f: 330 - i * 45, to: 165 - i * 22, at: t + i * 0.07, dur: 0.18, peak: 0.21 * g, type: 'triangle' });
    }
    return (level - 1) * 0.07 + 0.18;
  },
  // 7 무늬 바꾸기 — 뽁 + 반짝이는 세 음.
  'card.suit': (ctx, t, g) => {
    pop(ctx, t, 587.33, 0.13 * g, 0.06);
    return 0.04 + plucks(ctx, t + 0.04, [783.99, 987.77, 1318.51], 0.06, 0.09, 0.12 * g, 0.18);
  },
  // 방향 바뀜 — 내려갔다 올라오는 미끄럼 휘파람.
  'card.reverse': (ctx, t, g) => {
    tone(ctx, { f: 920, to: 460, at: t, dur: 0.11, peak: 0.13 * g });
    tone(ctx, { f: 460, to: 980, at: t + 0.1, dur: 0.14, peak: 0.13 * g });
    return 0.24;
  },
  // 건너뛰기 — 폴짝 뛰는 두 방울.
  'card.skip': (ctx, t, g) => {
    pop(ctx, t, 587.33, 0.14 * g, 0.07);
    pop(ctx, t + 0.08, 880, 0.14 * g, 0.1);
    return 0.18;
  },
  // 한 번 더 — 같은 음 두 번 + 한 음 위.
  'card.again': (ctx, t, g) => plucks(ctx, t, [659.25, 659.25, 880], 0.07, 0.07, 0.13 * g, 0.14),
  // 더미 다시 섞기 — 보글보글 여섯 방울.
  'deck.shuffle': (ctx, t, g) => {
    for (let i = 0; i < 6; i++) pop(ctx, t + i * 0.045, 520 + ((i * 2) % 5) * 90, 0.1 * g, 0.045);
    return 0.27;
  },
  // 경쟁 창 열림 — 위로 튀는 "삐빅!".
  'race.open': (ctx, t, g) => {
    tone(ctx, { f: 740, to: 1480, at: t, dur: 0.08, peak: 0.16 * g, type: 'triangle' });
    tone(ctx, { f: 880, to: 1760, at: t + 0.09, dur: 0.09, peak: 0.16 * g, type: 'triangle' });
    return 0.18;
  },
  'race.called': (ctx, t, g) => plucks(ctx, t, [987.77, 1318.51, 1567.98], 0.06, 0.08, 0.14 * g, 0.18),
  // 잡힘 — "뿌우" 미끄러져 내려와 툭.
  'race.caught': (ctx, t, g) => {
    tone(ctx, { f: 700, to: 260, at: t, dur: 0.18, peak: 0.15 * g, type: 'triangle' });
    tone(ctx, { f: 196, to: 130, at: t + 0.15, dur: 0.1, peak: 0.16 * g });
    return 0.25;
  },
  // 돌 놓기 — 나무 실로폰을 치는 둥근 "똑"(빠르게 떨어지는 사인 + 짧은 윗소리).
  'stone.place': (ctx, t, g) => {
    tone(ctx, { f: 640, to: 400, at: t, dur: 0.08, peak: 0.27 * g });
    tone(ctx, { f: 1280, to: 960, at: t, dur: 0.03, peak: 0.08 * g, type: 'triangle' });
    return 0.08;
  },
  // 담바둑 돌 미끄러짐 — 나무판 위를 스치는 짧고 작은 미끄럼 휘파람(잡음 없이 "스윽", 끝에서 살짝 가라앉는다).
  'stone.slide': (ctx, t, g) => {
    tone(ctx, { f: 470, to: 300, at: t, dur: 0.12, peak: 0.075 * g });
    tone(ctx, { f: 940, to: 620, at: t, dur: 0.05, peak: 0.02 * g });
    return 0.12;
  },
  // 담바둑 담 세우기(D-307) — 담이 떨어져 닿는 "쿵—똑·또각": 낮게 내려앉는 둥근 몸통 + 더 낮은 밑소리 + 휴대폰 스피커에서도 들리는
  // 짧은 두드림, 뒤이어 튀는 박자(닿은 뒤 0.11초)에 맞춘 마림바 "똑"과 작은 돌 "또각". 음마다 꼭대기는 0.3 아래, 겹쳐서 키운다.
  'wall.build': (ctx, t, g) => {
    tone(ctx, { f: 220, to: 98, glide: 0.08, at: t, dur: 0.28, peak: 0.29 * g });
    tone(ctx, { f: 110, to: 62, glide: 0.1, at: t, dur: 0.22, peak: 0.2 * g });
    tone(ctx, { f: 440, to: 220, at: t, dur: 0.05, peak: 0.12 * g, type: 'triangle' });
    pluck(ctx, t + 0.11, 392, 0.2 * g, 0.12);
    pluck(ctx, t + 0.2, 587.33, 0.1 * g, 0.08);
    return 0.3;
  },
  // 담바둑 새 집 — 먹물 한 방울이 번지는 "퐁~"(아래에서 튀어 오른 방울 + 다섯 도 위로 길게 남는 마림바, D-307 — 낮은 받침음을 깔아 조금 크게).
  'home.made': (ctx, t, g) => {
    pop(ctx, t, 392, 0.18 * g, 0.1);
    tone(ctx, { f: 196, at: t, dur: 0.2, peak: 0.1 * g });
    pluck(ctx, t + 0.09, 587.33, 0.16 * g, 0.3);
    return 0.39;
  },
  // 둘 수 없는 자리 — 낮고 순한 "봉-봉"(두 번).
  'move.rejected': (ctx, t, g) => {
    tone(ctx, { f: 190, to: 135, at: t, dur: 0.09, peak: 0.22 * g, type: 'triangle' });
    tone(ctx, { f: 160, to: 105, at: t + 0.09, dur: 0.13, peak: 0.22 * g, type: 'triangle' });
    return 0.22;
  },
  // 주사위 고정 — 아래로 내려앉는 "뽀".
  'die.hold': (ctx, t, g) => {
    tone(ctx, { f: 760, to: 470, glide: 0.05, at: t, dur: 0.08, peak: 0.17 * g });
    return 0.08;
  },
  // 고정 풀기 — 같은 소리가 위로 튄다.
  'die.release': (ctx, t, g) => {
    tone(ctx, { f: 470, to: 790, glide: 0.05, at: t, dur: 0.07, peak: 0.15 * g });
    return 0.07;
  },
  // 점수 칸에 적기 — 맑게 통통 "딩-동!"(다섯 도 위로).
  'score.commit': (ctx, t, g) => plucks(ctx, t, [783.99, 1174.66], 0.07, 0.08, 0.15 * g, 0.18),
  // 상단 보너스 — 칸 적기 "딩-동"의 첫 음에서 통통 오르는 네 음(솔-시-레-솔) + 맨 위 반짝이는 두 방울. 판 끝 이김(`match.win`)보다 짧고 작다.
  'score.bonus': (ctx, t, g) => {
    const run = plucks(ctx, t, [783.99, 987.77, 1174.66, 1567.98], 0.065, 0.09, 0.16 * g, 0.32);
    [2349.32, 3135.96].forEach((f, i) => tone(ctx, { f, at: t + 0.22 + i * 0.07, dur: 0.18, peak: 0.045 * g }));
    return run;
  },
  // 그 밖의 버튼 — 작은 "뽁" 하나.
  'ui.tap': (ctx, t, g) => {
    pop(ctx, t, 780, 0.13 * g, 0.055);
    return 0.055;
  },
  // 마감 3·2초 전 — 둥근 "똑" 하나(버튼 소리보다 낮고 또렷하게).
  'clock.tick': (ctx, t, g) => {
    pop(ctx, t, 660, 0.2 * g, 0.09);
    return 0.09;
  },
  // 마감 1초 전 — 같은 "똑"이 다섯 도 위에서, 조금 길게.
  'clock.last': (ctx, t, g) => {
    pop(ctx, t, 990, 0.22 * g, 0.16);
    return 0.16;
  },
  // 탈락 — 축 처지는 미끄럼 휘파람 + 작은 툭.
  'seat.out': (ctx, t, g) => {
    tone(ctx, { f: 620, to: 230, at: t, dur: 0.3, peak: 0.14 * g });
    tone(ctx, { f: 175, to: 120, at: t + 0.28, dur: 0.1, peak: 0.14 * g });
    return 0.38;
  },
  // 대기실 입장(D-333) — 아래에서 톡 튀어 오르는 "뽁-뽁".
  'lobby.join': (ctx, t, g) => {
    pop(ctx, t, 520, 0.14 * g, 0.06);
    pop(ctx, t + 0.07, 780, 0.12 * g, 0.07);
    return 0.14;
  },
  // 카운트다운 끝 "시작!" — 위로 튀는 마림바 세 음.
  'lobby.go': (ctx, t, g) => plucks(ctx, t, [523.25, 783.99, 1046.5], 0.06, 0.1, 0.16 * g, 0.3),
  // 계급 상승(D-331) — 위로 달리는 아르페지오 + 길게 남는 화음.
  'tier.up': (ctx, t, g) => {
    const run = plucks(ctx, t, [587.33, 739.99, 880, 1174.66], 0.08, 0.12, 0.17 * g, 0.4);
    [1174.66, 1479.98, 1760].forEach((f) => tone(ctx, { f, at: t + 0.34, dur: 0.6, peak: 0.06 * g }));
    return Math.max(run, 0.94);
  },
  // 이김 — 위로 달리는 반짝 아르페지오 + 높은 반짝임 셋.
  'match.win': (ctx, t, g) => {
    const run = plucks(ctx, t, [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98], 0.075, 0.12, 0.17 * g, 0.45);
    [2093, 2637.02, 3135.96].forEach((f, i) => tone(ctx, { f, at: t + 0.42 + i * 0.07, dur: 0.3, peak: 0.05 * g }));
    return run;
  },
  // 짐 — 한 음씩 처지는 "와-와-와아"(둥글게, 길지 않게).
  'match.lose': (ctx, t, g) => {
    tone(ctx, { f: 392, to: 370, at: t, dur: 0.2, peak: 0.13 * g, type: 'triangle' });
    tone(ctx, { f: 329.63, to: 311, at: t + 0.17, dur: 0.2, peak: 0.13 * g, type: 'triangle' });
    tone(ctx, { f: 261.63, to: 208, at: t + 0.34, dur: 0.36, peak: 0.13 * g, type: 'triangle' });
    return 0.7;
  },
  'match.draw': (ctx, t, g) => plucks(ctx, t, [523.25, 523.25], 0.17, 0.16, 0.12 * g, 0.26),
  // 기권·시간패·나감 — 힘 빠지는 낮은 "뿌웁".
  'match.resign': (ctx, t, g) => {
    tone(ctx, { f: 400, to: 150, at: t, dur: 0.22, peak: 0.19 * g });
    return 0.22;
  },
  // ── 별자리 수판 ──
  // 별 켜기(숫자 넣기) — 맑은 "팅" 한 방울(높은 마림바 + 아주 작은 윗소리).
  'star.place': (ctx, t, g) => {
    pluck(ctx, t, 1174.66, 0.14 * g, 0.11);
    tone(ctx, { f: 2349.32, at: t + 0.012, dur: 0.07, peak: 0.035 * g });
    return 0.11;
  },
  // 별 끄기(지우기) — 아래로 스르륵 꺼지는 "뾰".
  'star.erase': (ctx, t, g) => {
    tone(ctx, { f: 880, to: 440, glide: 0.07, at: t, dur: 0.1, peak: 0.12 * g });
    return 0.1;
  },
  // 되돌리기 — 내려갔다 살짝 돌아오는 두 방울.
  'star.undo': (ctx, t, g) => {
    pop(ctx, t, 783.99, 0.11 * g, 0.06);
    pop(ctx, t + 0.065, 587.33, 0.11 * g, 0.08);
    return 0.145;
  },
  // 별자리 선이 이어짐 — 위로 반짝이는 두 음, 한꺼번에 여러 줄이면 한 음씩 더(최대 3줄).
  'star.line': (ctx, t, g, call) => {
    const level = Math.max(1, Math.min(3, Math.round(call.level ?? 1)));
    const notes = [987.77, 1318.51, 1567.98, 1975.53].slice(0, level + 1);
    return plucks(ctx, t, notes, 0.065, 0.1, 0.13 * g, 0.22);
  },
  // 내 판이 별자리가 됨 — 5음계로 올라가는 반짝임 + 높은 별빛 둘.
  'star.complete': (ctx, t, g) => {
    const run = plucks(ctx, t, [783.99, 987.77, 1174.66, 1567.98, 1975.53], 0.07, 0.12, 0.15 * g, 0.4);
    [2637.02, 3135.96].forEach((f, i) => tone(ctx, { f, at: t + 0.34 + i * 0.09, dur: 0.32, peak: 0.045 * g }));
    return Math.max(run, 0.75);
  },
  // 누군가 완성 — 별똥별: 높은 데서 미끄러져 내려와 "딩".
  'star.solved': (ctx, t, g) => {
    tone(ctx, { f: 2093, to: 880, glide: 0.16, at: t, dur: 0.18, peak: 0.1 * g });
    pluck(ctx, t + 0.16, 1318.51, 0.16 * g, 0.3);
    return 0.46;
  },
  // 마감 시작 — 재촉하되 놀라지 않게: 낮은 종 두 번(새벽 종).
  'star.closing': (ctx, t, g) => {
    pluck(ctx, t, 659.25, 0.15 * g, 0.26);
    pluck(ctx, t + 0.2, 493.88, 0.15 * g, 0.4);
    return 0.6;
  },
  // 퍼즐 열림 — 밤하늘이 켜지는 느린 세 음.
  'star.open': (ctx, t, g) => {
    tone(ctx, { f: 392, to: 523.25, at: t, dur: 0.22, peak: 0.07 * g });
    return 0.12 + plucks(ctx, t + 0.12, [783.99, 1174.66, 1567.98], 0.09, 0.14, 0.12 * g, 0.36);
  },
  // 시간 끝 — 둥근 종 "땡" 한 음(마림바풍 바탕음 + 다섯 도 위 여운, 길게 꺼진다).
  'star.timeup': (ctx, t, g) => {
    pluck(ctx, t, 587.33, 0.2 * g, 0.7);
    tone(ctx, { f: 880, at: t + 0.01, dur: 0.5, peak: 0.05 * g });
    return 0.7;
  },
  // ── 낱말 온도 ──
  // 낱말 보내기 — 종이쪽지를 내미는 작은 "뽁".
  'temp.send': (ctx, t, g) => {
    pop(ctx, t, 698.46, 0.12 * g, 0.06);
    return 0.06;
  },
  // 내 힌트 채점 — 유리관을 두드리는 한 음. 온도가 높을수록 높다(차가우면 낮고 둥글게, 뜨거우면 맑고 높게).
  'temp.scored': (ctx, t, g, call) => {
    pluck(ctx, t, tempPitch(call.level), 0.15 * g, 0.16);
    return 0.16;
  },
  // 공개 — 수은주가 그 온도까지 차오르는 미끄럼 휘파람, 닿는 곳에서 "딩".
  'temp.reveal': (ctx, t, g, call) => {
    const top = tempPitch(call.level);
    tone(ctx, { f: 261.63, to: top, at: t, dur: 0.34, peak: 0.1 * g });
    pluck(ctx, t + 0.32, top, 0.17 * g, 0.3);
    return 0.62;
  },
  // 96 이상 — 끓는다: 보글보글 올라가는 방울들 + 맑은 꼭대기 음.
  'temp.boil': (ctx, t, g) => {
    for (let i = 0; i < 7; i++) pop(ctx, t + i * 0.05, 660 + i * 110 + (i % 2) * 60, 0.11 * g, 0.05);
    pluck(ctx, t + 0.36, 1975.53, 0.15 * g, 0.34);
    return 0.7;
  },
  // 정답 — 따뜻하게 올라가는 네 음 + 높은 반짝임.
  'temp.correct': (ctx, t, g) => {
    const run = plucks(ctx, t, [659.25, 830.61, 987.77, 1318.51], 0.075, 0.12, 0.16 * g, 0.38);
    tone(ctx, { f: 2637.02, at: t + 0.3, dur: 0.3, peak: 0.045 * g });
    return run;
  },
  // 모두 오답 — 식어 가는 낮은 두 음(놀리지 않게 작고 둥글게).
  'temp.wrong': (ctx, t, g) => {
    tone(ctx, { f: 349.23, to: 311.13, at: t, dur: 0.14, peak: 0.12 * g, type: 'triangle' });
    tone(ctx, { f: 277.18, to: 233.08, at: t + 0.13, dur: 0.2, peak: 0.12 * g, type: 'triangle' });
    return 0.33;
  },
  // 차례 끝 — 정답 낱말이 드러나는 느린 세 음.
  'temp.answer': (ctx, t, g) => plucks(ctx, t, [523.25, 783.99, 1046.5], 0.11, 0.16, 0.13 * g, 0.4),
  // 기준 통과(D-328) — 수은주가 그 온도까지 "슈욱" 차오르고, 닿는 곳에서 "딩-딩!"(다섯 도 위) + 높은 반짝임. 온도 음계는 11계단이라
  // 이웃한 온도가 같은 음일 수 있다 — 통과는 음높이가 아니라 이 모양(미끄럼 + 두 음)으로 알아듣는다.
  'temp.pass': (ctx, t, g, call) => {
    const top = tempPitch(call.level);
    tone(ctx, { f: 392, to: top, glide: 0.18, at: t, dur: 0.2, peak: 0.1 * g });
    pluck(ctx, t + 0.18, top, 0.16 * g, 0.16);
    pluck(ctx, t + 0.27, top * 1.5, 0.16 * g, 0.14);
    tone(ctx, { f: 2637.02, at: t + 0.3, dur: 0.25, peak: 0.04 * g });
    return 0.55;
  },
  // 추리 시작 — "내 차례야" 하고 부르는 맑은 두 음(다섯 도 위로). 휴대폰은 진동이 없을 수 있어(iOS) 이 소리가 알림의 전부다.
  'temp.call': (ctx, t, g) => plucks(ctx, t, [783.99, 1174.66], 0.08, 0.1, 0.15 * g, 0.17),
  // 출제자 득점 — 아무도 못 맞혔다: 통통 올라가는 세 음(장3화음). 차수가 높을수록(점수가 클수록) 한 음씩 높다.
  'temp.setter': (ctx, t, g, call) => {
    const attempt = Math.max(1, Math.min(5, Math.round(call.level ?? 1)));
    const base = 523.25 * Math.pow(2, ((attempt - 1) * 2) / 12);
    return plucks(ctx, t, [base, base * 1.25, base * 1.5], 0.07, 0.1, 0.15 * g, 0.3);
  },
  // 새 라운드(점수 배수가 오른다) — 도·미·솔·높은 도.
  'temp.round': (ctx, t, g) => plucks(ctx, t, [523.25, 659.25, 783.99, 1046.5], 0.08, 0.1, 0.13 * g, 0.35),
  // 다음 차수 — 작은 "뽁" 하나. 차수가 오를수록 높다.
  'temp.attempt': (ctx, t, g, call) => {
    const attempt = Math.max(1, Math.min(5, Math.round(call.level ?? 2)));
    pop(ctx, t, 523.25 * Math.pow(2, (attempt * 2) / 12), 0.14 * g, 0.1);
    return 0.1;
  },
  // 마지막 차수 — 낮게 내려앉는 두 음(재촉하되 놀라지 않게).
  'temp.final': (ctx, t, g) => plucks(ctx, t, [659.25, 493.88], 0.2, 0.22, 0.14 * g, 0.4),
  // 동시 공개 — 답 줄이 하나씩 뒤집히는 작은 "톡"(줄 수만큼, 화면과 같은 간격). 결과음은 이 뒤에 온다.
  'temp.flip': (ctx, t, g, call) => {
    const n = Math.max(1, Math.min(FLIP_REPEAT_MAX, Math.round(call.count ?? 1)));
    for (let i = 0; i < n; i++) pop(ctx, t + i * FLIP_STEP_SEC, 660, 0.06 * g, 0.04);
    return (n - 1) * FLIP_STEP_SEC + 0.04;
  },
  // ── 윷마당(D-350) ──
  // 흔들기 — 손안에서 가락 넷이 달그락: 낮은 나무 "톡" 세 번(높이가 조금씩 다르다). 꾹 누르는 동안 내 화면에서만 되풀이된다.
  'yut.shake': (ctx, t, g) => {
    [349.23, 440, 392].forEach((f, i) => woodTok(ctx, t + i * 0.055, f, 0.09 * g));
    return 0.17;
  },
  // 떨어짐 — 가락 넷이 멍석에 "토도독"(CSS `ym-stick-drop` 의 가락 간격과 같은 박자), 이어서 결과 가락:
  // 빽도는 미끄러져 내려가는 휘파람, 도·개·걸은 한·두·세 음, 윷은 네 음 + 반짝, 모는 다섯 음 + 길게 울리는 꼭대기.
  'yut.land': (ctx, t, g, call) => {
    const level = Math.max(0, Math.min(5, Math.round(call.level ?? 1)));
    [466.16, 392, 523.25, 349.23].forEach((f, i) => woodTok(ctx, t + i * YUT_LAND_STEP_SEC, f, 0.13 * g));
    const at = t + YUT_LAND_RESULT_SEC;
    if (level === 0) {
      tone(ctx, { f: 587.33, to: 293.66, at, dur: 0.24, peak: 0.14 * g });
      pop(ctx, at + 0.22, 261.63, 0.12 * g, 0.1);
      return YUT_LAND_RESULT_SEC + 0.32;
    }
    const SCALE = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    const big = level >= 4;
    const len = plucks(ctx, at, SCALE.slice(0, level), 0.07, 0.1, (big ? 0.16 : 0.14) * g, big ? 0.34 : 0.16);
    if (big) tone(ctx, { f: level === 5 ? 2637.02 : 2093, at: at + (level - 1) * 0.07, dur: 0.3, peak: 0.045 * g });
    return YUT_LAND_RESULT_SEC + len;
  },
  // 말 놓기 — 나무 말이 판에 "톡".
  'piece.step': (ctx, t, g) => {
    woodTok(ctx, t, 329.63, 0.17 * g, 0.09);
    return 0.09;
  },
  // 업기 — 말 위에 말이 "톡톡"(두 번째가 조금 높다).
  'piece.stack': (ctx, t, g) => {
    woodTok(ctx, t, 329.63, 0.15 * g, 0.07);
    woodTok(ctx, t + 0.08, 493.88, 0.17 * g, 0.11);
    return 0.19;
  },
  // 잡기 — "톡" 치고, 맞은 말이 휘익 날아가고, 통통 두 음으로 맺는다(한 번 더!).
  'piece.capture': (ctx, t, g) => {
    woodTok(ctx, t, 392, 0.19 * g, 0.07);
    tone(ctx, { f: 520, to: 1560, at: t + 0.04, dur: 0.16, peak: 0.12 * g });
    return 0.2 + plucks(ctx, t + 0.2, [783.99, 1174.66], 0.07, 0.09, 0.16 * g, 0.2);
  },
  // 내 말이 잡힘 — 낮게 내려앉는 미끄럼 + 바닥의 "툭".
  'piece.home': (ctx, t, g) => {
    tone(ctx, { f: 392, to: 196, at: t, dur: 0.22, peak: 0.16 * g, type: 'triangle' });
    woodTok(ctx, t + 0.2, 164.81, 0.17 * g, 0.14);
    return 0.34;
  },
  // 말이 남 — 솔·시·레·높은 솔로 통통 올라가 맑게 맺는다.
  'piece.finish': (ctx, t, g) => {
    const len = plucks(ctx, t, [783.99, 987.77, 1174.66, 1567.98], 0.065, 0.09, 0.15 * g, 0.3);
    tone(ctx, { f: 3135.96, at: t + 0.2, dur: 0.22, peak: 0.035 * g });
    return len;
  },
  // 카드 쓰기 — 종이가 "삭" 넘어가는 짧은 미끄럼 + 두 음.
  'card.use': (ctx, t, g) => {
    tone(ctx, { f: 620, to: 1240, at: t, dur: 0.06, peak: 0.1 * g });
    return 0.05 + plucks(ctx, t + 0.05, [880, 1174.66], 0.06, 0.08, 0.14 * g, 0.16);
  },
  // 복 칸 — 복주머니가 열리며 반짝이는 5음계 세 음 + 높은 방울.
  'bok.open': (ctx, t, g) => {
    pop(ctx, t, 523.25, 0.12 * g, 0.06);
    const len = plucks(ctx, t + 0.05, [783.99, 1046.5, 1318.51], 0.07, 0.1, 0.14 * g, 0.26);
    tone(ctx, { f: 2093, at: t + 0.19, dur: 0.24, peak: 0.04 * g });
    return 0.05 + len;
  },
};

/** D-372 — 이 이름이 합성 큐인지(관리 화면의 기본 소리 미리 듣기). */
export function isTableCue(id: string): id is TableCue {
  return Object.prototype.hasOwnProperty.call(RECIPES, id);
}

/** 윷 결과 → `yut.land` 의 `level`. */
export const YUT_LAND_LEVEL = { BACK_DO: 0, DO: 1, GAE: 2, GEOL: 3, YUT: 4, MO: 5 } as const;
/** `yut.land` 박자(초) — 가락 사이 간격과, 결과 가락이 시작하는 때. CSS `ym-stick-drop` 의 지연·길이와 같은 값(31 의 윷가락 구역). */
export const YUT_LAND_STEP_SEC = 0.05;
export const YUT_LAND_RESULT_SEC = 0.3;

/** 온도 0~100 → 음 높이: 0° 는 낮은 미(329.63Hz), 100° 는 그 두 옥타브 위. 5음계 계단에 맞춰 어느 온도든 고운 음이 난다. */
export function tempPitch(level: number | undefined): number {
  const temp = Math.max(0, Math.min(100, Math.round(level ?? 50)));
  const SCALE = [0, 2, 4, 7, 9];
  const step = Math.round((temp / 100) * 10);
  const semis = Math.floor(step / 5) * 12 + SCALE[step % 5];
  return 329.63 * Math.pow(2, semis / 12);
}

// ── 재생 규칙 상태(모듈 전역 — 게임판은 한 번에 하나만 떠 있다) ──
const lastAt = new Map<TableCue, number>();
let voiceEnds: number[] = [];

/** 테스트용 — 간격·동시 재생 기록을 비운다. */
export function resetTableSfx() {
  lastAt.clear();
  voiceEnds = [];
}

/**
 * 소리 하나를 울린다. 울렸으면 true — 음소거·Web Audio 없음·간격 미달·동시 재생 상한이면 false(조용히).
 */
export function playTableSfx(cue: TableCue, opts: Omit<TableCueCall, 'cue'> = {}): boolean {
  if (isSfxMuted()) return false;
  const now = Date.now();
  const last = lastAt.get(cue);
  if (last !== undefined && now - last < TABLE_SFX_MIN_GAP_MS) return false;
  voiceEnds = voiceEnds.filter((end) => end > now);
  if (voiceEnds.length >= TABLE_SFX_MAX_VOICES && !cue.startsWith('match.') && !opts.priority) return false;
  // D-372 — 운영자가 이 소리 칸(지금 게임 → 공용)에 파일을 올렸으면 합성 대신 그것을. 간격·동시 재생 규칙은 같다.
  const fileDur = playSfxFile(cue, { gain: MASTER * (opts.gain ?? 1), delaySec: opts.delaySec });
  if (fileDur !== null) {
    lastAt.set(cue, now);
    voiceEnds.push(now + (Math.max(0, opts.delaySec ?? 0) + fileDur) * 1000);
    return true;
  }
  const ctx = getAudioCtx();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    // 사용자 동작 전(새 탭·새로고침 직후)이면 컨텍스트가 멈춰 있다 — 그대로 예약하면 시계가 멈춘 채 쌓였다가 첫 탭에 한꺼번에 터지고,
    // 관전자는 노드가 계속 쌓인다(리뷰 지적). 돌고 있을 때만 울린다.
    if (ctx.state !== 'running') return false;
    const delay = Math.max(0, opts.delaySec ?? 0);
    const call: TableCueCall = { cue, ...opts };
    const dur = RECIPES[cue](ctx, ctx.currentTime + delay, MASTER * (opts.gain ?? 1), call);
    lastAt.set(cue, now);
    voiceEnds.push(now + (delay + dur) * 1000);
    return true;
  } catch {
    // 합성 실패 — silent.
    return false;
  }
}

/** 이벤트 하나가 낸 소리들을 순서대로 울린다. */
export function playCues(cues: readonly TableCueCall[]) {
  for (const { cue, ...opts } of cues) playTableSfx(cue, opts);
}
