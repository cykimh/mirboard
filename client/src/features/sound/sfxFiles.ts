import { soundSrc } from '@/api/sounds';
import { COMMON_SOUND_PREFIX, gameSoundPrefix, sfxSlotKey, soundKeyPrefix } from './soundSlots';
import { getAudioCtx, sfxOut } from './useSfx';
import { clipVersionsStale, loadClipVersions, peekClipVersions } from './clipVersions';

/**
 * D-372 — 운영자가 올린 효과음 파일로 합성음을 덮어쓰는 **한 곳**. 효과음을 내는 공용 경로(`tableSfx.playTableSfx`, `useSfx` 의 합성 함수)가
 * 소리 id 로 {@link playSfxFile} 을 먼저 부르고, 울렸으면 합성을 건너뛴다. 게임마다 따로 분기하지 않는다 — 어느 게임의 칸인지는 방 화면이
 * 알려 준 지금 게임({@link setSfxGame})과 키 접두어로 고른다(지금 게임 칸 → 공용 칸).
 *
 * 파일 목록(키 → 버전)은 음성과 같은 `/sounds` 목록·캐시(`clipVersions`)를 쓴다. 파일은 미리 받아 Web Audio 버퍼로 풀어 둔다 — 효과음은
 * 그 순간 울려야 해서, 아직 풀리지 않았으면 이번에는 합성음으로 넘어가고 뒤에서 받는다. 음량(gain)·지연(delaySec)은 합성음과 같은 뜻이고
 * 출구도 같은 압축기(`sfxOut`)다. 음소거는 부르는 쪽이 이미 본다(여기서도 한 번 더 보지 않는다 — 관리 화면 미리 듣기가 따로 있다).
 */

/** 올린 파일의 기본 크기(합성음은 꼭대기 0.1~0.3 이지만 파일은 보통 꽉 찬 크기라 낮춘다 — 압축기가 겹침을 누른다). */
export const SFX_FILE_VOLUME = 0.7;

let gamePrefix: string | null = null;
/** 재생 주소(버전 포함) → 풀어 둔 버퍼. */
const buffers = new Map<string, AudioBuffer>();
/** 받는 중이거나 실패한 주소 — 같은 주소를 거듭 받지 않는다(실패는 목록이 바뀌면 주소가 바뀌어 다시 받는다). */
const requested = new Set<string>();

/** 지금 방의 게임(카탈로그 id). 방을 나가면 null. 그 게임·공용 칸의 파일을 미리 받는다. */
export function setSfxGame(gameId: string | null): void {
  gamePrefix = gameId ? gameSoundPrefix(gameId) : null;
  // Web Audio 가 없는 환경(테스트·낡은 브라우저)은 받아도 쓸 데가 없다.
  if (!gamePrefix || !getAudioCtx()) return;
  void loadClipVersions(clipVersionsStale()).then(warm);
}

/** 소리 id → 찾아볼 키(지금 게임 칸 → 공용 칸). */
function candidates(id: string): string[] {
  const keys = gamePrefix ? [sfxSlotKey(gamePrefix, id)] : [];
  keys.push(sfxSlotKey(COMMON_SOUND_PREFIX, id));
  return keys;
}

function warm(versions: Record<string, number>): void {
  const ctx = getAudioCtx();
  if (!ctx) return;
  for (const [key, version] of Object.entries(versions)) {
    const prefix = soundKeyPrefix(key);
    if (!key.includes('.sfx.')) continue;
    if (prefix === gamePrefix || prefix === COMMON_SOUND_PREFIX) fetchBuffer(ctx, key, version);
  }
}

function fetchBuffer(ctx: AudioContext, key: string, version: number): void {
  const src = soundSrc(key, version);
  if (buffers.has(src) || requested.has(src)) return;
  requested.add(src);
  fetch(src)
    .then((res) => {
      if (!res.ok) throw new Error(String(res.status));
      return res.arrayBuffer();
    })
    .then(
      (data) =>
        new Promise<AudioBuffer>((resolve, reject) => {
          // 낡은 사파리는 promise 를 돌려주지 않는다 — 콜백 꼴로 부른다.
          const p = ctx.decodeAudioData(data, resolve, reject);
          if (p && typeof p.then === 'function') p.then(resolve, reject);
        }),
    )
    .then((buf) => {
      buffers.set(src, buf);
    })
    .catch(() => {
      // 못 받음·못 풂 — 합성음 그대로. 같은 버전은 다시 받지 않는다.
    });
}

/**
 * 소리 id 의 올린 파일을 울린다. 울렸으면 그 길이(초, 지연 제외), 아니면 null — 부르는 쪽이 합성음을 낸다.
 * 올린 파일이 있는데 아직 풀리지 않았으면 null 을 돌려주고 뒤에서 받는다.
 */
export function playSfxFile(id: string, opts: { gain?: number; delaySec?: number } = {}): number | null {
  const versions = peekClipVersions();
  if (!versions) return null;
  for (const key of candidates(id)) {
    const version = versions[key];
    if (version === undefined) continue;
    const ctx = getAudioCtx();
    if (!ctx) return null;
    const buf = buffers.get(soundSrc(key, version));
    if (!buf) {
      fetchBuffer(ctx, key, version);
      return null;
    }
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (ctx.state !== 'running') return null;
      const at = ctx.currentTime + Math.max(0, opts.delaySec ?? 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = SFX_FILE_VOLUME * (opts.gain ?? 1);
      src.connect(gain).connect(sfxOut(ctx));
      src.start(at);
      return buf.duration;
    } catch {
      return null;
    }
  }
  return null;
}

/** 테스트 전용 — 게임·버퍼 기억을 지운다. */
export function resetSfxFilesForTest(): void {
  gamePrefix = null;
  buffers.clear();
  requested.clear();
}
