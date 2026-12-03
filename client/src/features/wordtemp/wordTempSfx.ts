import { FLIP_REPEAT_MAX, FLIP_STEP_SEC, type TableCueCall } from '@/features/sound/tableSfx';
import type {
  GuessPhaseStartedPayload,
  GuessesRevealedPayload,
  HintPhaseStartedPayload,
  HintRevealedPayload,
  HintScoredPayload,
  HintVoidPayload,
  TurnEndedPayload,
  WordSelectStartedPayload,
} from '@/types/wordtemp';
import { wordTempOutcomeCue } from './WordTempMatchEnd';
import { BOIL_FROM } from './wordTempMath';
import { floorOf, type WordTempRoomState } from './wordTempStore';

/** 남이 맞힌 정답은 내 것보다 작게. */
export const OTHERS_CORRECT_GAIN = 0.6;
/** 남이 낸 힌트의 채점음은 내 것보다 작게. */
export const OTHERS_HINT_GAIN = 0.6;
/** 남이 낸 힌트가 기준에서 멀면(기준 − {@link FAR_BELOW_FLOOR}° 아래) 더 작게 — 기준 근처의 힌트만 귀에 들어온다(D-328). */
export const FAR_HINT_GAIN = 0.35;
export const FAR_BELOW_FLOOR = 15;
/** 남의 힌트가 기준을 넘긴 소리. */
export const OTHERS_PASS_GAIN = 0.8;
/** 끓는 소리(96° 이상)는 수은주가 다 차오른 뒤에(CSS `wt-rise` 0.5초와 같은 박자). */
export const BOIL_DELAY_SEC = 0.5;
/** 추리 시작 알림은 앞선 통과음(약 0.55초) 뒤에 — 기준을 못 넘긴 채 넘어왔으면(식는 소리 0.33초) 조금 일찍. */
export const CALL_DELAY_AFTER_PASS_SEC = 0.6;
export const CALL_DELAY_SEC = 0.4;
/** 동시 공개 — 답 줄이 다 뒤집히고 정답 표시가 튀는 때(CSS `wt-pop` 0.5초 지연)에 결과음을 맞춘다. */
export const RESULT_DELAY_MIN_SEC = 0.5;
/** 남이 답을 냈다는 작은 "뽁". */
export const OTHERS_GUESSED_GAIN = 0.35;
/** 판 끝 — 관전자에게는 순위가 들어오는 조용한 세 음. */
export const SPECTATOR_END_GAIN = 0.7;

/** 동시 공개의 결과음이 울릴 때(초) — 뒤집히는 줄 수에 맞춘다. */
export function resultDelaySec(guessCount: number): number {
  const n = Math.max(1, Math.min(FLIP_REPEAT_MAX, guessCount));
  return Math.max(RESULT_DELAY_MIN_SEC, (n - 1) * FLIP_STEP_SEC + 0.36);
}

