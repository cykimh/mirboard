import { soundsApi } from '@/api/sounds';

/**
 * D-265·D-372 — 올라와 있는 소리 파일 목록(키 → 버전) 캐시. 음성(`voiceClips`)과 효과음 칸(`sfxFiles`)이 같은 공개 `/sounds` 목록 하나를
 * 나눠 쓴다(따로 받지 않는다). 오래 열어 둔 화면도 바뀐 파일을 따라가게 {@link CLIP_REFRESH_MS} 가 지나면 다음 재생 때 뒤에서 다시 받는다.
 */
export const CLIP_REFRESH_MS = 5 * 60 * 1000;

let versions: Record<string, number> | null = null;
let loadedAt = 0;
let loading: Promise<Record<string, number>> | null = null;

/**
 * 목록을 받는다. 한 번 받으면 기억하고, `force` 면 다시 받는다(관리 화면에서 올리거나 지운 뒤).
 * 실패하면 빈 목록(또는 전에 받은 목록) — 기본 소리로 넘어가고 다음에 다시 시도한다.
 */
export function loadClipVersions(force = false): Promise<Record<string, number>> {
  if (!force && versions) return Promise.resolve(versions);
  if (!force && loading) return loading;
  const request: Promise<Record<string, number>> = soundsApi
    .versions()
    .then((v) => {
      versions = v;
      loadedAt = Date.now();
      return v;
    })
    .catch(() => versions ?? {})
    .finally(() => {
      if (loading === request) loading = null;
    });
  loading = request;
  return request;
}

/**
 * 지금 기억하는 목록을 기다리지 않고 돌려준다(효과음은 그 순간 울려야 해서 받기를 기다릴 수 없다). 아직 한 번도 받지 않았으면 null 이고
 * 받기를 시작하지 않는다(받기는 방 화면의 `setSfxGame`·음성 재생이 시작한다). 오래됐으면 뒤에서 다시 받는다.
 */
export function peekClipVersions(): Record<string, number> | null {
  if (versions !== null && Date.now() - loadedAt > CLIP_REFRESH_MS) void loadClipVersions(true);
  return versions;
}

/** 목록을 받은 지 오래됐는지(받은 적 없으면 true). */
export function clipVersionsStale(): boolean {
  return versions === null || Date.now() - loadedAt > CLIP_REFRESH_MS;
}

/** 테스트 전용. */
export function resetClipVersionsForTest(): void {
  versions = null;
  loadedAt = 0;
  loading = null;
}
