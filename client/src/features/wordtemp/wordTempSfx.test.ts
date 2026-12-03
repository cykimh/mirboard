import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, audioLog } from '@/features/sound/testAudio';
import type { TableCue } from '@/features/sound/tableSfx';
import type { MatchResult } from '@/types/wordtemp';
import {
  GUESS_POINTS,
  SETTER_POINTS,
  attemptDeltas,
  checkWord,
  clockText,
  guessPointsOf,
  normalizeWord,
  setterPointsOf,
  tempBand,
} from './wordTempMath';
import {
  BOIL_DELAY_SEC,
  CALL_DELAY_AFTER_PASS_SEC,
  CALL_DELAY_SEC,
  FAR_HINT_GAIN,
  OTHERS_CORRECT_GAIN,
  OTHERS_GUESSED_GAIN,
  OTHERS_HINT_GAIN,
  OTHERS_PASS_GAIN,
  SPECTATOR_END_GAIN,
  resultDelaySec,
  wordTempCues,
} from './wordTempSfx';
import { useWordTempStore, type WordTempRoomState } from './wordTempStore';
import { seedStore } from './wordTempTestFixtures';

const TEMP_CUES: TableCue[] = [
  'temp.send',
  'temp.scored',
  'temp.reveal',
  'temp.boil',
  'temp.correct',
  'temp.wrong',
  'temp.answer',
  // D-328
  'temp.pass',
  'temp.call',
  'temp.setter',
  'temp.round',
  'temp.attempt',
  'temp.final',
  'temp.flip',
];

function room(over: Partial<WordTempRoomState> = {}): WordTempRoomState {
  seedStore();
  return { ...useWordTempStore.getState(), ...over };
}

const REVEALED = { attempt: 1, text: '갈매기' as string | null, temp: 71, floor: 70, floorMet: true };

describe('wordTempMath', () => {
  it('띠 경계 — 96 · 75 · 40(룰 §1)', () => {
    expect([0, 39, 40, 74, 75, 95, 96, 100].map(tempBand)).toEqual(['cold', 'cold', 'warm', 'warm', 'hot', 'hot', 'boil', 'boil']);
  });

  it('보내기 전 다듬기 — NFC 로 합치고 공백을 뺀다', () => {
    const decomposed = '사과'; // "사과"를 풀어 쓴 자모(NFD)
    expect(normalizeWord(decomposed)).toBe('사과');
    expect(normalizeWord(' 사 과　')).toBe('사과');
    expect(normalizeWord('   ')).toBe('');
    // D-323 — 서버 `WordNormalizer` 와 같은 규칙: 문장부호·물결표도 뺀다. 이모지·기호는 그대로 남는다(→ 못 보냄)
    expect(normalizeWord('사과!?… ~～')).toBe('사과');
    expect(normalizeWord('사과🍎')).toBe('사과🍎');
    expect(checkWord('사·과')).toEqual({ text: '사과', ok: true, problem: null });
    expect(checkWord('')).toMatchObject({ ok: false, problem: 'empty' });
    expect(checkWord('ㅅㅏ과')).toMatchObject({ ok: false, problem: 'jamo' });
    expect(checkWord('apple')).toMatchObject({ ok: false, problem: 'chars' });
    expect(checkWord('사과🍎')).toMatchObject({ ok: false, problem: 'chars' });
    expect(checkWord('사과2')).toMatchObject({ ok: false, problem: 'chars' });
    expect(checkWord('가나다라마바사아자차')).toMatchObject({ ok: true });
    expect(checkWord('가나다라마바사아자차카')).toMatchObject({ ok: false, problem: 'long' });
  });

  it('남은 시간 글자', () => {
    expect(clockText(90_000)).toBe('1:30');
    expect(clockText(59_001)).toBe('1:00');
    expect(clockText(9_400)).toBe('10');
    expect(clockText(0)).toBe('0');
  });

  it('차수의 점수 증감 — 맞힌 사람은 서버가 준 guessGain(D-367), 출제자는 setterGain', () => {
    const guesses = [
      { seat: 0, text: '바다', pass: false, correct: true, masked: false },
      { seat: 2, text: '항구', pass: false, correct: false, masked: false },
    ];
    // 3라운드 1차 정답 = 4 × 3 — 화면은 라운드·표로 다시 셈하지 않고 서버 값을 그대로 쓴다
    expect(attemptDeltas({ attempt: 1, guesses, setterGain: 0, guessGain: 12 }, 1)).toEqual({ 0: 12 });
    expect(attemptDeltas({ attempt: 5, guesses, setterGain: 0, guessGain: 2 }, 1)).toEqual({ 0: 2 });
    expect(attemptDeltas({ attempt: 2, guesses: [guesses[1]], setterGain: 4, guessGain: 0 }, 1)).toEqual({ 1: 4 });
  });

  it('차수별 점수 표 — 정답 4·4·3·3·2(D-367), 출제 1·1·2·2·3(D-334), 서버 GuessPoints·SetterPoints 와 같은 값', () => {
    expect([...GUESS_POINTS]).toEqual([4, 4, 3, 3, 2]);
    expect([...SETTER_POINTS]).toEqual([1, 1, 2, 2, 3]);
    expect([1, 2, 3, 4, 5].map(guessPointsOf)).toEqual([4, 4, 3, 3, 2]);
    expect([1, 2, 3, 4, 5].map(setterPointsOf)).toEqual([1, 1, 2, 2, 3]);
    // 차수가 적은 판은 두 표 모두 앞에서부터 — 3차 판이면 정답 4·4·3, 출제 1·1·2
    expect(GUESS_POINTS.slice(0, 3)).toEqual([4, 4, 3]);
    // 범위 밖은 가장 가까운 차수(낡은 상태에서도 멈추지 않게)
    expect(guessPointsOf(0)).toBe(4);
    expect(guessPointsOf(9)).toBe(2);
  });
});

