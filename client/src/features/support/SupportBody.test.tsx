import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/components/toast/toastStore';
import { SUPPORT_DESKTOP_QUERY, SUPPORT_THANKS, SupportBody } from './SupportBody';
import { SupportDialog } from './SupportDialog';
import { KAKAOPAY_SUPPORT_URL } from './supportLink';
import { SUPPORT_SNOOZE_KEY, SUPPORT_SNOOZE_MS } from './supportPrompt';

/** PC(마우스) 또는 휴대폰을 흉내 낸다 — jsdom 에는 `matchMedia` 가 없다(없으면 휴대폰으로 본다). */
function installPointer(desktop: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    value: vi.fn((query: string) => ({ matches: desktop && query === SUPPORT_DESKTOP_QUERY, media: query })),
    configurable: true,
  });
}

afterEach(() => {
  delete (window as { matchMedia?: unknown }).matchMedia;
  useToastStore.getState().clear();
});

describe('SupportBody — 후원 창 본문 (D-368)', () => {
  it('휴대폰 — QR 없이 [카카오페이로 보내기]가 새 창 링크로 맨 위에, 누르면 고맙다는 토스트', () => {
    installPointer(false);
    render(<SupportBody />);

    const send = screen.getByRole('link', { name: '카카오페이로 보내기' });
    expect(send).toHaveAttribute('href', KAKAOPAY_SUPPORT_URL);
    expect(send).toHaveAttribute('target', '_blank');
    expect(send).toHaveAttribute('rel', 'noopener noreferrer');
    // 주된 행동(강조 버튼 꼴)이고 본문 맨 위
    expect(send).toHaveClass('ui-btn');
    expect(send).toHaveAttribute('data-variant', 'pop');
    expect(screen.getByTestId('support-body').firstElementChild).toBe(send);
    expect(screen.queryByRole('img', { name: /QR/ })).toBeNull();
    expect(screen.getAllByRole('link')).toHaveLength(1);

    fireEvent.click(send);
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([SUPPORT_THANKS]);
  });

  it('matchMedia 가 없으면 휴대폰으로 본다', () => {
    render(<SupportBody />);
    expect(screen.getByRole('link', { name: '카카오페이로 보내기' })).toBeInTheDocument();
    expect(screen.getByTestId('support-body')).toHaveAttribute('data-device', 'mobile');
  });

  it('PC — 링크로 그린 QR 을 크게(흰 바탕·검은 칸·둘레 빈 칸) 보이고, 링크는 주된 행동이 아니다', () => {
    installPointer(true);
    render(<SupportBody />);

    const qr = screen.getByRole('img', { name: '카카오페이 송금 QR 코드' });
    expect(Number(qr.getAttribute('width'))).toBeGreaterThanOrEqual(200);
    expect(qr.querySelector('rect')).toHaveAttribute('fill', '#ffffff');
    const path = qr.querySelector('path')!;
    expect(path).toHaveAttribute('fill', '#000000');
    // 둘레 4칸은 비어 있다 — 검은 칸은 4칸 안쪽에서 시작해 4칸 안쪽에서 끝난다.
    const side = Number(qr.getAttribute('viewBox')!.split(' ')[3]);
    const xy = [...path.getAttribute('d')!.matchAll(/M(\d+) (\d+)/g)].flatMap((m) => [Number(m[1]), Number(m[2])]);
    expect(Math.min(...xy)).toBe(4);
    expect(Math.max(...xy)).toBe(side - 5);

    expect(screen.getByText('휴대폰 카메라로 찍으면 카카오페이 송금 화면이 열려요')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '카카오페이로 보내기' })).toBeNull();
    // 작은 글자 링크 하나만(버튼 꼴 아님), 누르는 곳 40px
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', KAKAOPAY_SUPPORT_URL);
    expect(links[0]).not.toHaveClass('ui-btn');
    expect(links[0]).toHaveClass('min-h-10');
  });

  it('금액은 문구로만 안내한다', () => {
    render(<SupportBody />);
    expect(screen.getByText(/커피 한 잔 3,000원이면 충분해요/)).toBeInTheDocument();
  });
});

describe('SupportDialog — 열 때 본문을 받고, 열면 14일 숨김 (D-368)', () => {
  beforeEach(() => localStorage.clear());

  it('닫혀 있으면 아무것도 없고 숨김도 남기지 않는다', () => {
    render(<SupportDialog open={false} onClose={() => {}} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(SUPPORT_SNOOZE_KEY)).toBeNull();
  });

  it('열면 제목·문구는 바로, 본문은 받아서 그리고, 대기실 카드를 14일 숨긴다', async () => {
    const before = Date.now();
    render(<SupportDialog open onClose={() => {}} />);
    const dialog = screen.getByRole('dialog', { name: '커피 한 잔 보태기' });
    expect(dialog).toHaveTextContent('광고 없이 운영해요. 서버비에 커피 한 잔 보태 주실래요?');
    expect(await screen.findByRole('link', { name: '카카오페이로 보내기' })).toBeInTheDocument();
    // 받은 뒤에도 같은 창이다(창이 다시 그려지지 않는다).
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(dialog.textContent).not.toContain('기부');
    expect(Number(localStorage.getItem(SUPPORT_SNOOZE_KEY))).toBeGreaterThanOrEqual(before + SUPPORT_SNOOZE_MS);
  });

  it('휴대폰 폭에서는 아래에 붙는 시트 꼴(이 창의 className 만)', () => {
    render(<SupportDialog open onClose={() => {}} />);
    expect(screen.getByTestId('support-dialog')).toHaveClass(
      'app-shell',
      'max-sm:bottom-0',
      'max-sm:top-auto',
      'max-sm:translate-y-0',
    );
  });

  it('닫기(×)를 누르면 onClose', async () => {
    const onClose = vi.fn();
    render(<SupportDialog open onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
