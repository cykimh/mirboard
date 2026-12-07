/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 테스트에서만 쓰는 Node 모듈(styles/cssSources 와 같은 이유).
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GameHeaderTitle, SPECTATING_LABEL, SpectatingBadge } from './GameHeaderBadges';

// 리터럴 `new URL('…', import.meta.url)` 은 Vite 가 자산 주소로 바꾼다 — 인자로 받아 넘긴다.
const read = (relative: string) =>
  (readFileSync as unknown as (p: URL, enc: string) => string)(new URL(relative, import.meta.url), 'utf-8');

describe('GameHeaderBadges (D-375)', () => {
  it('게임 이름 배지는 그림 + 공용 배지(gm-badge gm-badge-title)', () => {
    const { container } = render(
      <div>
        <GameHeaderTitle gameId="OMOK" name="오목" />
      </div>,
    );
    const title = screen.getByText('오목');
    expect(title.className.split(' ')).toEqual(['gm-badge', 'gm-badge-title']);
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('관전 표시는 문구 하나("관전 중")', () => {
    render(<SpectatingBadge />);
    expect(SPECTATING_LABEL).toBe('관전 중');
    expect(screen.getByText('관전 중').classList.contains('gm-badge')).toBe(true);
  });
});

/** 열한 게임판의 머리 줄 원문 — `<header className="… gm-header">` 부터 `</header>` 까지. */
const HEADERS: Record<string, string> = {
  TICHU: '../../features/tichu/GameTableHeader.tsx',
  SKULL_KING: '../../features/skullking/SkullKingTable.tsx',
  ONE_CARD: '../../features/onecard/OneCardTable.tsx',
  YACHT: '../../features/yacht/YachtTable.tsx',
  OMOK: '../../features/omok/OmokTable.tsx',
  CLOUD_ROUTE: '../../features/cloudroute/CloudRouteTable.tsx',
  ARTILLERY: '../../features/artillery/ArtilleryTable.tsx',
  DAMBADUK: '../../features/dambaduk/DambadukTable.tsx',
  STAR_SQUARE: '../../features/starsquare/StarSquareTable.tsx',
  WORD_TEMP: '../../features/wordtemp/WordTempTable.tsx',
  YUT_MADANG: '../../features/yutmadang/YutMadangTable.tsx',
};

describe.each(Object.entries(HEADERS))('머리 줄은 공용 배지 — %s (D-375)', (gameId, path) => {
  const source = read(path);
  const header = /<header className="[^"]*\bgm-header\b[^"]*">([\s\S]*?)<\/header>/.exec(source)?.[1] ?? '';

  it('머리 줄이 있다', () => {
    expect(header.length).toBeGreaterThan(0);
  });

  it('게임 이름 배지는 GameHeaderTitle, 관전 표시는 SpectatingBadge', () => {
    expect(header).toContain(`<GameHeaderTitle gameId="${gameId}"`);
    expect(header).toContain('<SpectatingBadge />');
    expect(header).not.toMatch(/관전 모드|👀/);
  });

  it('게임별 배지 클래스(xx-badge)·shadcn 버튼을 쓰지 않는다 — [채팅]·⋮ 도 gm-badge', () => {
    expect(header).not.toMatch(/\b(?!gm-)[a-z]{2}-badge\b/);
    expect(header).not.toMatch(/<Button\b|buttonVariants/);
    expect(header).toContain('triggerClassName="gm-badge"');
    expect(header).toMatch(/<button[^>]*className="gm-badge"/);
  });
});