describe('wordTempCues — 공개 이벤트', () => {
  it('힌트 단계 끝 — 기준을 넘겼으면 수은주가 차오르는 소리, 못 넘겼으면 식는 소리(D-320)', () => {
    const before = room();
    const e = (over: object) => ({ type: 'HINT_REVEALED', payload: { ...REVEALED, ...over } });
    expect(wordTempCues(e({}), before, room({ revealed: [REVEALED] }))).toEqual([{ cue: 'temp.reveal', level: 71 }]);
    const missed = { ...REVEALED, text: null, temp: -1, floorMet: false };
    expect(wordTempCues(e(missed), before, room({ revealed: [missed] })).map((c) => c.cue)).toEqual(['temp.wrong']);
    // 이미 받은 것은 조용히
    expect(wordTempCues(e({}), before, before)).toEqual([]);
  });

  it('힌트가 공개될 때마다 온도만큼 높은 한 음 — 온도는 비밀이 아니다. 남이 낸 것은 작게', () => {
    const before = room();
    const hint = { text: '여름', attempt: 1, status: 'SCORED' as const, temp: 58 };
    const e = (seat: number) => ({ type: 'HINT_SCORED', payload: { seat, text: '여름', temp: 58, count: 1 } });
    expect(wordTempCues(e(0), before, room({ hints: [hint] }))).toEqual([{ cue: 'temp.scored', level: 58, gain: 1 }]);
    // 기준 70° — 58° 는 기준 −15° 안이라 보통 크기
    expect(wordTempCues(e(1), before, room({ hints: [hint] }))).toEqual([{ cue: 'temp.scored', level: 58, gain: OTHERS_HINT_GAIN }]);
    expect(wordTempCues(e(1), before, before)).toEqual([]);
  });

  it('동시 공개 — 내가 맞히면 또렷하게, 남이 맞히면 작게, 모두 틀리면 식는 소리', () => {
    const before = room();
    const after = room({ attempts: [{ attempt: 1, guesses: [], setterGain: 0, guessGain: 0 }] });
    const e = (guesses: unknown[]) => ({
      type: 'GUESSES_REVEALED',
      payload: { attempt: 1, guesses, setterSeat: 1, setterGain: 0, guessGain: 4, scores: [] },
    });
    const g = (seat: number, correct: boolean) => ({ seat, text: 'x', pass: false, correct, masked: false });
    // 답 줄이 뒤집히는 "톡"(줄 수만큼) 뒤에 결과음 — 정답 표시가 튀는 때(0.5초)에 맞춘다(D-328)
    expect(wordTempCues(e([g(0, true)]), before, after)).toEqual([
      { cue: 'temp.flip', count: 1 },
      { cue: 'temp.correct', gain: 1, delaySec: 0.5, priority: true },
    ]);
    expect(wordTempCues(e([g(2, true), g(0, false)]), before, after)).toEqual([
      { cue: 'temp.flip', count: 2 },
      { cue: 'temp.correct', gain: OTHERS_CORRECT_GAIN, delaySec: 0.5, priority: true },
    ]);
    expect(wordTempCues(e([g(0, false)]), before, after)).toEqual([
      { cue: 'temp.flip', count: 1 },
      { cue: 'temp.wrong', gain: 0.8, delaySec: 0.5 },
    ]);
    expect(wordTempCues(e([g(0, true)]), before, before)).toEqual([]);
  });

  it('차례 끝 — 정답 공개 세 음. 누가 맞혀 끝났으면 조용히', () => {
    const before = room();
    const after = room({ history: [{ turnNo: 1, round: 1, setterSeat: 1, answer: '바다', revealed: [], solvers: [], setterGain: 0, reason: 'THREE_ATTEMPTS' }] });
    const e = (reason: string) => ({ type: 'TURN_ENDED', payload: { turnNo: 1, answer: '바다', hints: [], reason, totals: [] } });
    expect(wordTempCues(e('THREE_ATTEMPTS'), before, after)).toEqual([{ cue: 'temp.answer' }]);
    expect(wordTempCues(e('SOLVED'), before, after)).toEqual([]);
  });

  it('판 끝(D-336 표) — 1위만 승리음, 2위 이하·비김은 조용한 마침음, 관전자는 조용한 세 음(D-328)', () => {
    const result: MatchResult = {
      endReason: 'FINISHED',
      draw: false,
      standings: [
        { seat: 0, rank: 1, total: 5, setterPoints: 2, guessPoints: 3, out: false },
        { seat: 1, rank: 2, total: 3, setterPoints: 3, guessPoints: 0, out: false },
      ],
    };
    const e = { type: 'MATCH_ENDED', payload: {} };
    expect(wordTempCues(e, room(), room({ result }))).toEqual([{ cue: 'match.win' }]);
    // 순위전 2위는 패배음이 아니다(D-336)
    expect(wordTempCues(e, room({ mySeat: 1 }), room({ mySeat: 1, result }))).toEqual([{ cue: 'match.draw' }]);
    expect(wordTempCues(e, room(), room({ result: { ...result, draw: true } }))).toEqual([{ cue: 'match.draw' }]);
    expect(wordTempCues(e, room({ mySeat: -1 }), room({ mySeat: -1, result }))).toEqual([{ cue: 'temp.answer', gain: SPECTATOR_END_GAIN }]);
    // 이미 결과를 쥐고 있으면(다시 온 프레임) 조용히
    expect(wordTempCues(e, room({ mySeat: -1, result }), room({ mySeat: -1, result }))).toEqual([]);
  });

  // ── D-328 ──
  const scored = (seat: number, temp: number, text = '갈매기') => ({ type: 'HINT_SCORED', payload: { seat, text, temp, count: 1 } });
  const withHint = (temp: number, over: Partial<WordTempRoomState> = {}) =>
    room({ hints: [{ text: '갈매기', attempt: 1, status: 'SCORED', temp }], ...over });

  it('기준 통과 — 채점음 대신 통과음 하나. 뒤따르는 차수 공개는 그 힌트면 조용하고, 앞 이벤트를 못 봤으면 공개음', () => {
    // 기준 70° · 내가 출제자(좌석 0)
    const mineSetter = { setterSeat: 0 };
    expect(wordTempCues(scored(0, 71), room(mineSetter), withHint(71, mineSetter))).toEqual([{ cue: 'temp.pass', level: 71, gain: 1 }]);
    // 남의 힌트(나는 추리자)
    expect(wordTempCues(scored(1, 71), room(), withHint(71))).toEqual([{ cue: 'temp.pass', level: 71, gain: OTHERS_PASS_GAIN }]);
    const reveal = { type: 'HINT_REVEALED', payload: REVEALED };
    expect(wordTempCues(reveal, withHint(71, { freshScored: '갈매기' }), withHint(71, { revealed: [REVEALED] }))).toEqual([]);
    // 다시 붙어 그 힌트의 채점을 못 봤다 — 수은주가 차오르는 공개음
    expect(wordTempCues(reveal, withHint(71), withHint(71, { revealed: [REVEALED] }))).toEqual([{ cue: 'temp.reveal', level: 71 }]);
    // 다 내도록 못 넘겼다(방금 채점된 것이 있어도) — 식는 소리
    const missed = { ...REVEALED, temp: 58, floorMet: false };
    expect(
      wordTempCues({ type: 'HINT_REVEALED', payload: missed }, withHint(58, { freshScored: '갈매기' }), withHint(58, { revealed: [missed] })),
    ).toEqual([{ cue: 'temp.wrong', gain: 0.6 }]);
  });

  it('남의 힌트는 기준에서 멀면(기준 −15° 아래) 더 작게 — 내 힌트는 늘 또렷하게', () => {
    // 기준 70° → 55° 미만이 "멀다"
    expect(wordTempCues(scored(1, 54), room(), withHint(54))).toEqual([{ cue: 'temp.scored', level: 54, gain: FAR_HINT_GAIN }]);
    expect(wordTempCues(scored(1, 55), room(), withHint(55))).toEqual([{ cue: 'temp.scored', level: 55, gain: OTHERS_HINT_GAIN }]);
    expect(wordTempCues(scored(0, 12), room({ setterSeat: 0 }), withHint(12, { setterSeat: 0 }))).toEqual([{ cue: 'temp.scored', level: 12, gain: 1 }]);
    // 관전자도 같다
    expect(wordTempCues(scored(1, 30), room({ mySeat: -1 }), withHint(30, { mySeat: -1 }))).toEqual([
      { cue: 'temp.scored', level: 30, gain: FAR_HINT_GAIN },
    ]);
    // 기준을 모르면(서버가 안 줬다) 줄이지 않는다
    expect(wordTempCues(scored(1, 10), room({ floors: [] }), withHint(10, { floors: [] }))).toEqual([
      { cue: 'temp.scored', level: 10, gain: OTHERS_HINT_GAIN },
    ]);
  });

  it('96° 이상은 끓는 소리가 뒤따른다(수은주가 찬 뒤) — 추리자에게는 뺀다(곧 추리 시작 알림이 온다)', () => {
    const mineSetter = { setterSeat: 0 };
    expect(wordTempCues(scored(0, 97), room(mineSetter), withHint(97, mineSetter))).toEqual([
      { cue: 'temp.pass', level: 97, gain: 1 },
      { cue: 'temp.boil', delaySec: BOIL_DELAY_SEC, gain: 1 },
    ]);
    // 관전자 — 남의 것이라 작게
    expect(wordTempCues(scored(1, 97), room({ mySeat: -1 }), withHint(97, { mySeat: -1 }))).toEqual([
      { cue: 'temp.pass', level: 97, gain: OTHERS_PASS_GAIN },
      { cue: 'temp.boil', delaySec: BOIL_DELAY_SEC, gain: OTHERS_HINT_GAIN },
    ]);
    // 추리자 — 통과음만
    expect(wordTempCues(scored(1, 97), room(), withHint(97)).map((c) => c.cue)).toEqual(['temp.pass']);
  });

  it('추리 시작 — 이번 차수 추리자에게만, 상한에 걸려도 울리는 알림. 출제자·관전자·빠진 좌석은 조용히', () => {
    const start = { type: 'GUESS_PHASE_STARTED', payload: { attempt: 1, seats: [0, 2, 3], remainingMs: 30_000 } };
    const guess = (over: Partial<WordTempRoomState> = {}) => room({ phase: 'GUESS', ...over });
    expect(wordTempCues(start, room({ revealed: [REVEALED] }), guess({ revealed: [REVEALED] }))).toEqual([
      { cue: 'temp.call', delaySec: CALL_DELAY_AFTER_PASS_SEC, priority: true },
    ]);
    // 기준을 못 넘긴 채 넘어왔으면 조금 일찍
    expect(wordTempCues(start, room(), guess())).toEqual([{ cue: 'temp.call', delaySec: CALL_DELAY_SEC, priority: true }]);
    expect(wordTempCues(start, room({ setterSeat: 0 }), guess({ setterSeat: 0 }))).toEqual([]);
    expect(wordTempCues(start, room({ mySeat: -1 }), guess({ mySeat: -1 }))).toEqual([]);
    const seats = room().seats.map((s) => (s.seat === 0 ? { ...s, alive: false } : s));
    expect(wordTempCues(start, room({ seats }), guess({ seats }))).toEqual([]);
    // 이번 차수의 추리 좌석에 내가 없다
    expect(wordTempCues({ ...start, payload: { attempt: 1, seats: [2, 3], remainingMs: 1 } }, room(), guess())).toEqual([]);
    // 같은 프레임이 다시 왔다
    expect(wordTempCues(start, guess(), guess())).toEqual([]);
  });

  it('출제자 득점 — 아무도 못 맞혔는데 출제자가 점수를 얻으면 출제자에게는 득점음(차수만큼 높게), 남에게는 작은 식는 소리', () => {
    const after = (over: Partial<WordTempRoomState> = {}) =>
      room({ attempts: [{ attempt: 3, guesses: [], setterGain: 3, guessGain: 0 }], ...over });
    const g = (seat: number) => ({ seat, text: 'x', pass: false, correct: false, masked: false });
    const e = (setterGain: number) => ({
      type: 'GUESSES_REVEALED',
      payload: { attempt: 3, guesses: [g(0), g(2), g(3)], setterSeat: 1, setterGain, guessGain: 0, scores: [] },
    });
    const delaySec = resultDelaySec(3);
    expect(delaySec).toBeCloseTo(0.54, 5);
    expect(wordTempCues(e(3), room({ mySeat: 1 }), after({ mySeat: 1 }))).toEqual([
      { cue: 'temp.flip', count: 3 },
      { cue: 'temp.setter', level: 3, delaySec, priority: true },
    ]);
    expect(wordTempCues(e(3), room(), after())).toEqual([
      { cue: 'temp.flip', count: 3 },
      { cue: 'temp.wrong', gain: 0.5, delaySec },
    ]);
    // 기준을 못 넘겨 출제자도 0점 — 예전대로 식는 소리
    expect(wordTempCues(e(0), room({ mySeat: 1 }), after({ mySeat: 1 }))[1]).toEqual({ cue: 'temp.wrong', gain: 0.8, delaySec });
    // 결과음은 줄이 많아도 5줄 박자에서 멈춘다
    expect(resultDelaySec(1)).toBe(0.5);
    expect(resultDelaySec(8)).toBeCloseTo(0.72, 5);
  });

  it('새 라운드(2라운드부터)·다음 차수·마지막 차수', () => {
    const select = (round: number) => ({ type: 'WORD_SELECT_STARTED', payload: { round, remainingMs: 20_000 } });
    expect(wordTempCues(select(2), room(), room({ round: 2 }))).toEqual([{ cue: 'temp.round' }]);
    expect(wordTempCues(select(1), room(), room())).toEqual([]);
    expect(wordTempCues(select(2), room({ round: 2 }), room({ round: 2 }))).toEqual([]);
    const hint = (attempt: number) => ({ type: 'HINT_PHASE_STARTED', payload: { turnNo: 1, attempt, remainingMs: 90_000 } });
    const result = (attempt: number) => room({ phase: 'ATTEMPT_RESULT', attempt });
    expect(wordTempCues(hint(1), room({ phase: 'WORD_SELECT' }), room())).toEqual([]);
    expect(wordTempCues(hint(2), result(1), room({ attempt: 2 }))).toEqual([{ cue: 'temp.attempt', level: 2, gain: 0.8 }]);
    // 기준이 다섯 개 — 5차가 마지막
    expect(wordTempCues(hint(5), result(4), room({ attempt: 5 }))).toEqual([{ cue: 'temp.final' }]);
    expect(wordTempCues(hint(2), room({ attempt: 2 }), room({ attempt: 2 }))).toEqual([]);
  });

  it('남이 답을 냈다 — 아주 작은 "뽁"(내용 없음). 내 것은 보낼 때 이미 울렸다. 무효가 된 내 힌트는 낮은 "봉-봉"', () => {
    const sub = (seat: number) => ({ type: 'GUESS_SUBMITTED', payload: { seat } });
    const before = room({ phase: 'GUESS' });
    expect(wordTempCues(sub(2), before, room({ phase: 'GUESS', guessedSeats: [2] }))).toEqual([{ cue: 'ui.tap', gain: OTHERS_GUESSED_GAIN }]);
    expect(wordTempCues(sub(0), before, room({ phase: 'GUESS', guessedSeats: [0] }))).toEqual([]);
    expect(wordTempCues(sub(2), before, before)).toEqual([]);
    // D-337 — 마지막 답은 조용하다(바로 뒤에 모두의 답이 뒤집히는 "톡" — 같은 순간의 뽁을 합친다)
    const last = room({ phase: 'GUESS', guessSeats: [0, 2, 3], guessedSeats: [0, 2] });
    expect(wordTempCues(sub(3), last, { ...last, guessedSeats: [0, 2, 3] })).toEqual([]);
    const gone = (seat: number) => ({ type: 'HINT_VOID', payload: { seat, text: '짠맛', reason: 'NOT_A_NOUN', count: 0 } });
    expect(wordTempCues(gone(0), room({ setterSeat: 0 }), room({ setterSeat: 0 }))).toEqual([{ cue: 'move.rejected', gain: 0.6 }]);
    expect(wordTempCues(gone(1), room(), room())).toEqual([]);
  });

});