/**
 * 낱말 온도 공개 이벤트 → 효과음(D-267 방식 — 실제로 적용한 이벤트에서만, 스냅샷·첫 렌더는 울리지 않는다). 순수 함수.
 * 소리 톤은 공용 `tableSfx`(D-271 — 둥근 사인·마림바풍, 흰 잡음·sawtooth·square 없음, `sfxOut` 출구)의 `temp.*` 를 쓴다.
 *
 * <p>D-328 뒤의 표 — <b>소리에 비밀은 실리지 않는다</b>: 온도·기준 통과·누가 냈는지·차수 결과는 모두 공개 이벤트의 값이고, 남이 답을 냈다는
 * 소리에는 답 내용이 없다. 정답 낱말·안 쓴 후보·공개 전 답은 이 함수에 들어오지 않는다.
 *
 * <ul>
 *   <li>`WORD_SELECT_STARTED` — 2라운드부터 새 라운드 네 음(`temp.round` — 점수 배수가 오른다).</li>
 *   <li>`HINT_PHASE_STARTED` — 2차부터 작은 "뽁"(`temp.attempt`, 차수만큼 높게), 마지막 차수는 낮은 두 음(`temp.final`).</li>
 *   <li>`HINT_SCORED` — 기준을 넘겼으면 통과음(`temp.pass`) <b>하나만</b>(예전에는 채점음과 공개음이 겹쳤다), 아니면 온도만큼 높은 한 음
 *       (`temp.scored` — 남의 것은 작게, 기준에서 멀면 더 작게). 96° 이상이면 끓는 소리(`temp.boil`)가 뒤따른다 — 추리자에게는 곧 올
 *       "추리 시작"이 묻히지 않게 뺀다.</li>
 *   <li>`HINT_VOID` — 내 힌트가 무효면 낮은 "봉-봉"(낸 사람만).</li>
 *   <li>`HINT_REVEALED` — 방금 통과음을 낸 그 힌트면 조용히. 앞 이벤트를 못 봤으면(다시 붙음) `temp.reveal`, 못 넘겼으면 식는 소리.</li>
 *   <li>`GUESS_PHASE_STARTED` — 내가 추리할 차례면 "추리 시작"(`temp.call`, 상한에 걸려도 울리는 알림).</li>
 *   <li>`GUESS_SUBMITTED` — 남이 답을 냈다(내용 없음): 아주 작은 "뽁". 마지막 답이면 조용히(곧 뒤집는 "톡" — D-337).</li>
 *   <li>`GUESSES_REVEALED` — 답 줄이 뒤집히는 "톡"(`temp.flip`) 뒤에 결과음: 정답(`temp.correct`), 아무도 못 맞혀 출제자가 점수를 얻으면
 *       출제자 본인에게 `temp.setter`(남에게는 작은 식는 소리), 점수가 없으면 식는 소리. 정답·출제 득점은 우선권(D-337).</li>
 *   <li>`TURN_ENDED` — 정답이 드러나는 세 음(`temp.answer`). 누가 맞혀서 끝났으면 조용히(이미 정답 소리가 났다).</li>
 *   <li>`SEAT_OUT`·`MATCH_ENDED` — 공용 소리(판 끝은 D-336 표 — 1위만 승리음, 2위 이하 조용한 마침음). 관전자에게는 조용한 세 음.</li>
 * </ul>
 */
