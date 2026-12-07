import { fireEvent, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { RELOAD_FLAG_PREFIX } from '@/lib/lazyWithReload';
import { boardLazy } from './gameTables';

/**
 * D-360 — `boardLazy` 는 게임판 조각의 지연 로딩·"못 받으면 한 번 새로고침"·오류 경계를 한 번에 감싼다. 경계가 지연 로딩 바로 위라서
 * 게임판의 렌더 오류도, 조각을 두 번째에도 받지 못한 오류도 대체 화면으로 받는다(앱 전체가 흰 화면이 되지 않는다).
 */

type BoardProps = { label: string; onExit?: () => void; spectator?: boolean; roomFinished?: boolean };

let consoleError: MockInstance;

beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  sessionStorage.clear();
});

afterEach(() => {
  consoleError.mockRestore();
  sessionStorage.clear();
});

const inSuspense = (node: JSX.Element) => <Suspense fallback={<p>불러오는 중</p>}>{node}</Suspense>;

describe('boardLazy (D-360)', () => {
  it('조각을 받아 게임판에 props 를 그대로 넘긴다', async () => {
    function Board({ label }: BoardProps) {
      return <p>{label}</p>;
    }
    const Lazy = boardLazy('test-ok', () => Promise.resolve({ Board }), (m) => m.Board);
    render(inSuspense(<Lazy label="게임판 A" onExit={vi.fn()} />));
    expect(await screen.findByText('게임판 A')).toBeInTheDocument();
  });

  it('게임판이 렌더 중에 던지면 대체 화면 — [나가기]는 게임판이 받은 onExit 를 부른다', async () => {
    function Board(_: BoardProps): never {
      throw new Error('예상 밖 payload');
    }
    const Lazy = boardLazy('test-throw', () => Promise.resolve({ Board }), (m) => m.Board);
    const onExit = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(inSuspense(<Lazy label="x" onExit={onExit} />));

    expect(await screen.findByText('게임판을 그리지 못했어요')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '나가기' }));
    expect(onExit).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('게임 중(관전 아님·끝나지 않은 판)의 [나가기]는 탈주 확인을 거친다 — 거절하면 onExit 를 부르지 않는다', async () => {
    function Board(_: BoardProps): never {
      throw new Error('예상 밖 payload');
    }
    const Lazy = boardLazy('test-exit-confirm', () => Promise.resolve({ Board }), (m) => m.Board);
    const onExit = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(inSuspense(<Lazy label="x" onExit={onExit} spectator={false} roomFinished={false} />));

    fireEvent.click(await screen.findByRole('button', { name: '나가기' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toContain('탈주');
    expect(onExit).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: '나가기' }));
    expect(onExit).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it.each([
    ['관전', { spectator: true }],
    ['끝난 판', { roomFinished: true }],
  ])('%s에서는 [나가기]가 묻지 않고 바로 나간다', async (_, extra) => {
    function Board(_: BoardProps): never {
      throw new Error('예상 밖 payload');
    }
    const Lazy = boardLazy('test-exit-free', () => Promise.resolve({ Board }), (m) => m.Board);
    const onExit = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(inSuspense(<Lazy label="x" onExit={onExit} {...extra} />));

    fireEvent.click(await screen.findByRole('button', { name: '나가기' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(onExit).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('조각을 두 번째에도 받지 못하면(새로고침 표시가 이미 있다) 던진 오류를 대체 화면으로 받는다', async () => {
    sessionStorage.setItem(RELOAD_FLAG_PREFIX + 'test-chunk', '1');
    const load = vi.fn(() => Promise.reject(new Error('Failed to fetch dynamically imported module')));
    const Lazy = boardLazy('test-chunk', load, (m: { Board: (p: BoardProps) => JSX.Element }) => m.Board);
    render(inSuspense(<Lazy label="x" onExit={vi.fn()} />));

    expect(await screen.findByText('게임판을 그리지 못했어요')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('받지 못한 조각은 [다시 불러오기]에서 새로 받는다 — 이번에 받으면 게임판이 뜬다', async () => {
    sessionStorage.setItem(RELOAD_FLAG_PREFIX + 'test-retry', '1');
    function Board({ label }: BoardProps) {
      return <p>{label}</p>;
    }
    const load = vi
      .fn<() => Promise<{ Board: typeof Board }>>()
      .mockRejectedValueOnce(new Error('네트워크'))
      .mockResolvedValue({ Board });
    const Lazy = boardLazy('test-retry', load, (m) => m.Board);
    render(inSuspense(<Lazy label="다시 받은 게임판" onExit={vi.fn()} />));

    fireEvent.click(await screen.findByRole('button', { name: '다시 불러오기' }));
    expect(await screen.findByText('다시 받은 게임판')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('받지 못한 조각은 게임판이 내려간 뒤 다시 붙을 때도 새로 받는다 — 나갔다 다시 들어오면 게임판이 뜬다', async () => {
    sessionStorage.setItem(RELOAD_FLAG_PREFIX + 'test-remount', '1');
    function Board({ label }: BoardProps) {
      return <p>{label}</p>;
    }
    const load = vi
      .fn<() => Promise<{ Board: typeof Board }>>()
      .mockRejectedValueOnce(new Error('네트워크'))
      .mockResolvedValue({ Board });
    const Lazy = boardLazy('test-remount', load, (m) => m.Board);
    const first = render(inSuspense(<Lazy label="x" roomFinished onExit={vi.fn()} />));
    expect(await screen.findByText('게임판을 그리지 못했어요')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
    first.unmount();

    render(inSuspense(<Lazy label="다시 들어온 게임판" onExit={vi.fn()} />));
    expect(await screen.findByText('다시 들어온 게임판')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
