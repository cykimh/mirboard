import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { HintView, PublicAttempt, Revealed } from '@/types/wordtemp';
import { HintBoard, wrongSummary } from './HintBoard';

const H = (text: string, attempt: number, temp: number): HintView => ({ text, attempt, status: 'SCORED', temp });
const FLOORS = [60, 65, 70, 75, 80];

function board(over: Partial<React.ComponentProps<typeof HintBoard>> = {}) {
  const props: React.ComponentProps<typeof HintBoard> = {
    phase: 'HINT',
    attempt: 1,
    floors: FLOORS,
    hints: [],
    revealed: [],
    maxHints: 10,
    setterName: '나래',
    freshText: null,
    freshSeq: 0,
    ...over,
  };
  const view = render(<HintBoard {...props} />);
  return { ...view, again: (more: Partial<React.ComponentProps<typeof HintBoard>>) => view.rerender(<HintBoard {...props} {...more} />) };
}

describe('HintBoard (D-327)', () => {
  it('지난 차수의 머리 줄에 그 차수의 오답·패스 수 — 가려진 답은 ···', () => {
    const revealed: Revealed[] = [{ attempt: 1, text: '여름', temp: 58, floor: 60, floorMet: false }];
    const attempts: PublicAttempt[] = [
      {
        attempt: 1,
        setterGain: 0,
        guessGain: 0,
        guesses: [
          { seat: 0, text: '당근', pass: false, correct: false, masked: false },
          { seat: 2, text: '배추', pass: false, correct: false, masked: false },
          { seat: 3, text: '···', pass: false, correct: false, masked: true },
          { seat: 4, text: null, pass: true, correct: false, masked: false },
        ],
      },
    ];
    const { container } = board({ attempt: 2, hints: [H('여름', 1, 58)], revealed, attempts });
    const head = container.querySelector('[data-attempt="1"] .wt-round-head') as HTMLElement;
    expect(head.querySelector('.wt-round-wrong')).toHaveTextContent('오답: 당근, 배추, ··· · 패스 1');
    // 지금 차수에는 아직 결과가 없다
    expect(container.querySelector('[data-attempt="2"] .wt-round-wrong')).toBeNull();
  });

  it('오답 요약 — 오답·패스가 없으면 줄이 없다', () => {
    expect(wrongSummary(undefined)).toBeNull();
    expect(wrongSummary({ attempt: 1, setterGain: 1, guessGain: 0, guesses: [] })).toBeNull();
    expect(
      wrongSummary({ attempt: 1, setterGain: 0, guessGain: 0, guesses: [{ seat: 0, text: null, pass: true, correct: false, masked: false }] }),
    ).toBe('패스 1');
  });

  it('방금 채점된 줄은 freshSeq 가 바뀔 때만 다시 붙는다 — 다른 판 변화(공개·결과)에는 같은 줄이 남아 연출이 다시 돌지 않는다', () => {
    const hints = [H('여름', 1, 58), H('갈매기', 1, 71)];
    const { container, again } = board({ hints, freshText: '갈매기', freshSeq: 4 });
    const row = () => [...container.querySelectorAll('.wt-hint')].find((li) => li.textContent?.includes('갈매기'))!;
    const first = row();
    expect(first).toHaveClass('wt-hint-fresh');
    expect(first.querySelector('.wt-gauge-fresh')).not.toBeNull();
    // 차수 공개(HINT_REVEALED) — 같은 열쇠라 같은 줄(다시 붙지 않는다)
    again({ hints, freshText: '갈매기', freshSeq: 4, revealed: [{ attempt: 1, text: '갈매기', temp: 71, floor: 60, floorMet: true }] });
    expect(row()).toBe(first);
    expect(screen.getByText('통과')).toBeInTheDocument();
    // 결과 공개 — 스토어가 freshText 를 지운다: 연출이 없는 줄
    again({ hints, freshText: null, freshSeq: 4, phase: 'ATTEMPT_RESULT' });
    expect(row()).not.toHaveClass('wt-hint-fresh');
    expect(container.querySelector('.wt-gauge-fresh')).toBeNull();
  });
});
