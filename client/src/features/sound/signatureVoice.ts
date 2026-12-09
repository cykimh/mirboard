import { useEffect } from 'react';
import { create } from 'zustand';
import { voicesApi, voiceSrc } from '@/api/voices';
import { playVoice, type VoiceKey } from './voiceClips';

/**
 * D-388 — 시그니처 사운드 재생 한 곳. 게임마다 따로 만들지 말 것.
 *
 * - **좌석 표**: 방 화면(`RoomPage`)이 {@link useSignatureSeats} 로 지금 방의 좌석 → userId·봇 좌석·내 userId 를 등록하고, 앉은 사람이
 *   바뀌거나 판이 시작되면 그 사람들의 시그니처 사운드 버전을 한 번 물어(`GET /api/voices`) `<audio>` 를 미리 받아 둔다 — 순간에는 바로 재생된다.
 * - **순간**: 게임 sink 가 공개 이벤트를 적용한 뒤 게임 폴더의 `*Signature.ts`(순간 → 주인공 좌석) 결과를 {@link playSignatureMoments}
 *   로 넘긴다. 공용 코드는 게임 폴더를 모른다(`sharedBoundary.test`).
 * - **한 번만**: 순간 id(`방:순번:종류`)를 모듈 기록에 적고 같은 id 는 다시 내지 않는다 — resync·다시 그리기·다시 마운트에도. 같은 사람의
 *   시그니처 사운드는 {@link SAME_USER_GAP_MS} 안에 다시 내지 않는다(1등 완성 직후 판 끝 1위 등).
 * - **듣는 쪽**: 효과음 끄기(`mirboard.sfxMuted`)면 전부 꺼진다. "다른 사람 시그니처 사운드"(`mirboard.voice.others`, 기본 켬)가 꺼져 있거나 시그니처 사운드가
 *   없거나 재생이 실패하면 지금 그대로 — `fallbackKey` 가 있으면 기본 음성(`playVoice`), 없으면 무음.
 */

/** 효과음 끄기(`useSfx`·`voiceClips` 와 같은 키) — 시그니처 사운드도 따른다. */
const MUTE_KEY = 'mirboard.sfxMuted';
/** "다른 사람 시그니처 사운드" — '0' 이면 끔(기본 켬). 이 브라우저에만. */
export const OTHERS_VOICE_KEY = 'mirboard.voice.others';
const VOLUME = 0.9;
/** 같은 사람의 시그니처 사운드를 다시 내지 않는 간격. */
export const SAME_USER_GAP_MS = 4000;
/** 순간 기록을 들고 있는 시간 — 같은 방의 순번은 다시 오지 않으니 넉넉하면 된다. */
const MOMENT_MEMORY_MS = 30 * 60 * 1000;
const MOMENT_MEMORY_MAX = 400;

/**
 * 판 끝 1위의 시그니처 사운드 — `MATCH_ENDED` 를 받은 때부터 이만큼 뒤. 결과 카드와 승패음(`matchOutcomeCue`)은 판 끝 붙잡기 상한(D-336
 * `END_HOLD_MAX_MS` 2초) 안에 뜨고 이김 소리는 약 1초라, 그 뒤에 겹치지 않게 낸다.
 */
export const END_SIGNATURE_DELAY_MS = 2000 + 1100;

/** sink 가 받는 공개 이벤트 꼴(순간 id 에 순번·이벤트 id 를 쓴다). */
export interface MomentEnvelope {
  type: string;
  seq?: number;
  eventId?: string;
  payload: unknown;
}

/** 게임 sink 가 넘기는 순간 하나. */
export interface SignatureMoment {
  /** 같은 순간을 가르는 id — 다시 그려도 같은 값(보통 `순번:종류`). 방 id 는 이 모듈이 앞에 붙인다. */
  id: string;
  /** 주인공 좌석(들) — 여럿이면 시그니처 사운드가 있는 첫 사람(팀 승리·정답 여럿). */
  seats: readonly number[];
  /** 좌석보다 먼저 볼 userId(티츄 MVP 처럼 서버가 사람으로 준 경우). */
  userIds?: readonly number[];
  /** 시그니처 사운드가 없거나 못 낼 때의 기본 음성(D-265 키). 없으면 무음. */
  fallbackKey?: VoiceKey;
  /** 기본 음성은 주인공이 나일 때만(얏추 — 남의 굴림엔 기본 음성이 없었다). */
  fallbackOnlyMine?: boolean;
  /** 이만큼 뒤에(연출 박자에 맞춘다). */
  delayMs?: number;
}

interface SeatTable {
  roomId: string;
  playerIds: readonly number[];
  botSeats: readonly number[];
  myUserId: number | null;
}

let table: SeatTable | null = null;
/** userId → 버전(없으면 null). 물어본 적 없으면 키가 없다. */
const versions = new Map<number, number | null>();
const audios = new Map<string, HTMLAudioElement>();
const played = new Map<string, number>();
const lastByUser = new Map<number, number>();

function isMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function readOthersEnabled(): boolean {
  try {
    return window.localStorage.getItem(OTHERS_VOICE_KEY) !== '0';
  } catch {
    return true;
  }
}

interface OthersVoiceState {
  enabled: boolean;
  toggle: () => void;
}

/** 메뉴 "다른 사람 시그니처 사운드"(공용 `GameMenu`). 이 브라우저에만 기억한다. */
export const useOthersVoiceStore = create<OthersVoiceState>((set, get) => ({
  enabled: readOthersEnabled(),
  toggle() {
    const enabled = !get().enabled;
    try {
      window.localStorage.setItem(OTHERS_VOICE_KEY, enabled ? '1' : '0');
    } catch {
      // 저장소를 못 쓰면 이 탭에서만.
    }
    set({ enabled });
  },
}));

function audioFor(userId: number, version: number): HTMLAudioElement | null {
  const src = voiceSrc(userId, version);
  const cached = audios.get(src);
  if (cached) return cached;
  try {
    const audio = new Audio(src);
    audio.preload = 'auto';
    audio.volume = VOLUME;
    audios.set(src, audio);
    return audio;
  } catch {
    return null;
  }
}

/** 방 화면이 등록한다(값이 같으면 아무것도 하지 않는다). null 이면 방을 떠난 것. */
export function setSignatureSeats(next: SeatTable | null): void {
  table = next;
}

/**
 * 이 사람들의 시그니처 사운드 버전을 묻고 `<audio>` 를 미리 받아 둔다. 실패하면 조용히 — 그 판은 기본 음성으로 간다.
 */
export async function preloadSignatures(token: string, userIds: readonly number[]): Promise<void> {
  const ids = [...new Set(userIds.filter((id) => Number.isFinite(id) && id > 0))];
  if (ids.length === 0) return;
  let got: Record<number, number>;
  try {
    got = await voicesApi.versions(token, ids);
  } catch {
    return;
  }
  for (const id of ids) {
    const version = got[id] ?? null;
    versions.set(id, version);
    if (version !== null) audioFor(id, version);
  }
}

/** 내 시그니처 사운드가 바뀌었을 때(녹음·지우기) — 다음 판을 기다리지 않고 기억을 고친다. */
export function noteSignatureVersion(userId: number, version: number | null): void {
  versions.set(userId, version);
  if (version !== null) audioFor(userId, version);
}

/** 이 사람의 시그니처 사운드 버전(없거나 아직 모르면 null). */
export function signatureVersionOf(userId: number): number | null {
  return versions.get(userId) ?? null;
}

/**
 * 방 화면 한 곳에서 부른다 — 좌석 표를 등록하고, 앉은 사람이 바뀌거나 `phase`(대기 → 게임 중)가 바뀌면 그 사람들의 시그니처 사운드를 미리 받는다.
 */
export function useSignatureSeats(
  seats: { roomId: string; playerIds: readonly number[]; botSeats: readonly number[]; myUserId: number | null } | null,
  token: string | null,
  phase: string | null,
): void {
  const roomId = seats?.roomId ?? null;
  const playersKey = seats ? seats.playerIds.join(',') : '';
  const botsKey = seats ? seats.botSeats.join(',') : '';
  const myUserId = seats?.myUserId ?? null;
  useEffect(() => {
    if (!roomId) {
      setSignatureSeats(null);
      return;
    }
    const playerIds = playersKey ? playersKey.split(',').map(Number) : [];
    const botSeats = botsKey ? botsKey.split(',').map(Number) : [];
    setSignatureSeats({ roomId, playerIds, botSeats, myUserId });
    if (token) {
      const humans = playerIds.filter((_, seat) => !botSeats.includes(seat));
      void preloadSignatures(token, humans);
    }
  }, [roomId, playersKey, botsKey, myUserId, token, phase]);
  useEffect(() => () => setSignatureSeats(null), []);
}

function remember(id: string, now: number): boolean {
  const at = played.get(id);
  if (at !== undefined && now - at < MOMENT_MEMORY_MS) return false;
  played.set(id, now);
  if (played.size > MOMENT_MEMORY_MAX) {
    for (const [key, t] of played) {
      if (now - t >= MOMENT_MEMORY_MS || played.size > MOMENT_MEMORY_MAX) played.delete(key);
      if (played.size <= MOMENT_MEMORY_MAX / 2) break;
    }
  }
  return true;
}

export interface PlaySignatureOptions {
  /** 이 순간의 id — 같은 id 는 한 번만(모듈 기록). */
  id: string;
  fallbackKey?: VoiceKey;
  fallbackOnlyMine?: boolean;
  delayMs?: number;
}

/**
 * 주인공(들) 중 시그니처 사운드가 있는 첫 사람의 시그니처 사운드를 모두에게 — 없거나 못 내면 기본 음성(있으면), 그것도 없으면 무음. 어떤 실패도 던지지 않는다.
 * 보통은 {@link playSignatureMoments} 로 부른다(좌석 → userId 를 좌석 표로 푼다).
 */
