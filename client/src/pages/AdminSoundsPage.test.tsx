import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminSoundsPage } from './AdminSoundsPage';
import { useAuthStore } from '@/features/auth/authStore';
import { VOICE_CLIPS } from '@/features/sound/voiceClips';
import { SFX_SLOTS } from '@/features/sound/soundSlots';

/**
 * D-265 — 관리 화면: 키마다 상태(올린 파일 / 기본 음성)·듣기·올리기·지우기. 관리자가 아니면 목록을 부르지 않는다.
 * D-372 — 게임별 영역(공용 먼저, 메인 화면 게임 순서)마다 음성·효과음 칸.
 */

const { adminList, upload, remove, isAdmin, playVoice, loadVoiceClips, catalog, playTableSfx } = vi.hoisted(() => ({
  catalog: vi.fn(),
  playTableSfx: vi.fn(),
  adminList: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  isAdmin: vi.fn<() => boolean | null>(),
  playVoice: vi.fn(),
  loadVoiceClips: vi.fn(() => Promise.resolve({})),
}));

vi.mock('@/api/sounds', () => ({
  soundsApi: { adminList, upload, remove },
  soundSrc: (key: string, v: number) => `/sounds/${key}?v=${v}`,
}));
vi.mock('@/api/games', () => ({ gamesApi: { catalog } }));
vi.mock('@/features/sound/tableSfx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/sound/tableSfx')>();
  return { ...actual, playTableSfx };
});

const game = (id: string, displayName: string) => ({ id, displayName, status: 'AVAILABLE' });
const GAMES = [
  game('ONE_CARD', '원카드'),
  game('SKULL_KING', '스컬킹'),
  game('YACHT', '얏추'),
  game('YUT_MADANG', '윷마당'),
  game('OMOK', '오목'),
  game('TICHU', '티츄'),
  game('DAMBADUK', '담바둑'),
  game('NO_SLOTS', '소리 칸 없는 게임'), // 실제 게임은 칸이 생길 수 있어 가짜로
  game('STAR_SQUARE', '별자리 수판'),
  game('WORD_TEMP', '낱말 온도'),
];
vi.mock('@/features/auth/useIsAdmin', () => ({ useIsAdmin: () => isAdmin() }));
vi.mock('@/features/sound/voiceClips', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/sound/voiceClips')>();
  return { ...actual, playVoice, loadVoiceClips };
});

const KEYS = [...VOICE_CLIPS.map((c) => c.key), ...SFX_SLOTS.map((c) => c.key)];

function renderPage() {
  return render(
    <MemoryRouter>
      <AdminSoundsPage />
    </MemoryRouter>,
  );
}