describe('낱말 온도 소리 — D-271', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    audioLog.reset();
    window.localStorage.removeItem('mirboard.sfxMuted');
    vi.stubGlobal('AudioContext', FakeAudioContext);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('둥근 소리(sine·triangle)만, 잡음 없이, 짧고 작게 — 어느 온도에서도', async () => {
    vi.resetModules();
    const sfx = await import('@/features/sound/tableSfx');
    for (const cue of TEMP_CUES) {
      for (const level of [0, 50, 100]) {
        sfx.resetTableSfx();
        expect(sfx.playTableSfx(cue, { level }), cue).toBe(true);
      }
    }
    expect(audioLog.noises).toHaveLength(0);
    for (const t of audioLog.tones) {
      expect(['sine', 'triangle']).toContain(t.type);
      expect(t.stop - 10).toBeLessThan(1.1);
      expect(t.peak).toBeGreaterThan(0);
      expect(t.peak).toBeLessThan(0.3);
    }
  });

  it('D-328 — 기준 통과가 한꺼번에 몰려도 추리자는 "추리 시작"을 듣는다(동시 재생 상한 3)', async () => {
    vi.resetModules();
    const sfx = await import('@/features/sound/tableSfx');
    const { wordTempCues: cuesOf } = await import('./wordTempSfx');
    sfx.resetTableSfx();
    // 다른 소리의 꼬리가 남아 있다(긴 소리 둘) — 여기에 통과음이 얹히면 상한(3)이 찬다
    expect(sfx.playTableSfx('seat.out')).toBe(true);
    expect(sfx.playTableSfx('deck.shuffle')).toBe(true);
    const hint = { text: '갈매기', attempt: 1, status: 'SCORED' as const, temp: 97 };
    // 한 액션의 프레임 넷: HINT_SCORED · HINT_COUNT · HINT_REVEALED · GUESS_PHASE_STARTED (나는 추리자 좌석 0, 기준 70°)
    const s0 = room();
    const s1 = room({ hints: [hint], freshScored: '갈매기' });
    const top = { ...REVEALED, temp: 97 };
    const s2 = room({ hints: [hint], freshScored: '갈매기', revealed: [top] });
    const s3 = room({ hints: [hint], revealed: [top], phase: 'GUESS' });
    const frames: [string, unknown, WordTempRoomState, WordTempRoomState][] = [
      ['HINT_SCORED', { seat: 1, text: '갈매기', temp: 97, count: 1 }, s0, s1],
      ['HINT_COUNT', { count: 1, max: 10 }, s1, s1],
      ['HINT_REVEALED', top, s1, s2],
      ['GUESS_PHASE_STARTED', { attempt: 1, seats: [0, 2, 3], remainingMs: 30_000 }, s2, s3],
    ];
    const played: string[] = [];
    for (const [type, payload, before, after] of frames) {
      for (const { cue, ...opts } of cuesOf({ type, payload }, before, after)) {
        if (sfx.playTableSfx(cue, opts)) played.push(cue);
      }
    }
    // 추리자에게는 끓는 소리를 빼고(통과음 하나), 알림은 상한이 차 있어도 울린다
    expect(played).toEqual(['temp.pass', 'temp.call']);
    // 알림이 아닌 소리는 그대로 상한에 막힌다
    expect(sfx.playTableSfx('temp.scored')).toBe(false);
    expect(sfx.playTableSfx('temp.call', { priority: true })).toBe(false); // 같은 소리의 최소 간격은 알림도 따른다
  });

  it('D-328 — 새 소리의 모양: 통과는 미끄럼 + 다섯 도 위 두 음, 출제자 득점·다음 차수는 차수가 오를수록 높고, 뒤집힘은 화면과 같은 90ms 간격', async () => {
    vi.resetModules();
    const sfx = await import('@/features/sound/tableSfx');
    const tonesOf = (cue: TableCue, opts: { level?: number; count?: number } = {}) => {
      sfx.resetTableSfx();
      audioLog.reset();
      expect(sfx.playTableSfx(cue, opts)).toBe(true);
      return [...audioLog.tones];
    };
    const top = sfx.tempPitch(80);
    const pass = tonesOf('temp.pass', { level: 80 }).map((t) => t.freq);
    expect(pass[0]).toBeCloseTo(392, 2);
    expect(pass).toContain(top);
    expect(pass.some((f) => Math.abs(f - top * 1.5) < 1e-6)).toBe(true);
    const firstOf = (cue: TableCue, level: number) => Math.min(...tonesOf(cue, { level }).map((t) => t.freq));
    expect(firstOf('temp.setter', 5)).toBeGreaterThan(firstOf('temp.setter', 1));
    expect(firstOf('temp.attempt', 4)).toBeGreaterThan(firstOf('temp.attempt', 2));
    const flips = tonesOf('temp.flip', { count: 9 });
    expect(flips).toHaveLength(sfx.FLIP_REPEAT_MAX);
    expect(flips[1].start - flips[0].start).toBeCloseTo(sfx.FLIP_STEP_SEC, 5);
    // CSS 의 줄 간격과 같은 값이다
    expect(sfx.FLIP_STEP_SEC * 1000).toBe(90);
    // 추리 시작은 위로 부르는 두 음
    const call = tonesOf('temp.call').filter((t) => t.freq < 2000).map((t) => t.freq);
    expect(call[1]).toBeGreaterThan(call[0]);
  });

  it('온도가 높을수록 높은 음 — 0° 는 낮게, 100° 는 두 옥타브 위', async () => {
    vi.resetModules();
    const sfx = await import('@/features/sound/tableSfx');
    const pitches = [0, 20, 40, 60, 80, 100].map((t) => sfx.tempPitch(t));
    expect([...pitches].sort((a, b) => a - b)).toEqual(pitches);
    expect(new Set(pitches).size).toBe(pitches.length);
    expect(pitches[5] / pitches[0]).toBeCloseTo(4, 5);
    expect(sfx.tempPitch(undefined)).toBe(sfx.tempPitch(50));
    expect(sfx.tempPitch(999)).toBe(sfx.tempPitch(100));
  });
});