export function wordTempCues(
  envelope: { type: string; payload: unknown },
  before: WordTempRoomState,
  after: WordTempRoomState,
): TableCueCall[] {
  const me = after.mySeat;
  /** 이번 출제 차례에 추리하는 사람인가(살아 있고 출제자가 아니다). */
  const guesser = me >= 0 && me !== after.setterSeat && after.seats[me]?.alive === true;
  switch (envelope.type) {
    case 'WORD_SELECT_STARTED': {
      const p = envelope.payload as WordSelectStartedPayload;
      return p.round >= 2 && p.round > before.round ? [{ cue: 'temp.round' }] : [];
    }
    case 'HINT_PHASE_STARTED': {
      const p = envelope.payload as HintPhaseStartedPayload;
      if (p.attempt < 2 || (before.phase === 'HINT' && before.attempt === p.attempt)) return [];
      const last = after.floors.length > 0 && p.attempt >= after.floors.length;
      return last ? [{ cue: 'temp.final' }] : [{ cue: 'temp.attempt', level: p.attempt, gain: 0.8 }];
    }
    case 'HINT_SCORED': {
      // D-320 — 힌트와 온도는 모두가 본다.
      const p = envelope.payload as HintScoredPayload;
      if (after.hints === before.hints) return [];
      const mine = p.seat === me;
      const floor = floorOf(after, after.attempt);
      const passed = floor !== null && p.temp >= floor;
      const cues: TableCueCall[] = [];
      if (passed) {
        cues.push({ cue: 'temp.pass', level: p.temp, gain: mine ? 1 : OTHERS_PASS_GAIN });
      } else {
        const far = !mine && floor !== null && p.temp < floor - FAR_BELOW_FLOOR;
        cues.push({ cue: 'temp.scored', level: p.temp, gain: mine ? 1 : far ? FAR_HINT_GAIN : OTHERS_HINT_GAIN });
      }
      // 끓는다 — 통과와 겹치는 추리자에게는 뺀다(곧 "추리 시작"이 온다 — 그 소리가 먼저다).
      if (p.temp >= BOIL_FROM && !(passed && guesser)) {
        cues.push({ cue: 'temp.boil', delaySec: BOIL_DELAY_SEC, gain: mine ? 1 : OTHERS_HINT_GAIN });
      }
      return cues;
    }
    case 'HINT_VOID': {
      const p = envelope.payload as HintVoidPayload;
      return me >= 0 && p.seat === me ? [{ cue: 'move.rejected', gain: 0.6 }] : [];
    }
    case 'HINT_REVEALED': {
      // 힌트 단계 끝 — 기준을 넘긴 그 힌트의 통과음이 방금 났으면 또 울리지 않는다.
      const p = envelope.payload as HintRevealedPayload;
      if (after.revealed.length === before.revealed.length) return [];
      if (!p.floorMet) return [{ cue: 'temp.wrong', gain: 0.6 }];
      return before.freshScored !== null && before.freshScored === p.text ? [] : [{ cue: 'temp.reveal', level: p.temp }];
    }
    case 'GUESS_PHASE_STARTED': {
      const p = envelope.payload as GuessPhaseStartedPayload;
      if (before.phase === 'GUESS' && before.attempt === p.attempt) return [];
      if (!guesser || !p.seats.includes(me)) return [];
      const passed = after.revealed.find((r) => r.attempt === p.attempt)?.floorMet === true;
      return [{ cue: 'temp.call', delaySec: passed ? CALL_DELAY_AFTER_PASS_SEC : CALL_DELAY_SEC, priority: true }];
    }
    case 'GUESS_SUBMITTED': {
      const { seat } = envelope.payload as { seat: number };
      if (seat === me || after.guessedSeats === before.guessedSeats) return [];
      // 마지막 답이 들어왔다 — 곧바로 모두의 답이 뒤집힌다("톡"). 같은 순간의 "뽁"은 합친다(D-337 — 결과음 앞의 잔소리).
      if (after.guessSeats.length > 0 && after.guessSeats.every((x) => after.guessedSeats.includes(x))) return [];
      return [{ cue: 'ui.tap', gain: OTHERS_GUESSED_GAIN }];
    }
    case 'GUESSES_REVEALED': {
      const p = envelope.payload as GuessesRevealedPayload;
      if (after.attempts.length === before.attempts.length) return [];
      const correct = p.guesses.filter((g) => g.correct);
      const delaySec = resultDelaySec(p.guesses.length);
      const cues: TableCueCall[] = p.guesses.length > 0 ? [{ cue: 'temp.flip', count: p.guesses.length }] : [];
      if (correct.length > 0) {
        // 결과음은 우선권(D-336·D-337) — 동시 재생 상한에 걸려 절반쯤 빠졌다. 한 이벤트에 우선권 소리는 이것 하나.
        cues.push({ cue: 'temp.correct', gain: correct.some((g) => g.seat === me) ? 1 : OTHERS_CORRECT_GAIN, delaySec, priority: true });
      } else if (p.setterGain > 0) {
        // 아무도 못 맞혔다 — 출제자가 점수를 얻는 순간이다. 출제자에게는 득점음, 남에게는 작은 식는 소리.
        cues.push(
          me >= 0 && p.setterSeat === me
            ? { cue: 'temp.setter', level: p.attempt, delaySec, priority: true }
            : { cue: 'temp.wrong', gain: 0.5, delaySec },
        );
      } else {
        cues.push({ cue: 'temp.wrong', gain: 0.8, delaySec });
      }
      return cues;
    }
    case 'TURN_ENDED': {
      const p = envelope.payload as TurnEndedPayload;
      if (after.history.length === before.history.length || p.reason === 'SOLVED') return [];
      return [{ cue: 'temp.answer' }];
    }
    case 'SEAT_OUT':
      return [{ cue: 'seat.out', gain: 0.8 }];
    case 'MATCH_ENDED': {
      if (!after.result || before.result) return [];
      // D-336 표 — 1위 `match.win`, 2위 이하·비김 조용한 마침음 `match.draw`(순위전에 패배음 없음). 관전자는 순위가 들어오는 조용한 세 음(D-328).
      const cue = wordTempOutcomeCue(after.result, me);
      return cue ? [{ cue }] : [{ cue: 'temp.answer', gain: SPECTATOR_END_GAIN }];
    }
    default:
      return [];
  }
}
