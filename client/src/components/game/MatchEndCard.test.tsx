/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 테스트에서만 쓰는 Node 모듈(styles/cssSources 와 같은 이유).
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GameEndedNote, MatchEndCard } from './MatchEndCard';
import { GAME_END_SHEET_VAR } from './matchEndSheet';

// 리터럴 `new URL('…', import.meta.url)` 은 Vite 가 자산 주소로 바꾼다 — 인자로 받아 넘긴다.
const read = (relative: string) =>
  (readFileSync as unknown as (p: URL, enc: string) => string)(new URL(relative, import.meta.url), 'utf-8');

describe('MatchEndCard (D-375)', () => {
  it('공용 틀·제목·끝난 까닭·안쪽 순서: 손잡이 → 그림 → 제목 → 까닭 → 안쪽 → 버튼 → after', () => {
    const { container } = render(
      <MatchEndCard
        className="xx-end"
        titleClassName="xx-end-title"
        art={<i data-testid="art" />}
        title="이겼어요!"
        reason="다섯 줄"
        onBackToRoom={vi.fn()}
        onExit={vi.fn()}
        after={<p data-testid="after" />}
      >
        <ol data-testid="rows" />
      </MatchEndCard>,
    );
    const card = screen.getByRole('region', { name: '판 결과' });
    expect(card.className.split(' ')).toEqual(['game-end', 'xx-end']);
    const title = screen.getByRole('heading', { name: '이겼어요!' });
    expect(title.className.split(' ')).toEqual(['game-end-title', 'xx-end-title']);
    expect(screen.getByText('다섯 줄')).toHaveClass('game-end-reason');
    const order = [...card.children].map((el) => el.getAttribute('data-testid') ?? el.className);
    expect(order).toEqual(['game-end-grip', 'art', 'game-end-title xx-end-title', 'game-end-reason', 'rows', 'game-end-actions', 'after']);
    expect(container.querySelectorAll('.game-end-actions button')).toHaveLength(2);
  });

  it('[대기실로]가 주 버튼, 옆의 [나가기]는 보조', () => {
    const back = vi.fn();
    const exit = vi.fn();
    render(<MatchEndCard title="졌어요" onBackToRoom={back} onExit={exit} />);
    const backBtn = screen.getByRole('button', { name: '대기실로' });
    const exitBtn = screen.getByRole('button', { name: '나가기' });
    expect(backBtn.className.split(' ')).toEqual(['game-btn', 'game-btn-primary']);
    expect(exitBtn.className.split(' ')).toEqual(['game-btn']);
    fireEvent.click(backBtn);
    fireEvent.click(exitBtn);
    expect(back).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('[대기실로]가 없으면 [나가기]가 주 버튼 — 문구는 늘 "나가기"', () => {
    render(<MatchEndCard title="1위!" onExit={vi.fn()} />);
    expect(screen.getByRole('button', { name: '나가기' })).toHaveClass('game-btn-primary');
    expect(screen.queryByRole('button', { name: '메인으로' })).toBeNull();
  });

  it('버튼이 하나도 없으면 버튼 줄이 없고, 까닭이 없으면 까닭 줄도 없다', () => {
    const { container } = render(<MatchEndCard title="판이 끝났어요" reason={false} />);
    expect(container.querySelector('.game-end-actions')).toBeNull();
    expect(container.querySelector('.game-end-reason')).toBeNull();
  });

  it('게임 버튼(extraActions)은 공용 버튼 뒤에 붙는다', () => {
    render(<MatchEndCard title="이겼어요!" onExit={vi.fn()} extraActions={<button className="game-btn">수 번호 보기</button>} />);
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(names).toEqual(['결과 접기', '나가기', '수 번호 보기']);
  });
});

describe('MatchEndCard — 아래 시트 접기·펼치기 (D-384)', () => {
  const renderCard = () =>
    render(
      <MatchEndCard
        className="xx-end"
        art={<i data-testid="art" />}
        title="1위!"
        reason="다섯 줄"
        onBackToRoom={vi.fn()}
        onExit={vi.fn()}
        extraActions={<button className="game-btn">수 번호 보기</button>}
        after={<p data-testid="after" />}
      >
        <ol data-testid="rows" />
      </MatchEndCard>,
    );

  it('처음엔 펼쳐져 있고, 손잡이를 누르면 제목 + 버튼만 남는다 — 다시 누르면 펼친다', () => {
    renderCard();
    const card = screen.getByRole('region', { name: '판 결과' });
    const grip = screen.getByRole('button', { name: '결과 접기' });
    expect(grip).toHaveAttribute('aria-expanded', 'true');
    expect(card).not.toHaveClass('game-end-folded');

    fireEvent.click(grip);
    expect(card).toHaveClass('game-end', 'game-end-folded', 'xx-end');
    expect(grip).toHaveAttribute('aria-expanded', 'false');
    expect(grip).toHaveAccessibleName('결과 펼치기');
    for (const id of ['art', 'rows', 'after']) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByText('다섯 줄')).toBeNull();
    expect(screen.getByRole('heading', { name: '1위!' })).toBeInTheDocument();
    const actions = within(card).getAllByRole('button').map((b) => b.textContent);
    expect(actions).toEqual(['', '대기실로', '나가기', '수 번호 보기']);

    fireEvent.click(screen.getByRole('button', { name: '결과 펼치기' }));
    expect(card).not.toHaveClass('game-end-folded');
    for (const id of ['art', 'rows', 'after']) expect(screen.getByTestId(id)).toBeInTheDocument();
  });

  it('접어도 [대기실로]·[나가기]는 그대로 눌린다', () => {
    const back = vi.fn();
    render(<MatchEndCard title="졌어요" onBackToRoom={back} onExit={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '결과 접기' }));
    fireEvent.click(screen.getByRole('button', { name: '대기실로' }));
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('시트 높이를 <html> 의 --game-end-sheet-h 로 알리고, 사라지면 지운다(레이팅 카드가 그 위에 쌓인다)', () => {
    const root = document.documentElement;
    const { unmount } = render(<MatchEndCard title="이겼어요!" onExit={vi.fn()} />);
    // jsdom 은 레이아웃이 없어 높이가 0 이다 — 값이 쓰였는지만 본다.
    expect(root.style.getPropertyValue(GAME_END_SHEET_VAR)).toBe('0px');
    unmount();
    expect(root.style.getPropertyValue(GAME_END_SHEET_VAR)).toBe('');
  });

  it('게임이 넘긴 cardRef 도 시트 요소를 받는다', () => {
    const ref = { current: null as HTMLElement | null };
    render(<MatchEndCard title="이겼어요!" cardRef={ref} />);
    expect(ref.current).toBe(screen.getByRole('region', { name: '판 결과' }));
  });

  it('GameEndedNote 도 같은 시트 — 높이를 알린다(접기 손잡이는 없다)', () => {
    const root = document.documentElement;
    const { unmount } = render(<GameEndedNote onExit={vi.fn()} />);
    expect(root.style.getPropertyValue(GAME_END_SHEET_VAR)).toBe('0px');
    expect(screen.queryByRole('button', { name: '결과 접기' })).toBeNull();
    unmount();
    expect(root.style.getPropertyValue(GAME_END_SHEET_VAR)).toBe('');
  });
});

describe('GameEndedNote (D-375)', () => {
  it('결과 없이 끝난 방 — 같은 틀에 안내 한 줄 + [나가기](주 버튼)', () => {
    const exit = vi.fn();
    render(<GameEndedNote className="xx-end" onExit={exit} />);
    const note = screen.getByRole('region', { name: '게임 종료' });
    expect(note.className.split(' ')).toEqual(['game-end', 'game-end-note', 'xx-end']);
    expect(screen.getByText('게임이 종료되었습니다.')).toHaveClass('game-end-reason');
    const btn = screen.getByRole('button', { name: '나가기' });
    expect(btn).toHaveClass('game-btn', 'game-btn-primary');
    fireEvent.click(btn);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('onExit 이 없으면 버튼이 없다', () => {
    render(<GameEndedNote />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

/** 열한 게임의 판 끝 결과 카드 원문 — 모두 공용 틀을 쓰고, 틀·버튼을 따로 만들지 않는다. */
const MATCH_ENDS: Record<string, string> = {
  TICHU: '../../features/tichu/MatchEndedPanel.tsx',
  SKULL_KING: '../../features/skullking/SkullScorePanels.tsx',
  ONE_CARD: '../../features/onecard/OneCardMatchEnd.tsx',
  YACHT: '../../features/yacht/YachtMatchEnd.tsx',
  OMOK: '../../features/omok/OmokMatchEnd.tsx',
  CLOUD_ROUTE: '../../features/cloudroute/CloudRouteTable.tsx',
  ARTILLERY: '../../features/artillery/ArtilleryMatchEnd.tsx',
  DAMBADUK: '../../features/dambaduk/DambadukMatchEnd.tsx',
  STAR_SQUARE: '../../features/starsquare/StarSquareMatchEnd.tsx',
  WORD_TEMP: '../../features/wordtemp/WordTempMatchEnd.tsx',
  YUT_MADANG: '../../features/yutmadang/YutMadangMatchEnd.tsx',
};

describe.each(Object.entries(MATCH_ENDS))('%s 판 끝 결과 카드 — 공용 MatchEndCard (D-375)', (_game, path) => {
  const src = read(path);

  it('MatchEndCard 로 그린다', () => {
    expect(src).toMatch(/from ['"]@\/components\/game\/MatchEndCard['"]/);
    expect(src).toMatch(/<MatchEndCard\b/);
  });

  it('제목은 공용 표(matchEndTitle)로 정한다', () => {
    expect(src).toContain('matchEndTitle');
  });

  it('[대기실로]·[나가기] 버튼을 따로 만들지 않는다', () => {
    expect(src).not.toMatch(/MATCH_END_BACK|MATCH_END_EXIT/);
    // 같은 파일의 "게임이 종료되었습니다" 안내(결과 없는 강제 종료)는 결과 카드가 아니다 — 카드 원문만 본다.
    const card = src.slice(src.indexOf('<MatchEndCard'), src.lastIndexOf('</MatchEndCard>'));
    expect(card).not.toMatch(/>\s*(대기실로|나가기|메인으로)\s*</);
  });
});


/** 결과 없이 끝난 방의 안내 — 오목은 결과 카드(MatchEndCard "판이 끝났어요"), 나머지는 GameEndedNote. 게임마다 따로 그리지 않는다. */
const TABLES: Record<string, string> = {
  TICHU: '../../features/tichu/GameTable.tsx',
  SKULL_KING: '../../features/skullking/SkullKingTable.tsx',
  ONE_CARD: '../../features/onecard/OneCardTable.tsx',
  YACHT: '../../features/yacht/YachtTable.tsx',
  CLOUD_ROUTE: '../../features/cloudroute/CloudRouteTable.tsx',
  ARTILLERY: '../../features/artillery/ArtilleryTable.tsx',
  DAMBADUK: '../../features/dambaduk/DambadukTable.tsx',
  STAR_SQUARE: '../../features/starsquare/StarSquareTable.tsx',
  WORD_TEMP: '../../features/wordtemp/WordTempTable.tsx',
  YUT_MADANG: '../../features/yutmadang/YutMadangTable.tsx',
};

describe.each(Object.entries(TABLES))('%s 결과 없이 끝난 방 안내 — 공용 GameEndedNote (D-375)', (_game, path) => {
  it('GameEndedNote 를 쓰고 안내 문단을 따로 그리지 않는다', () => {
    const src = read(path);
    expect(src).toMatch(/<GameEndedNote\b/);
    expect(src).not.toMatch(/<p[^>]*>게임이 종료되었습니다/);
  });
});

it('오목 — 결과 없이 끝난 방도 MatchEndCard', () => {
  const src = read('../../features/omok/OmokTable.tsx');
  expect(src).toMatch(/<MatchEndCard[\s\S]*?title="판이 끝났어요"/);
});
