import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { upload, showToast, noteSignatureVersion } = vi.hoisted(() => ({
  upload: vi.fn(),
  showToast: vi.fn(),
  noteSignatureVersion: vi.fn(),
}));
vi.mock('@/api/voices', () => ({ VOICE_MAX_BYTES: 50 * 1024, voicesApi: { upload }, voiceSrc: () => '' }));
vi.mock('@/components/toast/toastStore', () => ({ showToast }));
vi.mock('@/features/sound/signatureVoice', () => ({ noteSignatureVersion }));

import { SignatureRecorder } from './SignatureRecorder';
import { SignaturePrompt } from './SignaturePrompt';
import { isSignaturePromptPending, markSignaturePromptPending } from './signaturePromptMemory';
import { useAuthStore } from '@/features/auth/authStore';

/** 가짜 녹음기 — start 하면 기록, stop 하면 조각 하나를 내고 onstop. */
class FakeRecorder {
  static isTypeSupported = (m: string) => m === 'audio/webm;codecs=opus';
  state: 'inactive' | 'recording' = 'inactive';
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(_stream: unknown, opts: { mimeType?: string }) {
    this.mimeType = opts.mimeType ?? '';
  }
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob([new Uint8Array(2000)], { type: this.mimeType }) });
    this.onstop?.();
  }
}

const track = { stop: vi.fn() };
const getUserMedia = vi.fn();

beforeEach(() => {
  upload.mockReset();
  showToast.mockReset();
  noteSignatureVersion.mockReset();
  getUserMedia.mockReset();
  getUserMedia.mockResolvedValue({ getTracks: () => [track] });
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
  window.localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('시그니처 사운드 녹음 창 (D-388)', () => {
  it('꾹 눌러 녹음 → 떼면 멈춤 → 저장하면 올리고 버전을 기억한다', async () => {
    upload.mockResolvedValue({ version: 123, contentType: 'audio/webm', byteSize: 2000 });
    const onClose = vi.fn();
    const onSaved = vi.fn();
    render(<SignatureRecorder open token="t" userId={7} onClose={onClose} onSaved={onSaved} />);

    const hold = screen.getByTestId('signature-hold');
    const t0 = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    await act(async () => {
      fireEvent.pointerDown(hold);
    });
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    now.mockReturnValue(t0 + 1200);
    act(() => {
      fireEvent.pointerUp(screen.getByTestId('signature-hold'));
    });
    now.mockRestore();
    expect(track.stop).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledWith('t', expect.any(Blob));
    expect(noteSignatureVersion).toHaveBeenCalledWith(7, 123);
    expect(onSaved).toHaveBeenCalledWith(123);
  });

  it('너무 짧게 톡 누르면 버리고 다시 하라고 한다', async () => {
    render(<SignatureRecorder open token="t" userId={7} onClose={vi.fn()} />);
    await act(async () => {
      fireEvent.pointerDown(screen.getByTestId('signature-hold'));
    });
    act(() => {
      fireEvent.pointerUp(screen.getByTestId('signature-hold'));
    });
    expect(screen.getByRole('status')).toHaveTextContent('꾹 누른 채로 말하고 떼세요.');
    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
  });

  it('마이크 권한을 거부하면 토스트로 알리고 창을 닫는다', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
    const onClose = vi.fn();
    render(<SignatureRecorder open token="t" userId={7} onClose={onClose} />);
    await act(async () => {
      fireEvent.pointerDown(screen.getByTestId('signature-hold'));
    });
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('마이크'), 'error');
    expect(onClose).toHaveBeenCalled();
  });

  it('녹음을 못 하는 브라우저도 토스트로 알리고 조용히 넘어간다', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    const onClose = vi.fn();
    render(<SignatureRecorder open token="t" userId={7} onClose={onClose} />);
    await act(async () => {
      fireEvent.pointerDown(screen.getByTestId('signature-hold'));
    });
    expect(showToast).toHaveBeenCalledWith('이 브라우저에서는 녹음할 수 없어요.', 'error');
    expect(onClose).toHaveBeenCalled();
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});

describe('가입 직후 한 번 뜨는 창 (D-388)', () => {
  it('가입 화면이 적은 계정에만 뜨고, 건너뛰면 다시 뜨지 않는다 — 게스트는 뜨지 않는다', () => {
    useAuthStore.setState({ token: 't', user: { userId: 9, username: '새사람' } });
    markSignaturePromptPending(9);
    const { unmount } = render(<SignaturePrompt />);
    fireEvent.click(screen.getByRole('button', { name: '건너뛰기' }));
    expect(isSignaturePromptPending(9)).toBe(false);
    unmount();
    render(<SignaturePrompt />);
    expect(screen.queryByText('시그니처 사운드 녹음하기')).toBeNull();

    act(() => {
      useAuthStore.setState({ token: 't', user: { userId: 10, username: 'guest-abc', guest: true } });
    });
    markSignaturePromptPending(10);
    render(<SignaturePrompt />);
    expect(screen.queryByRole('button', { name: '건너뛰기' })).toBeNull();
  });
});
