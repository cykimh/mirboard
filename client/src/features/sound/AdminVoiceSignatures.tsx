import { useCallback, useEffect, useState } from 'react';
import { Play, Trash2 } from 'lucide-react';
import { voicesApi, voiceSrc, type AdminVoiceInfo } from '@/api/voices';
import { showToast } from '@/components/toast/toastStore';
import { Button } from '@/components/ui/button';
import { noteSignatureVersion } from './signatureVoice';

function sizeText(bytes: number): string {
  return bytes < 1024 ? `${bytes}B` : `${Math.round(bytes / 1024)}KB`;
}

/**
 * D-388 — 운영자 음성 관리 화면 맨 아래 "시그니처 사운드" 칸. 남이 듣는 소리라 불쾌한 녹음은 운영자가 사람별로 듣고 지운다
 * (`GET`/`DELETE /api/admin/voices`). 목록을 못 받으면 칸 안에 한 줄로만 알린다(위쪽 게임 소리 칸은 그대로).
 */
export function AdminVoiceSignatures({ token }: { token: string }) {
  const [voices, setVoices] = useState<AdminVoiceInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await voicesApi.adminList(token);
      setVoices(res.voices ?? []);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [token]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const listen = (v: AdminVoiceInfo) => {
    try {
      const audio = new Audio(voiceSrc(v.userId, v.updatedAt));
      audio.volume = 0.9;
      void audio.play().catch(() => showToast('재생하지 못했어요', 'error'));
    } catch {
      showToast('재생하지 못했어요', 'error');
    }
  };

  const remove = async (v: AdminVoiceInfo) => {
    if (!window.confirm(`${v.username} 님의 시그니처 사운드를 지울까요? 되돌릴 수 없어요.`)) return;
    setBusy(v.userId);
    try {
      await voicesApi.adminRemove(token, v.userId);
      noteSignatureVersion(v.userId, null);
      await reload();
      showToast('지웠어요');
    } catch (e) {
      showToast(e instanceof Error ? e.message : '지우지 못했어요', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="signature-voices-title" data-testid="admin-signature-voices" className="flex flex-col gap-3">
      <h2 id="signature-voices-title" className="text-lg font-semibold">
        시그니처 사운드
      </h2>
      <p className="m-0 text-sm text-muted-foreground">
        가입한 사람이 녹음한 2초 시그니처 사운드예요. 잘 된 순간에 모두가 들으니 불쾌한 녹음은 지워 주세요.
      </p>
      {failed && <p className="m-0 text-sm text-destructive">목록을 받지 못했어요.</p>}
      {voices && voices.length === 0 && <p className="m-0 text-sm text-muted-foreground">아직 녹음한 사람이 없어요.</p>}
      {voices && voices.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="시그니처 사운드 목록">
          {voices.map((v) => (
            <li
              key={v.userId}
              data-testid={`signature-${v.userId}`}
              className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-medium">{v.username}</span>
                <span className="text-xs text-muted-foreground">
                  {v.contentType.replace('audio/', '')} · {sizeText(v.byteSize)} · {new Date(v.updatedAt).toLocaleString('ko-KR')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" aria-label={`${v.username} 시그니처 사운드 듣기`} onClick={() => listen(v)}>
                  <Play className="h-4 w-4" aria-hidden="true" />
                  듣기
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy === v.userId}
                  aria-label={`${v.username} 시그니처 사운드 지우기`}
                  onClick={() => void remove(v)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  지우기
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