describe('AdminSoundsPage (D-265)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isAdmin.mockReturnValue(true);
    catalog.mockResolvedValue({ games: GAMES });
    adminList.mockResolvedValue({
      keys: KEYS,
      clips: [{ key: 'onecard.call', contentType: 'audio/mpeg', byteSize: 20480, updatedAt: 1731456000000 }],
      maxBytes: 512000,
    });
    upload.mockResolvedValue({ key: 'yacht.made.FULL_HOUSE', contentType: 'audio/mpeg', byteSize: 10, updatedAt: 1 });
    remove.mockResolvedValue(undefined);
    useAuthStore.setState({ token: 'tok', user: { userId: 1, username: '운영자' } as never });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('칸 전부를 한국어 이름으로 보이고, 올린 것과 기본 음성을 구분한다', async () => {
    renderPage();

    const uploaded = await screen.findByTestId('sound-onecard.call');
    await waitFor(() => expect(within(uploaded).getByText('올린 파일')).toBeInTheDocument());
    expect(uploaded).toHaveTextContent('원카드!');
    expect(uploaded).toHaveTextContent('mp3 · 20KB');
    expect(within(uploaded).getByRole('button', { name: '원카드 · 원카드! 지우기' })).toBeInTheDocument();

    const fallback = screen.getByTestId('sound-yacht.made.FULL_HOUSE');
    expect(fallback).toHaveTextContent('풀 하우스');
    expect(within(fallback).getByText('기본 음성')).toBeInTheDocument();
    expect(within(fallback).queryByRole('button', { name: /지우기/ })).toBeNull();

    expect(screen.getAllByRole('listitem')).toHaveLength(KEYS.length);
    expect(adminList).toHaveBeenCalledWith('tok');
  });

  it('듣기는 음소거와 무관하게 그 키를 재생한다', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: '얏추 · 요트 듣기' }));
    expect(playVoice).toHaveBeenCalledWith('yacht.made.YACHT', { force: true });
  });

  it('파일을 고르면 그 키로 올리고 목록·재생 목록을 새로 받는다', async () => {
    renderPage();
    const input = await screen.findByLabelText('얏추 · 풀 하우스 파일');
    const file = new File([new Uint8Array(100)], 'fullhouse.mp3', { type: 'audio/mpeg' });

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(upload).toHaveBeenCalledWith('tok', 'yacht.made.FULL_HOUSE', file));
    await waitFor(() => expect(adminList).toHaveBeenCalledTimes(2));
    expect(loadVoiceClips).toHaveBeenCalledWith(true);
  });

  it('한도보다 큰 파일은 서버에 보내지 않는다', async () => {
    renderPage();
    const input = await screen.findByLabelText('얏추 · 풀 하우스 파일');
    const big = new File([new Uint8Array(512001)], 'big.mp3', { type: 'audio/mpeg' });

    fireEvent.change(input, { target: { files: [big] } });

    await Promise.resolve();
    expect(upload).not.toHaveBeenCalled();
  });

  it('지우기는 확인을 받고 그 키를 지운다', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: '원카드 · 원카드! 지우기' }));

    await waitFor(() => expect(remove).toHaveBeenCalledWith('tok', 'onecard.call'));
    expect(window.confirm).toHaveBeenCalled();
    await waitFor(() => expect(loadVoiceClips).toHaveBeenCalledWith(true));
  });

  it('게임별 영역 — 공용 먼저, 메인 화면 게임 순서, 영역마다 음성·효과음을 나눈다 (D-372)', async () => {
    renderPage();
    await screen.findByRole('heading', { level: 2, name: '얏추' });

    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titles[0]).toBe('공용 (모든 게임)');
    // 가볍게 한 판(얏추·원카드·윷마당) → 머리 쓰는 판 → 팀전 → 미출시(스컬킹).
    expect(titles.indexOf('얏추')).toBeLessThan(titles.indexOf('원카드'));
    expect(titles.indexOf('원카드')).toBeLessThan(titles.indexOf('오목'));
    expect(titles.indexOf('티츄')).toBeLessThan(titles.indexOf('스컬킹'));

    const yacht = screen.getByTestId('sound-section-yacht');
    expect(within(yacht).getByRole('list', { name: '얏추 음성' })).toBeInTheDocument();
    const sfx = within(yacht).getByRole('list', { name: '얏추 효과음' });
    expect(within(sfx).getByTestId('sound-yacht.sfx.roll')).toHaveTextContent('주사위 굴림');

    const common = screen.getByTestId('sound-section-common');
    expect(within(common).queryByRole('list', { name: /음성$/ })).toBeNull();
    expect(within(common).getByTestId('sound-common.sfx.turn')).toHaveTextContent('내 차례 알림');

    // 스컬킹도 칸이 생겼다(D-394). 칸이 없는 게임도 영역은 보인다.
    expect(within(screen.getByTestId('sound-section-skullking')).getByRole('list', { name: '스컬킹 효과음' })).toBeInTheDocument();
    expect(screen.getByTestId('sound-section-noslots')).toHaveTextContent('아직 올릴 소리 칸이 없어요');
  });

  it('빈 효과음 칸 듣기는 기본 합성음, 합성 큐가 아닌 칸은 게임에서만 — 올린 칸은 그 파일', async () => {
    const made: { src: string; play: ReturnType<typeof vi.fn> }[] = [];
    vi.stubGlobal(
      'Audio',
      class {
        volume = 1;
        play = vi.fn(() => Promise.resolve());
        constructor(public src: string) {
          made.push(this);
        }
      },
    );
    adminList.mockResolvedValue({
      keys: KEYS,
      clips: [{ key: 'tichu.sfx.bomb', contentType: 'audio/ogg', byteSize: 4096, updatedAt: 55 }],
      maxBytes: 512000,
    });
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: '윷마당 · 윷 떨어짐 듣기' }));
    await waitFor(() => expect(playTableSfx).toHaveBeenCalledWith('yut.land'));

    expect(screen.getByRole('button', { name: '공용 (모든 게임) · 내 차례 알림 듣기' })).toBeDisabled();

    fireEvent.click(await screen.findByRole('button', { name: '티츄 · 폭탄 듣기' }));
    expect(made.map((a) => a.src)).toEqual(['/sounds/tichu.sfx.bomb?v=55']);
    expect(made[0].play).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('관리자가 아니면 안내만 보이고 목록을 부르지 않는다', () => {
    isAdmin.mockReturnValue(false);
    renderPage();

    expect(screen.getByText('관리자만 볼 수 있어요.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
    expect(adminList).not.toHaveBeenCalled();
  });
});
