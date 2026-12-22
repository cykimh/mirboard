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
  // 낙(D-382) — 가락 하나가 멍석 밖으로 튕겨 나가 던지기가 사라짐.
  | 'yut.nak'
  | 'piece.step'
  | 'piece.stack'
  | 'piece.capture'
  | 'piece.home'
  | 'piece.finish'
  | 'card.use'
  | 'bok.open'
  // 티츄(D-394) — 폭탄 둘(이름은 운영자 소리 칸 `tichu.sfx.bomb`·`straight-flush` 와 같다)과 티츄·그랜드 티츄 선언 인장.
  | 'bomb'
  | 'straight-flush'
  | 'declare.stamp'
  // 대기실(D-333) — 누가 들어왔다(톡 튀는 두 음), 카운트다운 끝 "시작!". 판 끝(D-331) — 계급 상승 팡파르.
  | 'lobby.join'
  | 'lobby.go'
  | 'tier.up'
  // 동전(D-397 구름항로) — 돈이 나감(내려가는 짤랑)·들어옴(올라가는 짤랑).
  | 'coin.pay'
  | 'coin.gain'
  // 구름항로(D-397) — 주사위가 구르는 달그락, 열기구가 한 칸씩 통통, 구름길 비행.
  | 'cloud.dice'
  | 'cloud.hop'
  | 'cloud.fly'
  // 씨앗포(D-397) — 쏘는 "퐁", 땅에 떨어져 터지는 "퍼엉"(구멍 크기만큼), 새싹에 맞음.
  | 'seed.fire'
  | 'seed.boom'
  | 'seed.hit';

