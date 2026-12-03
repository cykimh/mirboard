import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameTutorial } from './types';

/**
 * D-363 — 튜토리얼은 열 때 받는다(첫 화면 번들에 게임 코드를 싣지 않으려고). 레지스트리는 가짜로 바꿔 받는 순간을 손으로 정한다 —
 * 진짜 로더(동적 import)는 `gameTutorials.test` 가 본다.
 */
const fake = vi.hoisted(() => ({
  loaded: new Map<string, GameTutorial>(),
  load: vi.fn<(id?: string | null) => Promise<GameTutorial | undefined>>(),
}));

vi.mock('./gameTutorials', () => ({
  hasTutorial: (id?: string | null) => !!id && ['DEMO', 'BROKEN'].includes(id.toUpperCase()),
  loadedTutorial: (id?: string | null) => (id ? fake.loaded.get(id.toUpperCase()) : undefined),
  loadTutorial: (id?: string | null) => fake.load(id),
}));

import { LazyTutorialDialog } from './LazyTutorialDialog';

const DEMO: GameTutorial = {
  steps: [{ title: '데모 첫 단계', body: <p>하나</p> }],
  description: '데모 게임 규칙 안내',
  seenKey: 'test.tutorial.demo.seen',
};

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 진짜 로더처럼 받으면 기억한다. */
function loadsDemo() {
  const d = deferred<GameTutorial | undefined>();
  fake.load.mockImplementation(() =>
    d.promise.then((t) => {
      if (t) fake.loaded.set('DEMO', t);
      return t;
    }),
  );
  return d;
}

describe('LazyTutorialDialog', () => {
  beforeEach(() => {
    fake.loaded.clear();
    fake.load.mockReset();
    localStorage.clear();
  });

  it('열면 받는 동안 "불러오는 중"을 보이고, 받으면 튜토리얼 첫 단계를 보인다', async () => {
    const d = loadsDemo();
    render(<LazyTutorialDialog gameId="DEMO" open onClose={() => {}} />);

    expect(within(screen.getByRole('dialog')).getByText('불러오는 중…')).toBeInTheDocument();
    expect(fake.load).toHaveBeenCalledWith('DEMO');

    await act(async () => d.resolve(DEMO));
    expect(screen.getByRole('heading', { name: '데모 첫 단계' })).toBeInTheDocument();
    expect(screen.queryByText('불러오는 중…')).toBeNull();
  });

  it('사용자가 닫으면 받은 튜토리얼의 seenKey 를 기록하고 onClose 를 부른다', async () => {
    fake.loaded.set('DEMO', DEMO);
    const onClose = vi.fn();
    render(<LazyTutorialDialog gameId="demo" open onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: '시작하기' }));
    expect(localStorage.getItem(DEMO.seenKey)).toBe('1');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('이미 받은 튜토리얼이면 "불러오는 중" 없이 바로 그리고 다시 받지 않는다(대기실 미리 받기)', () => {
    fake.loaded.set('DEMO', DEMO);
    render(<LazyTutorialDialog gameId="DEMO" open onClose={() => {}} />);

    expect(screen.getByRole('heading', { name: '데모 첫 단계' })).toBeInTheDocument();
    expect(screen.queryByText('불러오는 중…')).toBeNull();
    expect(fake.load).not.toHaveBeenCalled();
  });

  it('부모가 닫으면(게임 시작 등) 기록하지 않는다', () => {
    fake.loaded.set('DEMO', DEMO);
    const onClose = vi.fn();
    const { rerender } = render(<LazyTutorialDialog gameId="DEMO" open onClose={onClose} />);
    rerender(<LazyTutorialDialog gameId="DEMO" open={false} onClose={onClose} />);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(DEMO.seenKey)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('닫혀 있으면 받지 않는다 — 미리 받기는 부르는 쪽이 따로 한다', () => {
    render(<LazyTutorialDialog gameId="DEMO" open={false} onClose={() => {}} />);
    expect(fake.load).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('못 받으면 안내하고, 닫으면 기록 없이 onClose — 다시 열면 다시 받는다', async () => {
    const first = deferred<GameTutorial | undefined>();
    fake.load.mockReturnValueOnce(first.promise);
    const onClose = vi.fn();
    const { rerender } = render(<LazyTutorialDialog gameId="BROKEN" open onClose={onClose} />);

    await act(async () => first.reject(new Error('chunk 404')));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/게임 방법을 불러오지 못했어요/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(localStorage.length).toBe(0);

    rerender(<LazyTutorialDialog gameId="BROKEN" open={false} onClose={onClose} />);
    const d = loadsDemo();
    rerender(<LazyTutorialDialog gameId="BROKEN" open onClose={onClose} />);
    expect(fake.load).toHaveBeenCalledTimes(2);
    expect(screen.getByText('불러오는 중…')).toBeInTheDocument();
    await act(async () => d.resolve(DEMO));
    // 가짜 로더는 받은 값을 DEMO 칸에 기억하므로 BROKEN 은 받은 값(약속의 결과)으로 그린다.
    expect(screen.getByRole('heading', { name: '데모 첫 단계' })).toBeInTheDocument();
  });

  it('튜토리얼이 없는 게임·모르는 게임이면 아무것도 그리지 않고 받지도 않는다', () => {
    const { rerender } = render(<LazyTutorialDialog gameId="NEW_GAME" open onClose={() => {}} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<LazyTutorialDialog gameId={null} open onClose={() => {}} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fake.load).not.toHaveBeenCalled();
  });
});
