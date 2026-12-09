import { useEffect, useState } from 'react';
import { Mic, Play, Trash2 } from 'lucide-react';
import { voicesApi, voiceSrc } from '@/api/voices';
import { showToast } from '@/components/toast/toastStore';
import { Button } from '@/components/ui/button';
import { noteSignatureVersion } from '@/features/sound/signatureVoice';
import { SignatureRecorder } from './SignatureRecorder';

/**
 * D-388 — 내 프로필의 "시그니처 사운드" 칸: 있으면 [듣기]·[다시 녹음]·[지우기], 없으면 [녹음하기]. 게스트는 안내 한 줄(서버도 403).
 */
export function SignatureVoicePanel({ token, userId, guest }: { token: string | null; userId: number; guest: boolean }) {
  /** undefined = 아직 모름, null = 없음. */
  const [version, setVersion] = useState<number | null | undefined>(undefined);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token || guest) return;
    let alive = true;
    voicesApi
      .versions(token, [userId])
      .then((res) => {
        if (alive) setVersion(res[userId] ?? null);
      })
      .catch(() => {
        if (alive) setVersion(null);
      });
    return () => {
      alive = false;
    };
  }, [token, userId, guest]);

  if (guest || !token) {
    return <p className="m-0 text-sm text-muted-foreground">가입하면 시그니처 사운드를 녹음해 둘 수 있어요.</p>;
  }

  const listen = () => {
    if (version == null) return;
    try {
      const audio = new Audio(voiceSrc(userId, version));
      audio.volume = 0.9;
      void audio.play().catch(() => showToast('재생하지 못했어요', 'error'));
    } catch {
      showToast('재생하지 못했어요', 'error');
    }
  };

  const remove = async () => {
    if (!window.confirm('시그니처 사운드를 지울까요?')) return;
    setBusy(true);
    try {
      await voicesApi.remove(token);
      noteSignatureVersion(userId, null);
      setVersion(null);
      showToast('시그니처 사운드를 지웠어요');
    } catch (e) {
      showToast(e instanceof Error ? e.message : '지우지 못했어요', 'error');
    } finally {
      setBusy(false);
    }
  };

  const has = typeof version === 'number';
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0 text-sm text-muted-foreground" data-testid="signature-status">
        {version === undefined
          ? '불러오는 중…'
          : has
            ? '게임에서 내가 잘 된 순간에 모두에게 이 시그니처 사운드가 나와요.'
            : '아직 없어요. 2초짜리 시그니처 사운드를 녹음해 두면 내가 잘 된 순간에 나와요.'}
      </p>
      <div className="flex flex-wrap gap-2">
        {has && (
          <Button type="button" variant="outline" className="h-10" onClick={listen}>
            <Play className="h-4 w-4" aria-hidden="true" />
            듣기
          </Button>
        )}
        <Button type="button" className="h-10" disabled={version === undefined} onClick={() => setRecording(true)}>
          <Mic className="h-4 w-4" aria-hidden="true" />
          {has ? '다시 녹음' : '녹음하기'}
        </Button>
        {has && (
          <Button type="button" variant="outline" className="h-10" disabled={busy} onClick={() => void remove()}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            지우기
          </Button>
        )}
      </div>
      <SignatureRecorder
        open={recording}
        token={token}
        userId={userId}
        onClose={() => setRecording(false)}
        onSaved={(v) => setVersion(v)}
      />
    </div>
  );
}
