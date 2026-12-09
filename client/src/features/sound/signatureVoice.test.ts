import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { playVoice, versions } = vi.hoisted(() => ({
  playVoice: vi.fn(),
  versions: vi.fn<(token: string, ids: readonly number[]) => Promise<Record<number, number>>>(),
}));
vi.mock('./voiceClips', () => ({ playVoice }));
vi.mock('@/api/voices', () => ({
  voicesApi: { versions },
  voiceSrc: (userId: number, v: number) => `/voices/${userId}?v=${v}`,
}));

import {
  END_SIGNATURE_DELAY_MS,
  OTHERS_VOICE_KEY,
  firstPlaceSeats,
  matchWinnerMoment,
  momentId,
  noteSignatureVersion,
  playSignatureMoments,
  preloadSignatures,
  resetSignatureVoiceForTest,
  setSignatureSeats,
  useOthersVoiceStore,
} from './signatureVoice';

/** 가짜 `<audio>` — 만든 주소와 재생 횟수만 센다. */
const played: string[] = [];
let failNext: string | null = null;
class FakeAudio {
  src: string;
  preload = '';
  volume = 1;
  currentTime = 0;
  constructor(src: string) {
    this.src = src;
  }
  play() {
    if (failNext) {
      const name = failNext;
      failNext = null;
      return Promise.reject(Object.assign(new Error('x'), { name }));
    }
    played.push(this.src);
    return Promise.resolve();
  }
}

const ME = 100;
const OTHER = 101;
const BOT = 900;

beforeEach(() => {
  vi.stubGlobal('Audio', FakeAudio);
  window.localStorage.clear();
  resetSignatureVoiceForTest();
  played.length = 0;
  playVoice.mockClear();
  setSignatureSeats({ roomId: 'r1', playerIds: [ME, OTHER, BOT], botSeats: [2], myUserId: ME });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('시그니처 사운드 재생 (D-388)', () => {
  it('미리 받기는 물은 사람의 버전을 기억하고, 순간에 주인공의 시그니처 사운드를 낸다 — 기본 음성은 내지 않는다', async () => {
    versions.mockResolvedValue({ [OTHER]: 7 });
    await preloadSignatures('t', [ME, OTHER]);
    expect(versions).toHaveBeenCalledWith('t', [ME, OTHER]);

    playSignatureMoments([{ id: '5:called', seats: [1], fallbackKey: 'onecard.call' }]);
    await flush();
    expect(played).toEqual([`/voices/${OTHER}?v=7`]);
    expect(playVoice).not.toHaveBeenCalled();
  });

  it('시그니처 사운드가 없으면 기본 음성, 기본 음성이 없는 순간은 무음, 봇 좌석은 주인공이 아니다', async () => {
    playSignatureMoments([{ id: '1:called', seats: [1], fallbackKey: 'onecard.call' }]);
    playSignatureMoments([{ id: '2:bomb', seats: [1] }]);
    playSignatureMoments([{ id: '3:called', seats: [2], fallbackKey: 'onecard.call' }]);
    await flush();
    expect(played).toEqual([]);
    expect(playVoice.mock.calls).toEqual([['onecard.call'], ['onecard.call']]);
  });

  it('같은 순간은 한 번만 — 다시 받아도(resync·다시 마운트) 울리지 않는다', async () => {
    noteSignatureVersion(OTHER, 3);
    const moment = { id: momentId({ seq: 42 }, 'made'), seats: [1] };
    playSignatureMoments([moment]);
    playSignatureMoments([moment]);
    await flush();
    expect(played).toHaveLength(1);
  });

  it('같은 사람의 시그니처 사운드는 4초 안에 다시 내지 않는다(1등 완성 직후 판 끝 1위)', async () => {
    vi.useFakeTimers();
    noteSignatureVersion(OTHER, 3);
    playSignatureMoments([{ id: '1:first', seats: [1] }]);
    playSignatureMoments([{ id: '2:end', seats: [1] }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(played).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(4_100);
    playSignatureMoments([{ id: '3:first', seats: [1] }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(played).toHaveLength(2);
  });

  it('"다른 사람 시그니처 사운드"를 끄면 남의 시그니처 사운드 대신 기본 음성 — 내 시그니처 사운드는 그대로', async () => {
    noteSignatureVersion(OTHER, 3);
    noteSignatureVersion(ME, 4);
    useOthersVoiceStore.getState().toggle();
    expect(window.localStorage.getItem(OTHERS_VOICE_KEY)).toBe('0');

    playSignatureMoments([{ id: '1:called', seats: [1], fallbackKey: 'onecard.call' }]);
    playSignatureMoments([{ id: '2:called', seats: [0], fallbackKey: 'onecard.call' }]);
    await flush();
    expect(playVoice.mock.calls).toEqual([['onecard.call']]);
    expect(played).toEqual([`/voices/${ME}?v=4`]);
  });

  it('효과음을 끄면 시그니처 사운드도 기본 음성도 없다', async () => {
    window.localStorage.setItem('mirboard.sfxMuted', '1');
    noteSignatureVersion(OTHER, 3);
    playSignatureMoments([{ id: '1:called', seats: [1], fallbackKey: 'onecard.call' }]);
    await flush();
    expect(played).toEqual([]);
    expect(playVoice).not.toHaveBeenCalled();
  });

  it('기본 음성을 주인공이 나일 때만 내는 순간(얏추 남의 굴림)', async () => {
    playSignatureMoments([{ id: '1:made', seats: [1], fallbackKey: 'yacht.made.YACHT', fallbackOnlyMine: true }]);
    playSignatureMoments([{ id: '2:made', seats: [0], fallbackKey: 'yacht.made.YACHT', fallbackOnlyMine: true }]);
    await flush();
    expect(playVoice.mock.calls).toEqual([['yacht.made.YACHT']]);
  });

  it('재생이 실패하면 기본 음성으로, 그 사람은 다음 미리 받기까지 시그니처 사운드가 없는 것으로 친다 — 자동 재생 막힘은 조용히', async () => {
    noteSignatureVersion(OTHER, 3);
    failNext = 'NotSupportedError';
    playSignatureMoments([{ id: '1:called', seats: [1], fallbackKey: 'onecard.call' }]);
    await flush();
    expect(playVoice.mock.calls).toEqual([['onecard.call']]);

    noteSignatureVersion(ME, 4);
    failNext = 'NotAllowedError';
    playSignatureMoments([{ id: '2:called', seats: [0], fallbackKey: 'onecard.call' }]);
    await flush();
    expect(playVoice).toHaveBeenCalledTimes(1);
  });

  it('팀·정답 여럿이면 시그니처 사운드가 있는 첫 사람 하나만', async () => {
    noteSignatureVersion(ME, 4);
    playSignatureMoments([{ id: '1:correct', seats: [1, 0] }]);
    await flush();
    expect(played).toEqual([`/voices/${ME}?v=4`]);
  });

  it('판 끝 1위는 승패음 뒤에 — 1위 좌석·빠진 좌석 거르기', () => {
    expect(firstPlaceSeats([{ seat: 0, rank: 2 }, { seat: 1, rank: 1 }, { seat: 2, rank: 1, out: true }], (r) => !!r.out)).toEqual([1]);
    expect(matchWinnerMoment({ seq: 9 }, [1])).toEqual([{ id: '9:end', seats: [1], userIds: undefined, delayMs: END_SIGNATURE_DELAY_MS }]);
    expect(matchWinnerMoment({ seq: 9 }, [])).toEqual([]);
    expect(END_SIGNATURE_DELAY_MS).toBeGreaterThan(2000);
  });
});
