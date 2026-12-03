import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PublicAttempt } from '@/types/wordtemp';
import {
  AUTO_SUBMIT_NOTE,
  GuessPanel,
  SetterPanel,
  TurnEndPanel,
  WordPicker,
  guessWarning,
  turnScoreLine,
} from './WordTempPanels';
import { guessPointsOf } from './wordTempMath';
import { mine } from './wordTempTestFixtures';

const NAMES: Record<number, string> = { 0: '가람', 1: '나래', 2: '다온', 3: '라온' };
const nameOf = (seat: number) => NAMES[seat] ?? `#${seat}`;

function setter(over: Partial<React.ComponentProps<typeof SetterPanel>> = {}) {
  return render(
    <SetterPanel
      answer="바다"
      attempt={1}
      floor={60}
      hintCount={1}
      maxHints={10}
      scoring={false}
      hinting
      busy={false}
      onHint={() => true}
      onEnd={() => {}}
      {...over}
    />,
  );
}

/** 끝난 차수 — 맞힌 사람이 있으면 서버처럼 guessGain 을 싣는다(정답 점수 × 1라운드, D-367). */
const miss = (attempt: number, setterGain: number, guesses: PublicAttempt['guesses'] = []): PublicAttempt => ({
  attempt,
  setterGain,
  guessGain: guesses.some((g) => g.correct) ? guessPointsOf(attempt) : 0,
  guesses,
});

