import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ParticipantCard } from './ParticipantCard';
import type { GameRecord } from '@/api/users';

const RECORD: GameRecord = { gameType: 'ONE_CARD', rating: 1010, tier: 'MISSILE', winCount: 3, loseCount: 2, desertCount: 0 };

function renderCard(props: Partial<Parameters<typeof ParticipantCard>[0]> = {}) {
  render(
    <ul>
      <ParticipantCard userId={7} username="철수" record={RECORD} {...props} />
    </ul>,
  );
  return screen.getByTestId('participant-name');
}

/** D-174 — 대기실 참가자 카드의 계급 아이콘은 이름 왼쪽(게임판 좌석과 같은 자리), 전적은 그 아래. */
describe('ParticipantCard — 계급은 이름 왼쪽 (D-174)', () => {
  it('계급 아이콘이 이름 앞(왼쪽)에 같은 줄로 붙는다', () => {
    const row = renderCard();
    const name = within(row).getByText('철수');
    const icon = row.firstElementChild as Element;
    expect(icon).not.toBe(name);
    expect(icon.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('3승 2패')).toBeInTheDocument();
  });

  it('봇은 이름만', () => {
    expect(renderCard({ bot: true }).children).toHaveLength(1);
  });

  it('첫 판이면 이름만 있고 "첫 판"을 아래에 쓴다', () => {
    const row = renderCard({ record: null });
    expect(row.children).toHaveLength(1);
    expect(screen.getByText('첫 판')).toBeInTheDocument();
  });

  it('D-201 — 최고 점수가 있으면 전적 아래에, 혼자만 해 봤으면 그 줄만', () => {
    renderCard({ record: { ...RECORD, gameType: 'YACHT', bestScore: 245 } });
    expect(screen.getByText('3승 2패')).toBeInTheDocument();
    expect(screen.getByText('최고 245점')).toBeInTheDocument();
  });

  it('D-201 — 0승 0패 + 최고 점수(혼자만 한 요트)면 "첫 판"·승패 없이 최고만', () => {
    renderCard({ record: { ...RECORD, gameType: 'YACHT', winCount: 0, loseCount: 0, bestScore: 199 } });
    expect(screen.getByText('최고 199점')).toBeInTheDocument();
    expect(screen.queryByText('첫 판')).toBeNull();
    expect(screen.queryByText('0승 0패')).toBeNull();
  });
});

/** D-272 — 방장 표시는 이름 아래 배지가 아니라 방장 카드 맨 위 띠다. */
describe('ParticipantCard — 방장 띠 (D-272)', () => {
  it('방장 카드는 맨 위(첫 자식)에 "방장" 띠가 있고 이름은 그 아래다', () => {
    const row = renderCard({ host: true });
    const card = screen.getByRole('listitem', { name: '철수' });
    const strip = screen.getByTestId('host-strip');
    expect(card.firstElementChild).toBe(strip);
    expect(strip).toHaveTextContent('방장');
    expect(strip.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('방장이 아니면 띠가 없다', () => {
    renderCard({ ready: true });
    expect(screen.queryByTestId('host-strip')).toBeNull();
    expect(screen.getByText('준비')).toBeInTheDocument();
  });
});

/** D-290 — 방장 화면의 [✕]: 봇은 "빼기", 사람은 "내보내기". 누르는 곳은 40×40. */
describe('ParticipantCard — 방장의 [✕] (D-290)', () => {
  it('onRemove 가 없으면 버튼이 없다', () => {
    renderCard({});
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('사람 카드는 "{이름} 내보내기", 봇 카드는 "{이름} 빼기" — 누르면 onRemove', () => {
    const onRemove = vi.fn();
    renderCard({ onRemove });
    const kick = screen.getByRole('button', { name: '철수 내보내기' });
    expect(kick).toHaveClass('h-10', 'w-10');
    fireEvent.click(kick);
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('봇 카드는 "빼기"이고, 요청 중이면 잠긴다', () => {
    renderCard({ bot: true, onRemove: vi.fn(), removePending: true });
    expect(screen.getByRole('button', { name: '철수 빼기' })).toBeDisabled();
  });
});

/**
 * D-361 — 앱 화면의 배지는 2px 남색 외곽선(app-pop.css `.ui-badge`)이라 이 카드의 작은 배지가 꼴을 지키려면 색·줄 높이를 따로 정한다.
 * "준비"는 초록 테두리를 남기고(중요도로 — `.ui-badge` 규칙의 명시도가 더 높다), 줄 높이 14px 로 늘어난 테두리 몫을 되돌려 D-272 의
 * 촘촘한 카드 높이를 지킨다.
 */
describe('ParticipantCard — 작은 배지 (D-361)', () => {
  it('"준비"는 초록 테두리를 지키고, "봇"·"준비" 모두 테두리 2px 만큼 줄 높이를 줄인다', () => {
    renderCard({ ready: true });
    expect(screen.getByText('준비')).toHaveClass('!border-emerald-600', 'leading-[14px]');
  });

  it('봇 배지도 같은 높이', () => {
    renderCard({ bot: true });
    expect(screen.getByText('봇')).toHaveClass('leading-[14px]');
  });
});

/**
 * D-362 — 대기실 B2(2단계): 참가자 카드는 스티커(파스텔 바탕 셋 중 하나 — 자리 순서로 돌려 쓴다, 뜻 없는 꾸밈)이고, 봇 얼굴은 이모지가 아니라
 * 선 그림이다. 방장 띠는 카드 밖으로 살짝 나오는 리본이라 카드가 넘침을 자르지 않는다.
 */
describe('ParticipantCard — 스티커 꼴 (D-362)', () => {
  it('tone 을 주면 그 바탕(data-tone)으로, 주지 않으면 흰 카드(data-tone 없음)', () => {
    renderCard({ tone: 2 });
    expect(screen.getByRole('listitem', { name: '철수' })).toHaveAttribute('data-tone', '2');
  });

  it('tone 이 없으면 data-tone 이 없다', () => {
    renderCard({});
    expect(screen.getByRole('listitem', { name: '철수' })).not.toHaveAttribute('data-tone');
  });

  it('봇 얼굴은 이모지가 아니라 선 그림(장식)', () => {
    renderCard({ bot: true });
    const card = screen.getByRole('listitem', { name: '철수' });
    expect(card.textContent).not.toContain('🤖');
    expect(card.querySelector('[data-testid="bot-face"] svg')).not.toBeNull();
  });

  it('방장 리본이 카드 밖으로 나오도록 카드는 넘침을 자르지 않는다', () => {
    renderCard({ host: true });
    expect(screen.getByRole('listitem', { name: '철수' })).not.toHaveClass('overflow-hidden');
  });
});
