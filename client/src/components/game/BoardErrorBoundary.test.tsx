import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { BoardErrorBoundary } from './BoardErrorBoundary';

/**
 * D-360 — 게임판 하나가 렌더 오류를 내도 앱 전체가 흰 화면이 되지 않게, 게임판 바로 위에서 받아 대체 화면을 그린다. [다시 불러오기]는
 * 안쪽을 새로 붙이고(소켓 훅의 reset·resync 가 다시 돈다), [나가기]는 게임판이 받은 명시적 나가기를 부른다.
 */

let consoleError: MockInstance;

beforeEach(() => {
  // React 는 경계가 받은 오류도 콘솔에 다시 찍는다 — 테스트 출력을 덮지 않게 막는다.
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

function Boom(): never {
  throw new Error('예상 밖 payload');
}

describe('BoardErrorBoundary (D-360)', () => {
  it('오류가 없으면 게임판을 그대로 그린다', () => {
    render(
      <BoardErrorBoundary onExit={vi.fn()}>
        <p>게임판</p>
      </BoardErrorBoundary>,
    );
    expect(screen.getByText('게임판')).toBeInTheDocument();
    expect(screen.queryByText('게임판을 그리지 못했어요')).not.toBeInTheDocument();
  });

  it('게임판이 렌더 중에 던지면 대체 화면을 그리고 오류를 콘솔에 남긴다', () => {
    render(
      <BoardErrorBoundary onExit={vi.fn()}>
        <Boom />
      </BoardErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('게임판을 그리지 못했어요');
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '나가기' })).toBeInTheDocument();
    expect(consoleError).toHaveBeenCalledWith('[게임판 오류]', expect.any(Error), expect.anything());
  });

  it('[나가기]는 onExit 를 부른다', () => {
    const onExit = vi.fn();
    render(
      <BoardErrorBoundary onExit={onExit}>
        <Boom />
      </BoardErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: '나가기' }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('exitConfirm 이 있으면 [나가기]는 확인을 거친다 — 거절하면 onExit 를 부르지 않고, 수락하면 부른다', () => {
    const onExit = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(
      <BoardErrorBoundary onExit={onExit} exitConfirm="게임 중에 나가면 탈주로 처리돼요. 나갈까요?">
        <Boom />
      </BoardErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: '나가기' }));
    expect(confirm).toHaveBeenCalledWith('게임 중에 나가면 탈주로 처리돼요. 나갈까요?');
    expect(onExit).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: '나가기' }));
    expect(onExit).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('exitConfirm 이 없으면 묻지 않는다', () => {
    const onExit = vi.fn();
    const confirm = vi.spyOn(window, 'confirm');
    render(
      <BoardErrorBoundary onExit={onExit}>
        <Boom />
      </BoardErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: '나가기' }));
    expect(confirm).not.toHaveBeenCalled();
    expect(onExit).toHaveBeenCalledTimes(1);
    confirm.mockRestore();
  });

  it('onExit 가 없으면 [나가기]를 그리지 않는다', () => {
    render(
      <BoardErrorBoundary>
        <Boom />
      </BoardErrorBoundary>,
    );
    expect(screen.queryByRole('button', { name: '나가기' })).not.toBeInTheDocument();
  });

  it('[다시 불러오기]는 안쪽을 새로 붙인다 — 이번에는 그려지면 게임판으로 돌아간다', () => {
    let fail = true;
    const mounts = vi.fn();
    function Flaky() {
      mounts();
      if (fail) throw new Error('한 번만');
      return <p>다시 그린 게임판</p>;
    }
    const onRetry = vi.fn(() => {
      fail = false;
    });
    render(
      <BoardErrorBoundary onExit={vi.fn()} onRetry={onRetry}>
        <Flaky />
      </BoardErrorBoundary>,
    );
    expect(screen.getByText('게임판을 그리지 못했어요')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByText('다시 그린 게임판')).toBeInTheDocument();
    expect(screen.queryByText('게임판을 그리지 못했어요')).not.toBeInTheDocument();
  });

  it('다시 불러와도 또 던지면 대체 화면에 머문다', () => {
    render(
      <BoardErrorBoundary onExit={vi.fn()}>
        <Boom />
      </BoardErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    expect(screen.getByRole('alert')).toHaveTextContent('게임판을 그리지 못했어요');
  });
});