describe('낱말 온도 칸들 (D-327)', () => {
  it('낱말 고르기 — 후보마다 뜻풀이 한 줄(없으면 줄 없음)', () => {
    render(<WordPicker round={1} candidates={mine().candidates} chosen={-1} busy={false} onPick={vi.fn()} />);
    const sea = screen.getByRole('button', { name: /바다/ });
    expect(within(sea).getByText('소금물이 넓게 고여 있는 곳')).toHaveClass('wt-cand-gloss');
    expect(screen.getByRole('button', { name: /김밥/ }).querySelector('.wt-cand-gloss')).toBeNull();
  });

  it('출제자 — 채점 중에는 입력란이 켜져 있고 버튼만 꺼진다. 다 냈거나 기준을 넘기면 입력란도 꺼진다', () => {
    const { unmount } = setter({ scoring: true });
    expect(screen.getByRole('textbox', { name: '힌트 낱말' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '힌트 내기' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '그만 내기' })).toBeDisabled();
    unmount();
    const full = setter({ hintCount: 10 });
    expect(screen.getByRole('textbox', { name: '힌트 낱말' })).toBeDisabled();
    full.unmount();
    setter({ passed: true });
    expect(screen.getByRole('textbox', { name: '힌트 낱말' })).toBeDisabled();
  });

  it('출제자 — 정답 옆 (i) 를 누르면 뜻풀이가 펼쳐진다(뜻풀이가 없으면 단추도 없다)', () => {
    const { unmount } = setter({ gloss: '소금물이 넓게 고여 있는 곳' });
    const toggle = screen.getByRole('button', { name: '바다 뜻풀이' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('소금물이 넓게 고여 있는 곳')).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('소금물이 넓게 고여 있는 곳')).toBeInTheDocument();
    unmount();
    setter({ gloss: '' });
    expect(screen.queryByRole('button', { name: '바다 뜻풀이' })).not.toBeInTheDocument();
  });

  it('출제자 — 추리 단계 문구: 마지막 차수(5/5)는 "다음 차수"가 아니라 정답이 공개된다고 말한다', () => {
    const { unmount } = setter({ hinting: false, attempt: 2, attemptTotal: 5 });
    expect(screen.getByRole('status')).toHaveTextContent('지금은 추리 차례예요. 힌트는 다음 차수에 다시 낼 수 있어요.');
    unmount();
    setter({ hinting: false, attempt: 5, attemptTotal: 5, passed: true });
    expect(screen.getByRole('status')).toHaveTextContent('마지막 차수예요 — 아무도 못 맞히면 정답이 공개돼요.');
    expect(screen.getByRole('status')).not.toHaveTextContent('다음 차수');
  });

  it('출제자 — 아직 힌트가 없으면 "하나도 안 내면 차례가 끝난다"고 알린다(주인 결정 D2)', () => {
    const { unmount } = setter({ hintCount: 0 });
    expect(screen.getByText('힌트를 하나도 내지 않고 시간이 끝나면 이 차례가 바로 끝나요(정답 공개).')).toBeInTheDocument();
    unmount();
    setter({ hintCount: 2 });
    expect(screen.queryByText(/하나도 내지 않고/)).not.toBeInTheDocument();
  });

  it('추리 — 공개 힌트와 같은 답·앞 차수 오답에는 주의를 띄우고 버튼은 켜 둔다. 자동 제출 안내가 보인다', () => {
    render(
      <GuessPanel
        attempt={2}
        myGuess={null}
        busy={false}
        hintWords={['갈매기', '파도']}
        wrongWords={['항구']}
        autoSubmitAt={Date.now() + 20_000}
        onGuess={() => true}
      />,
    );
    const input = screen.getByRole('textbox', { name: '정답 낱말' });
    const why = screen.getByRole('status');
    expect(why).toHaveTextContent(AUTO_SUBMIT_NOTE);
    fireEvent.change(input, { target: { value: '갈매기' } });
    expect(why).toHaveTextContent('이미 나온 힌트예요 — 정답이 될 수 없어요');
    expect(screen.getByRole('button', { name: '답 내기' })).toBeEnabled();
    fireEvent.change(input, { target: { value: '항구' } });
    expect(why).toHaveTextContent('앞 차수에서 틀린 답이에요');
    fireEvent.change(input, { target: { value: '바다' } });
    expect(why).toHaveTextContent(AUTO_SUBMIT_NOTE);
    expect(guessWarning('바다', ['갈매기'], ['항구'])).toBeNull();
  });

  it('차례 끝 — 맞힌 사람, 또는 출제자가 얻은 점수와 차수', () => {
    const reveal = { answer: '바다', hints: [] };
    const solved = [
      miss(1, 1),
      miss(2, 0, [
        { seat: 2, text: '바다', pass: false, correct: true, masked: false },
        { seat: 3, text: '바다', pass: false, correct: true, masked: false },
      ]),
    ];
    const { unmount } = render(<TurnEndPanel reveal={reveal} reason="SOLVED" setterName="가람" attempts={solved} nameOf={nameOf} next="" />);
    // D-367 — 맞힌 사람의 점수는 그 차수의 guessGain(2차 4점), 몇 차에 맞혔는지와 같이
    expect(screen.getByText('다온 · 라온 정답! +4점씩(2차) · 출제자 가람 +1점(1차)')).toBeInTheDocument();
    unmount();
    render(
      <TurnEndPanel
        reveal={reveal}
        reason="ALL_ATTEMPTS"
        setterName="가람"
        attempts={[miss(1, 1), miss(2, 0), miss(3, 3), miss(4, 0), miss(5, 5)]}
        nameOf={nameOf}
        next=""
      />,
    );
    expect(screen.getByText('출제자 가람 +9점(1·3·5차)')).toBeInTheDocument();
    expect(turnScoreLine([miss(1, 0)], '가람', nameOf)).toBe('이번 차례에는 아무도 점수를 얻지 못했어요');
    expect(turnScoreLine([], '가람', nameOf)).toBeNull();
  });

  it('차례 끝 — 힌트 없이 끝난 차례(NO_HINTS)는 그 까닭을 말한다', () => {
    render(<TurnEndPanel reveal={{ answer: '바다', hints: [] }} reason="NO_HINTS" setterName="가람" attempts={[]} nameOf={nameOf} next="" />);
    expect(screen.getByText('힌트가 없어 차례가 끝났어요.')).toBeInTheDocument();
    expect(screen.getByText('바다')).toBeInTheDocument();
  });
});