export function playSignature(userIds: readonly number[], options: PlaySignatureOptions): void {
  const now = Date.now();
  if (!remember(options.id, now)) return;
  if (isMuted()) return;
  const me = table?.myUserId ?? null;
  const othersOn = useOthersVoiceStore.getState().enabled;
  const candidate = userIds.find((id) => {
    if (signatureVersionOf(id) === null) return false;
    return id === me || othersOn;
  });
  const fallback = () => {
    if (!options.fallbackKey) return;
    if (options.fallbackOnlyMine && (me === null || userIds[0] !== me)) return;
    playVoice(options.fallbackKey);
  };
  if (candidate === undefined) {
    if (options.delayMs && options.delayMs > 0) window.setTimeout(fallback, options.delayMs);
    else fallback();
    return;
  }
  const last = lastByUser.get(candidate);
  // 방금 이 사람의 시그니처 사운드가 나왔다 — 같은 소리를 겹쳐 내지 않는다(기본 음성도 내지 않는다).
  if (last !== undefined && now - last < SAME_USER_GAP_MS) return;
  lastByUser.set(candidate, now);
  const version = signatureVersionOf(candidate) as number;
  const run = () => {
    if (isMuted()) return;
    const audio = audioFor(candidate, version);
    if (!audio) {
      fallback();
      return;
    }
    try {
      audio.currentTime = 0;
    } catch {
      // 아직 메타데이터 전 — 처음부터 재생된다.
    }
    let started: Promise<void> | undefined;
    try {
      started = audio.play();
    } catch (e) {
      started = Promise.reject(e);
    }
    Promise.resolve(started).catch((e: unknown) => {
      // 사용자 동작 전이라 브라우저가 막았으면 조용히 넘어간다(기본 음성도 같이 막힌다). 그 밖(지워졌거나 못 읽음)은 기본 음성으로 — 한 번
      // 실패한 요소는 다시 재생해도 바로 실패하니 버리고 이 사람의 시그니처 사운드는 다음 미리 받기까지 없는 것으로 친다.
      if ((e as { name?: string } | null)?.name === 'NotAllowedError') return;
      audios.delete(voiceSrc(candidate, version));
      versions.set(candidate, null);
      fallback();
    });
  };
  if (options.delayMs && options.delayMs > 0) window.setTimeout(run, options.delayMs);
  else run();
}

/** 게임 sink 의 순간들 — 좌석 → userId 를 방 화면이 등록한 좌석 표로 풀어(봇 좌석 제외) {@link playSignature} 로 낸다. */
export function playSignatureMoments(moments: readonly SignatureMoment[]): void {
  if (moments.length === 0) return;
  const t = table;
  for (const m of moments) {
    const fromSeats = t
      ? m.seats
          .filter((seat) => seat >= 0 && !t.botSeats.includes(seat))
          .map((seat) => t.playerIds[seat])
          .filter((id): id is number => typeof id === 'number')
      : [];
    const userIds = [...new Set([...(m.userIds ?? []), ...fromSeats])];
    playSignature(userIds, {
      id: `${t?.roomId ?? '-'}:${m.id}`,
      fallbackKey: m.fallbackKey,
      fallbackOnlyMine: m.fallbackOnlyMine,
      delayMs: m.delayMs,
    });
  }
}

/** 이벤트에서 순간 id — 공개 순번(없으면 이벤트 id) + 종류. 다시 받아도(같은 순번) 같은 값. */
export function momentId(envelope: { seq?: number; eventId?: string }, kind: string): string {
  // 서버 이벤트는 늘 eventId 가 있다. 둘 다 없으면(손으로 만든 이벤트) 가를 수 없으니 겹치지 않는 id — 한 번만 규칙을 걸지 않는다.
  const key = envelope.seq ?? envelope.eventId ?? `anon${++anonymous}`;
  return `${key}:${kind}`;
}
let anonymous = 0;

/** 순위 표에서 1위 좌석(빠진·탈주 좌석 제외) — 게임별 판 끝 순간이 같이 쓴다. */
export function firstPlaceSeats<T extends { seat: number; rank: number }>(
  rows: readonly T[] | null | undefined,
  excluded?: (row: T) => boolean,
): number[] {
  return (rows ?? []).filter((r) => r.rank === 1 && !excluded?.(r)).map((r) => r.seat);
}

/** 판 끝 1위 순간 하나(1위가 없으면 빈 목록). 비김·혼자 판은 부르는 쪽이 거른다. */
export function matchWinnerMoment(
  envelope: { seq?: number; eventId?: string },
  seats: readonly number[],
  userIds?: readonly number[],
): SignatureMoment[] {
  if (seats.length === 0 && (!userIds || userIds.length === 0)) return [];
  return [{ id: momentId(envelope, 'end'), seats, userIds, delayMs: END_SIGNATURE_DELAY_MS }];
}

/** 테스트 전용 — 좌석 표·버전·기록을 지운다. */
export function resetSignatureVoiceForTest(): void {
  table = null;
  versions.clear();
  audios.clear();
  played.clear();
  lastByUser.clear();
  useOthersVoiceStore.setState({ enabled: readOthersEnabled() });
}
