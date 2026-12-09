/**
 * D-388 — 시그니처 사운드. 재생은 공개 `/voices/{userId}`(비-`/api` — `<audio>` 는 Bearer 를 못 싣는다), 누구에게 있는지는
 * `/api/voices?userIds=`(로그인), 올리기·지우기는 본인 `/api/me/voice`, 운영자 목록·지우기는 `/api/admin/voices`.
 * 올리기는 multipart 라 apiRequest(JSON 전용)를 쓰지 않는다.
 */
import { apiRequest } from './client';

export interface MyVoiceInfo {
  /** 바뀐 시각(ms) — 재생 주소의 버전. */
  version: number;
  contentType: string;
  byteSize: number;
}

export interface AdminVoiceInfo {
  userId: number;
  username: string;
  contentType: string;
  byteSize: number;
  updatedAt: number;
}

export interface AdminVoicesResponse {
  voices: AdminVoiceInfo[];
  maxBytes: number;
}

/** 서버 상한(`VoiceSignatureService.MAX_BYTES`)과 같은 값 — 올리기 전에 화면이 먼저 본다. */
export const VOICE_MAX_BYTES = 50 * 1024;

/** 시그니처 사운드 재생 주소. 버전을 붙여 바뀐 녹음이 캐시에 가리지 않게 한다. */
export function voiceSrc(userId: number, version: number): string {
  return `/voices/${userId}?v=${version}`;
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const json = JSON.parse(await res.text());
    return json?.error?.message ?? fallback;
  } catch {
    return fallback;
  }
}

export const voicesApi = {
  /** 물은 사람 중 시그니처 사운드가 있는 사람 → 버전. 없는 사람은 빠진다. */
  async versions(token: string, userIds: readonly number[]): Promise<Record<number, number>> {
    if (userIds.length === 0) return {};
    const res = await apiRequest<{ voices?: Record<string, number> }>(
      `/api/voices?userIds=${userIds.map((id) => encodeURIComponent(String(id))).join(',')}`,
      { token },
    );
    const out: Record<number, number> = {};
    for (const [id, version] of Object.entries(res.voices ?? {})) out[Number(id)] = version;
    return out;
  },

  async upload(token: string, blob: Blob): Promise<MyVoiceInfo> {
    const form = new FormData();
    form.append('file', blob, 'voice');
    const res = await fetch('/api/me/voice', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    if (!res.ok) throw new Error(await errorMessage(res, '시그니처 사운드를 저장하지 못했어요'));
    return (await res.json()) as MyVoiceInfo;
  },

  async remove(token: string): Promise<void> {
    const res = await fetch('/api/me/voice', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(await errorMessage(res, '시그니처 사운드를 지우지 못했어요'));
  },

  adminList(token: string): Promise<AdminVoicesResponse> {
    return apiRequest('/api/admin/voices', { token });
  },

  adminRemove(token: string, userId: number): Promise<void> {
    return apiRequest<void>(`/api/admin/voices/${userId}`, { method: 'DELETE', token });
  },
};
