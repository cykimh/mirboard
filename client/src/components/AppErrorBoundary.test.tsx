import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { AppErrorBoundary } from './AppErrorBoundary';

/**
 * D-360 — 앱 루트의 얇은 오류 경계. 게임판 경계(`BoardErrorBoundary`) 밖에서 난 렌더 오류(허브·대기실·로그인)도 흰 화면 대신 안내와
 * [새로고침]·[메인으로]를 남긴다. 라우터 밖에 있으므로 이동은 주소를 새로 연다.
 */

let consoleError: MockInstance;

beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

function Boom(): never {
  throw new Error('허브가 던졌다');
}

describe('AppErrorBoundary (D-360)', () => {
  it('오류가 없으면 앱을 그대로 그린다', () => {
    render(
      <AppErrorBoundary>
        <p>허브</p>
      </AppErrorBoundary>,
    );
    expect(screen.getByText('허브')).toBeInTheDocument();
  });

  it('렌더 오류를 받으면 안내와 [새로고침]·[메인으로]를 그린다', () => {
    const reload = vi.fn();
    const goHome = vi.fn();
    render(
      <AppErrorBoundary reload={reload} goHome={goHome}>
        <Boom />
      </AppErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('화면을 그리지 못했어요');
    expect(consoleError).toHaveBeenCalledWith('[화면 오류]', expect.any(Error), expect.anything());

    fireEvent.click(screen.getByRole('button', { name: '새로고침' }));
    expect(reload).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '메인으로' }));
    expect(goHome).toHaveBeenCalledTimes(1);
  });
});