export interface TableCueCall {
  cue: TableCue;
  /** 크기 배율(기본 1) — 남의 동작은 조금 작게. */
  gain?: number;
  /** `card.draw` — 먹은 장수(최대 {@link DRAW_REPEAT_MAX} 번 반복). `temp.flip` — 뒤집히는 답 수(최대 {@link FLIP_REPEAT_MAX}). */
  count?: number;
  /**
   * `card.attack` — 세기 1~3. `star.line` — 새로 이어진 줄 수 1~3. `temp.scored`·`temp.reveal`·`temp.pass` — 온도 0~100(높을수록 높은 음).
   * `declare.stamp` — 티츄 1·그랜드 티츄 2. `temp.setter`·`temp.attempt` — 차수 1~5(높을수록 높은 음). `yut.land` — 윷 결과 0~5(빽도·도·개·걸·윷·모 — {@link YUT_LAND_LEVEL}).
   * `cloud.hop` — 몇 번째 칸인지 1~12(5음계로 한 음씩 오른다). `seed.boom` — 터진 크기 1~3.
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

/**
 * 나무 "딱" (D-371 — 윷가락·나무 말). 단단한 나무끼리 부딪는 소리를 잡음 없이: 살짝 떨어지며 시작하는 세모파 몸통 + 정수배가 아닌
 * 두 윗소리(2.71배·4.37배)가 몸통보다 먼저 꺼진다. 길이는 20~75ms — 길어지면 나무가 아니라 종소리가 된다.
 */
function woodClack(ctx: AudioContext, at: number, f: number, peak: number, dur = 0.045) {
  tone(ctx, { f: f * 1.35, to: f, glide: 0.012, at, dur, peak, type: 'triangle' });
  tone(ctx, { f: f * 2.71, at, dur: Math.max(0.02, dur * 0.55), peak: peak * 0.34 });
  tone(ctx, { f: f * 4.37, at, dur: 0.02, peak: peak * 0.14 });
}

/** 멍석·말판이 받는 낮은 "툭" — 나무 소리 밑에 깔린다. */
function matThud(ctx: AudioContext, at: number, peak: number) {
  tone(ctx, { f: 170, to: 95, glide: 0.04, at, dur: 0.07, peak });
}

/** 장구 북편 "쿵" — 낮게 내려앉는 사인 + 가죽이 튀는 짧은 윗소리. */
function drumKung(ctx: AudioContext, at: number, peak: number, dur = 0.26) {
  tone(ctx, { f: DRUM_KUNG_HZ, to: 82, glide: 0.08, at, dur, peak });
  tone(ctx, { f: 300, to: 170, glide: 0.03, at, dur: 0.07, peak: peak * 0.35 });
}

/** 장구 채편 "덕" — 높고 마른 한 방. */
function drumDeok(ctx: AudioContext, at: number, peak: number) {
  tone(ctx, { f: 720, to: 560, glide: 0.015, at, dur: 0.06, peak, type: 'triangle' });
  tone(ctx, { f: 1900, at, dur: 0.025, peak: peak * 0.3 });
}

/** 장구 "덩" — 양쪽을 같이. */
function drumDeong(ctx: AudioContext, at: number, peak: number, dur?: number) {
  drumKung(ctx, at, peak, dur);
  drumDeok(ctx, at, peak * 0.7);
}

/** 꽹과리풍 "깽" — 정수배가 아닌 사인 부분음 넷이 짧게 울린다(쇠 소리지만 잡음·거친 파형 없이). */
function gongKkwaeng(ctx: AudioContext, at: number, peak: number, dur: number) {
  [1, 1.48, 2.09, 2.83].forEach((r, i) =>
    tone(ctx, { f: 1150 * r * 1.03, to: 1150 * r, glide: 0.05, at, dur: dur * (1 - i * 0.15), peak: peak * (1 - i * 0.2) }),
  );
}

/** 티츄 폭탄의 "쿠웅!"(D-394) — 낮은 사인 두 겹 + 터지는 순간의 세모파. 잡음 없이 크기는 음마다 0.3 아래. */
function boom(ctx: AudioContext, at: number, g: number) {
  tone(ctx, { f: 190, to: 48, glide: 0.2, at, dur: 0.6, peak: 0.29 * g });
  tone(ctx, { f: 95, to: 40, glide: 0.25, at, dur: 0.5, peak: 0.22 * g });
  tone(ctx, { f: 520, to: 110, glide: 0.09, at, dur: 0.18, peak: 0.24 * g, type: 'triangle' });
}

/** 던질 때마다 가락 소리가 조금씩 다르게(±4%). */
function grain(): number {
  return 1 + (Math.random() - 0.5) * 0.08;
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
  // ── 윷마당(D-350, 소리는 D-371 — 실제 윷놀이처럼) ──
  // 흔들기 — 손안에서 가락 넷이 맞부딪는 달그락: 짧은 나무 "딱" 3~5개가 고르지 않은 간격·높이·세기로. 꾹 누르는 동안 내 화면에서만
  // 되풀이되고, 부를 때마다 다르게 난다.
  'yut.shake': (ctx, t, g) => {
    const n = 3 + Math.min(2, Math.floor(Math.random() * 3));
    let at = t;
    for (let i = 0; i < n; i++) {
      const f = YUT_STICK_HZ[Math.min(YUT_STICK_HZ.length - 1, Math.floor(Math.random() * YUT_STICK_HZ.length))] * grain();
      woodClack(ctx, at, f, (0.05 + Math.random() * 0.05) * g, 0.03 + Math.random() * 0.015);
      at += 0.025 + Math.random() * 0.04;
    }
    return at - t + 0.03;
  },
  // 떨어짐 — 가락 넷이 멍석에 시차를 두고 "탁·탁 타닥" 떨어져(가락마다 높이가 다르다) 한 번씩 작게 튀고, 하나는 한 번 더 구른다.
  // 박자는 CSS `ym-stick-drop` 의 닿는 때·다시 닿는 때 그대로. 이어서 결과 마무리: 빽도는 가락이 삐끗 구르다 미끄러지는 우스운
  // 소리, 도·개·걸은 담백한 나무 음 한·두·세 개, 윷은 장구 "덩 덕 쿵", 모는 "덩 덕 덕 덩" + 꽹과리 "깽".
  'yut.land': (ctx, t, g, call) => {
    const level = Math.max(0, Math.min(5, Math.round(call.level ?? 1)));
    YUT_STICK_HZ.forEach((f0, i) => {
      const f = f0 * grain();
      const lag = i * YUT_LAND_STEP_SEC + YUT_STICK_LAG_SEC[i];
      woodClack(ctx, t + YUT_LAND_HIT_SEC + lag, f, 0.15 * g, 0.05);
      matThud(ctx, t + YUT_LAND_HIT_SEC + lag, 0.07 * g);
      woodClack(ctx, t + YUT_LAND_BOUNCE_SEC + lag, f * 1.06, 0.075 * g, 0.035);
    });
    woodClack(ctx, t + YUT_LAND_BOUNCE_SEC + YUT_LAND_STEP_SEC + 0.06, YUT_STICK_HZ[1] * 1.12, 0.045 * g, 0.03);
    const at = t + YUT_LAND_FINISH_SEC;
    if (level === 0) {
      [900, 760, 620].forEach((f, i) => woodClack(ctx, at + [0, 0.07, 0.16][i], f, (0.09 - i * 0.02) * g, 0.04));
      tone(ctx, { f: 520, to: 170, at: at + 0.1, dur: 0.26, peak: 0.13 * g });
      pop(ctx, at + 0.36, 147, 0.13 * g, 0.12);
      return YUT_LAND_FINISH_SEC + 0.48;
    }
    if (level <= 3) {
      return YUT_LAND_FINISH_SEC + plucks(ctx, at, [392, 493.88, 587.33].slice(0, level), 0.085, 0.11, 0.13 * g, 0.16);
    }
    if (level === 4) {
      drumDeong(ctx, at, 0.22 * g);
      drumDeok(ctx, at + 0.11, 0.15 * g);
      drumKung(ctx, at + 0.22, 0.22 * g, 0.3);
      pluck(ctx, at, 783.99, 0.1 * g, 0.12);
      pluck(ctx, at + 0.22, 1046.5, 0.11 * g, 0.26);
      return YUT_LAND_FINISH_SEC + 0.52;
    }
    drumDeong(ctx, at, 0.22 * g);
    drumDeok(ctx, at + 0.09, 0.15 * g);
    drumDeok(ctx, at + 0.17, 0.16 * g);
    drumDeong(ctx, at + 0.26, 0.24 * g);
    gongKkwaeng(ctx, at + 0.26, 0.06 * g, 0.28);
    [783.99, 1046.5, 1318.51].forEach((f, i) => pluck(ctx, at + [0, 0.09, 0.17][i], f, 0.1 * g, 0.09));
    return YUT_LAND_FINISH_SEC + 0.54;
  },
  // 낙(D-382) — 가락 셋은 `yut.land` 와 같은 박자로 멍석에 "탁·탁·탁" 닿고, 하나는 멍석 끝에 걸려 "딱·딱·딱" 점점 작고 낮게 튀며
  // 멀어진 뒤 아래로 미끄러지는 휘파람 "삐융" + 힘 빠진 "뽁"(장구 마무리·외침 없음 — 결과가 없는 던지기).
  'yut.nak': (ctx, t, g) => {
    [0, 1, 2].forEach((i) => {
      const at = t + YUT_LAND_HIT_SEC + i * YUT_LAND_STEP_SEC + YUT_STICK_LAG_SEC[i];
      woodClack(ctx, at, YUT_STICK_HZ[i] * grain(), 0.14 * g, 0.05);
      matThud(ctx, at, 0.06 * g);
    });
    const out = t + YUT_LAND_HIT_SEC + 0.02;
    [0, 0.07, 0.12, 0.16].forEach((d, i) => woodClack(ctx, out + d, YUT_STICK_HZ[3] * (1 - i * 0.08), (0.13 - i * 0.028) * g, 0.035));
    tone(ctx, { f: 880, to: 196, at: out + 0.18, dur: 0.26, peak: 0.12 * g });
    pop(ctx, out + 0.4, 165, 0.12 * g, 0.1);
    return YUT_LAND_HIT_SEC + 0.02 + 0.5;
  },
  // 말 놓기 — 나무 말을 판에 "톡"(나무 딱 + 판이 받는 낮은 툭).
  'piece.step': (ctx, t, g) => {
    woodClack(ctx, t, 640, 0.17 * g, 0.075);
    matThud(ctx, t, 0.08 * g);
    return 0.08;
  },
  // 업기 — 말 위에 말이 겹치는 "톡톡"(두 번째는 나무끼리라 더 높고 마르다).
  'piece.stack': (ctx, t, g) => {
    woodClack(ctx, t, 640, 0.14 * g, 0.06);
    matThud(ctx, t, 0.07 * g);
    woodClack(ctx, t + 0.085, 880, 0.17 * g, 0.07);
    return 0.16;
  },
  // 잡기 — 상대 말을 쳐내는 시원한 "딱", 맞은 말이 휙 날아가고, 작은 장구 "덩 덕"으로 맺는다(한 번 더!).
  'piece.capture': (ctx, t, g) => {
    woodClack(ctx, t, 1480, 0.21 * g, 0.055);
    woodClack(ctx, t + 0.004, 1110, 0.11 * g, 0.05);
    tone(ctx, { f: 700, to: 1700, at: t + 0.03, dur: 0.12, peak: 0.07 * g });
    drumDeong(ctx, t + 0.13, 0.17 * g, 0.2);
    drumDeok(ctx, t + 0.25, 0.14 * g);
    return 0.34;
  },
  // 내 말이 잡힘 — 속 빈 나무 "톡" 뒤에 낮게 내려앉는 미끄럼, 힘 빠진 "쿵".
  'piece.home': (ctx, t, g) => {
    woodClack(ctx, t, 520, 0.13 * g, 0.06);
    tone(ctx, { f: 392, to: 185, at: t + 0.02, dur: 0.24, peak: 0.14 * g, type: 'triangle' });
    drumKung(ctx, t + 0.24, 0.14 * g, 0.22);
    return 0.46;
  },
  // 말이 남 — 장구 "덩"에 얹혀 솔·시·레·높은 솔로 통통 올라가고 꽹과리가 짧게 받는다.
  'piece.finish': (ctx, t, g) => {
    drumDeong(ctx, t, 0.18 * g);
    const len = 0.05 + plucks(ctx, t + 0.05, [783.99, 987.77, 1174.66, 1567.98], 0.065, 0.09, 0.15 * g, 0.3);
    gongKkwaeng(ctx, t + 0.245, 0.04 * g, 0.26);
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
  // ── 동전(D-397) ──
  // 냄 — 동전 셋이 내려가며 "짤랑-랑".
  'coin.pay': (ctx, t, g) => plucks(ctx, t, [1318.51, 1046.5, 783.99], 0.055, 0.07, 0.11 * g, 0.14),
  // 받음 — 같은 동전이 올라가며, 끝에 반짝 한 방울.
  'coin.gain': (ctx, t, g) => {
    const len = plucks(ctx, t, [987.77, 1318.51, 1760], 0.055, 0.07, 0.12 * g, 0.18);
    tone(ctx, { f: 2637.02, at: t + 0.12, dur: 0.14, peak: 0.03 * g });
    return len;
  },
  // ── 구름항로(D-397) ──
  // 주사위 굴림 — 나무 주사위 둘이 구르는 달그락 여섯 번(점점 뜸해진다). 멈춤은 감독이 `stone.place` 로 따로 낸다.
  'cloud.dice': (ctx, t, g) => {
    [0, 0.06, 0.13, 0.22, 0.33, 0.47].forEach((d, i) =>
      woodClack(ctx, t + d, [980, 1240, 900, 1160, 860, 1080][i] * grain(), (0.12 - i * 0.008) * g, 0.04),
    );
    return 0.52;
  },
  // 한 칸 — 풍선이 통 튀는 아주 짧은 방울. 갈수록 5음계로 한 음씩 오른다(칸 수가 들리게).
  'cloud.hop': (ctx, t, g, call) => {
    const step = Math.max(1, Math.min(12, Math.round(call.level ?? 1))) - 1;
    const semis = Math.floor(step / 5) * 12 + [0, 2, 4, 7, 9][step % 5];
    pop(ctx, t, 392 * Math.pow(2, semis / 12), 0.12 * g, 0.06);
    return 0.06;
  },
  // 비행 — 바람을 타고 올랐다 내려오는 긴 휘파람 + 다섯 도 위 메아리.
  'cloud.fly': (ctx, t, g) => {
    tone(ctx, { f: 392, to: 880, at: t, dur: 0.42, peak: 0.1 * g });
    tone(ctx, { f: 880, to: 523.25, at: t + 0.38, dur: 0.44, peak: 0.09 * g });
    tone(ctx, { f: 587.33, to: 1318.51, at: t + 0.06, dur: 0.4, peak: 0.03 * g });
    return 0.82;
  },
  // ── 씨앗포(D-397) ──
  // 쏘기 — 통에서 튀어 나가는 "퐁" + 날아오르는 짧은 휘파람.
  'seed.fire': (ctx, t, g) => {
    tone(ctx, { f: 250, to: 110, glide: 0.06, at: t, dur: 0.13, peak: 0.24 * g });
    pop(ctx, t, 560, 0.15 * g, 0.07);
    tone(ctx, { f: 660, to: 1320, at: t + 0.04, dur: 0.2, peak: 0.055 * g });
    return 0.24;
  },
  // 터짐 — 흙이 튀는 둥근 "퍼엉": 낮게 내려앉는 몸통 + 통통 흩어지는 흙덩이. 큰 탄일수록 낮고 길다.
  'seed.boom': (ctx, t, g, call) => {
    const level = Math.max(1, Math.min(3, Math.round(call.level ?? 1)));
    const dur = 0.2 + level * 0.07;
    tone(ctx, { f: 230 - level * 25, to: 70, glide: 0.12, at: t, dur, peak: (0.2 + level * 0.025) * g });
    tone(ctx, { f: 460 - level * 40, to: 170, at: t, dur: 0.09, peak: 0.14 * g, type: 'triangle' });
    for (let i = 0; i < level + 1; i++) pop(ctx, t + 0.09 + i * 0.05, 520 - i * 70, 0.07 * g, 0.05);
    return dur + 0.04;
  },
  // 맞음 — 새싹이 움찔하는 "뽀잉"(위로 튀었다 처진다).
  'seed.hit': (ctx, t, g) => {
    tone(ctx, { f: 500, to: 940, glide: 0.04, at: t, dur: 0.08, peak: 0.17 * g });
    tone(ctx, { f: 860, to: 330, at: t + 0.07, dur: 0.17, peak: 0.14 * g, type: 'triangle' });
    return 0.24;
  },
  // ── 티츄(D-394) ──
  // 폭탄 — "쿠웅!" 둥글게 내려앉는 두 겹의 낮은 몸통 + 터지는 순간의 중간 음(휴대폰 스피커로도 들리게) + 튀어 오르는 파편 방울 셋.
  bomb: (ctx, t, g) => {
    boom(ctx, t, g);
    [880, 1174.66, 1567.98].forEach((f, i) => pop(ctx, t + 0.16 + i * 0.07, f, (0.11 - i * 0.02) * g, 0.07));
    return 0.62;
  },
  // 스트레이트 플러시 폭탄 — 다섯 장이 차르륵 타고 올라간 뒤 "쿠웅!", 위에서 별 가루.
  'straight-flush': (ctx, t, g) => {
    plucks(ctx, t, [523.25, 659.25, 783.99, 987.77, 1174.66], 0.045, 0.07, 0.13 * g, 0.1);
    boom(ctx, t + 0.24, g);
    [1567.98, 1975.53, 2349.32, 3135.96].forEach((f, i) => tone(ctx, { f, at: t + 0.36 + i * 0.075, dur: 0.24, peak: 0.055 * g }));
    return 0.9;
  },
  // 선언 인장 — 붉은 도장이 "쿵—" 찍히고 맑은 두 음(그랜드는 한 옥타브 위까지 네 음).
  'declare.stamp': (ctx, t, g, call) => {
    const grand = (call.level ?? 1) >= 2;
    tone(ctx, { f: 240, to: 105, glide: 0.07, at: t, dur: 0.24, peak: 0.26 * g });
    tone(ctx, { f: 520, to: 260, at: t, dur: 0.05, peak: 0.12 * g, type: 'triangle' });
    const notes = grand ? [587.33, 880, 1174.66, 1760] : [587.33, 880];
    return 0.1 + plucks(ctx, t + 0.1, notes, 0.08, 0.12, 0.16 * g, 0.36);
  },
};

/** D-372 — 이 이름이 합성 큐인지(관리 화면의 기본 소리 미리 듣기). */
export function isTableCue(id: string): id is TableCue {
  return Object.prototype.hasOwnProperty.call(RECIPES, id);
}

/** 윷 결과 → `yut.land` 의 `level`. */
export const YUT_LAND_LEVEL = { BACK_DO: 0, DO: 1, GAE: 2, GEOL: 3, YUT: 4, MO: 5 } as const;
/**
 * `yut.land` 박자(초) — 윷마당 던지기 연출(`features/yutmadang/YutSticks` 의 `YUT_TOSS_MS`·`YUT_STICK_STEP_MS`·`YUT_LAND_MS`·
 * `YUT_RESULT_MS`, D-370)과 같은 값이다(공용 코드라 게임 폴더를 import 하지 않는다 — `yutMadangSfx.test` 가 두 값을 대조).
 * 가락 i 는 `HIT + i·STEP` 에 멍석에 처음 닿고(`ym-stick-toss` 60%), `BOUNCE + i·STEP` 에 튀었다 다시 닿는다(84%).
 * 결과 도장은 `RESULT` 에 찍히기 시작해 `FINISH` 쯤 다 찍힌다 — 결과 마무리(장구·외침)는 튐이 가라앉은 `FINISH` 에 시작한다.
 */
export const YUT_LAND_STEP_SEC = 0.06;
export const YUT_LAND_HIT_SEC = 0.456;
export const YUT_LAND_BOUNCE_SEC = 0.638;
export const YUT_LAND_RESULT_SEC = 0.726;
export const YUT_LAND_FINISH_SEC = 0.926;
/** 가락 넷의 몸통 음높이(Hz) — 저마다 다르다. 던질 때마다 ±4% 흔들린다. */
export const YUT_STICK_HZ = [1180, 1390, 1040, 1560] as const;
/** 가락마다 박자에서 살짝 어긋나는 양(초) — 넷이 자로 잰 듯 떨어지지 않게("탁·탁 타닥"). */
export const YUT_STICK_LAG_SEC = [0, 0.012, -0.01, 0.016] as const;
/** 장구 "쿵"이 시작하는 음높이(Hz). */
export const DRUM_KUNG_HZ = 150;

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
