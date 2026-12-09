import { describe, expect, it } from 'vitest';
import { wordTempSignatureMoments } from './wordTempSignature';

const revealed = (guesses: { seat: number; correct: boolean; pass?: boolean }[]) => ({
  type: 'GUESSES_REVEALED',
  seq: 25,
  payload: {
    attempt: 2,
    guesses: guesses.map((g) => ({ text: '답', masked: false, pass: false, ...g })),
    setterSeat: 0,
    setterGain: 3,
    guessGain: 4,
    scores: [],
    remainingMs: 8000,
  },
});

describe('낱말 온도 시그니처 사운드 순간 (D-388)', () => {
  it('정답을 맞힌 사람(여럿이면 좌석 순 모두 후보 — 시그니처 사운드가 있는 첫 사람 하나)', () => {
    expect(
      wordTempSignatureMoments(
        revealed([
          { seat: 1, correct: false },
          { seat: 2, correct: true },
          { seat: 3, correct: true },
        ]),
      ),
    ).toEqual([{ id: '25:correct', seats: [2, 3], delayMs: 700 }]);
  });

  it('아무도 못 맞히면 없다', () => {
    expect(wordTempSignatureMoments(revealed([{ seat: 1, correct: false }, { seat: 2, correct: false, pass: true }]))).toEqual([]);
  });

  it('판 끝 1위 — 비기면 없다, 나간 좌석 제외', () => {
    const ended = (draw: boolean) => ({
      type: 'MATCH_ENDED',
      seq: 99,
      payload: {
        result: {
          endReason: 'ROUNDS_DONE',
          draw,
          standings: [
            { seat: 0, rank: 1, total: 20, setterPoints: 8, guessPoints: 12, out: true },
            { seat: 1, rank: 1, total: 20, setterPoints: 6, guessPoints: 14, out: false },
          ],
        },
      },
    });
    expect(wordTempSignatureMoments(ended(false))[0]).toMatchObject({ id: '99:end', seats: [1] });
    expect(wordTempSignatureMoments(ended(true))).toEqual([]);
  });
});
