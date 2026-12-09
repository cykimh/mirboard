import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Mic, Play, RotateCcw } from 'lucide-react';
import { VOICE_MAX_BYTES, voicesApi } from '@/api/voices';
import { showToast } from '@/components/toast/toastStore';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { noteSignatureVersion } from '@/features/sound/signatureVoice';

/** 시그니처 사운드 최대 길이(D-388). 서버는 길이 대신 크기(50KB)로 막는다. */
export const SIGNATURE_MAX_MS = 2000;
/** 이보다 짧으면 실수로 톡 누른 것으로 보고 버린다. */
const MIN_MS = 300;
/** opus 64kbps 면 2초가 약 16KB — 서버 상한 50KB 에 넉넉하다(Safari 는 이 값을 무시하고 AAC 로 녹음한다). */
const BITRATE = 64_000;
/** 브라우저가 고를 수 있는 녹음 형식 — 서버가 앞머리로 받는 것만(D-265 판정). 앞에서부터. */
const MIME_CHOICES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4'];

type Phase = 'idle' | 'starting' | 'recording' | 'recorded' | 'saving';

function pickMime(): string | undefined {
  const MR = (globalThis as { MediaRecorder?: typeof MediaRecorder }).MediaRecorder;
  if (!MR || typeof MR.isTypeSupported !== 'function') return undefined;
  return MIME_CHOICES.find((m) => MR.isTypeSupported(m));
}

/** 이 브라우저가 녹음할 수 있는지(`MediaRecorder` + 마이크 API). */
export function canRecord(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (globalThis as { MediaRecorder?: unknown }).MediaRecorder === 'function' &&
    !!navigator.mediaDevices?.getUserMedia
  );
}

interface SignatureRecorderProps {
  open: boolean;
  onClose: () => void;
  token: string;
  userId: number;
  /** 저장하면 새 버전으로. */
  onSaved?: (version: number) => void;
  /** 가입 직후 창이면 닫기 단추가 "건너뛰기". */
  firstTime?: boolean;
}

/**
 * D-388 — "시그니처 사운드" 녹음 창. [꾹 눌러 녹음]을 누르는 동안 `MediaRecorder` 로 녹음하고, 떼거나 2초가 되면 멈춘다 → 들어 보기 →
 * [저장](`POST /api/me/voice`)/[다시]. 마이크 권한 거부·미지원 브라우저는 토스트로 알리고 창을 닫는다(D-157).
 */
export function SignatureRecorder({ open, onClose, token, userId, onSaved, firstTime = false }: SignatureRecorderProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const pressing = useRef(false);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const timers = useRef<{ stop?: number; tick?: number }>({});
  const previewUrl = useRef<string | null>(null);
  const preview = useRef<HTMLAudioElement | null>(null);

  const releaseStream = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  const clearTimers = useCallback(() => {
    window.clearTimeout(timers.current.stop);
    window.clearInterval(timers.current.tick);
    timers.current = {};
  }, []);

  const dropPreview = useCallback(() => {
    preview.current?.pause();
    preview.current = null;
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
  }, []);

  const reset = useCallback(() => {
    clearTimers();
    pressing.current = false;
    if (recorder.current && recorder.current.state !== 'inactive') {
      recorder.current.onstop = null;
      recorder.current.stop();
    }
    recorder.current = null;
    releaseStream();
    dropPreview();
    chunks.current = [];
    setBlob(null);
    setElapsed(0);
    setHint(null);
    setPhase('idle');
  }, [clearTimers, dropPreview, releaseStream]);

  // 창이 닫히면 마이크·미리 듣기를 놓는다.
  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);
  useEffect(() => reset, [reset]);

  const close = () => {
    reset();
    onClose();
  };

  const giveUp = (message: string) => {
    showToast(message, 'error');
    close();
  };

  const finish = () => {
    const rec = recorder.current;
    if (!rec || rec.state === 'inactive') return;
    clearTimers();
    rec.stop();
  };

  const onRecorded = (mime: string) => {
    releaseStream();
    const took = Date.now() - startedAt.current;
    const recorded = new Blob(chunks.current, { type: mime });
    chunks.current = [];
    recorder.current = null;
    if (took < MIN_MS || recorded.size === 0) {
      setPhase('idle');
      setHint('꾹 누른 채로 말하고 떼세요.');
      return;
    }
    if (recorded.size > VOICE_MAX_BYTES) {
      setPhase('idle');
      setHint('녹음이 너무 커요 — 다시 해 주세요.');
      return;
    }
    dropPreview();
    previewUrl.current = URL.createObjectURL(recorded);
    setBlob(recorded);
    setPhase('recorded');
  };

  const start = async () => {
    if (phase !== 'idle') return;
    pressing.current = true;
    setHint(null);
    if (!canRecord()) {
      giveUp('이 브라우저에서는 녹음할 수 없어요.');
      return;
    }
    setPhase('starting');
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      giveUp('마이크를 쓸 수 없어요 — 브라우저 설정에서 마이크를 허용해 주세요.');
      return;
    }
    stream.current = media;
    // 권한 창이 떠 있는 사이 손을 뗐으면 — 다음 누름부터 녹음한다.
    if (!pressing.current) {
      releaseStream();
      setPhase('idle');
      setHint('이제 꾹 누른 채로 말해 보세요.');
      return;
    }
    const mime = pickMime();
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(media, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: BITRATE });
    } catch {
      releaseStream();
      giveUp('이 브라우저에서는 녹음할 수 없어요.');
      return;
    }
    chunks.current = [];
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.current.push(e.data);
    };
    rec.onstop = () => onRecorded(rec.mimeType || mime || 'audio/webm');
    recorder.current = rec;
    rec.start();
    startedAt.current = Date.now();
    setElapsed(0);
    setPhase('recording');
    timers.current.tick = window.setInterval(() => setElapsed(Date.now() - startedAt.current), 100);
    timers.current.stop = window.setTimeout(finish, SIGNATURE_MAX_MS);
  };

  const release = () => {
    pressing.current = false;
    // 화면 상태(phase)가 아니라 녹음기 상태로 본다 — 다시 그리기 전에 손을 떼도 멈춘다.
    if (recorder.current?.state === 'recording') finish();
  };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, down: boolean) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (down && !e.repeat) void start();
    if (!down) release();
  };

  const listen = () => {
    if (!previewUrl.current) return;
    try {
      preview.current?.pause();
      const audio = new Audio(previewUrl.current);
      preview.current = audio;
      void audio.play().catch(() => showToast('재생하지 못했어요', 'error'));
    } catch {
      showToast('재생하지 못했어요', 'error');
    }
  };

  const save = async () => {
    if (!blob) return;
    setPhase('saving');
    try {
      const res = await voicesApi.upload(token, blob);
      noteSignatureVersion(userId, res.version);
      showToast('시그니처 사운드를 저장했어요');
      onSaved?.(res.version);
      close();
    } catch (e) {
      showToast(e instanceof Error ? e.message : '저장하지 못했어요', 'error');
      setPhase('recorded');
    }
  };

  const recording = phase === 'recording';
  const progress = Math.min(1, elapsed / SIGNATURE_MAX_MS);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="app-shell sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>시그니처 사운드 녹음하기</DialogTitle>
          <DialogDescription>
            2초짜리 시그니처 사운드를 녹음해 두면, 게임에서 내가 잘 된 순간(요트·원카드!·윷·판 끝 1등 …)에 모두에게 내 목소리가 나와요.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-3 py-2">
          {phase !== 'recorded' && phase !== 'saving' ? (
            <button
              type="button"
              data-testid="signature-hold"
              aria-label={recording ? '녹음 중 — 떼면 멈춰요' : '꾹 눌러 녹음'}
              aria-pressed={recording}
              className={cn(
                'ui-btn flex h-28 w-28 select-none flex-col items-center justify-center gap-1 rounded-full border-2 border-line font-display text-base touch-none',
                recording ? 'bg-destructive text-destructive-foreground' : 'bg-primary text-primary-foreground',
              )}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                void start();
              }}
              onPointerUp={release}
              onPointerCancel={release}
              onContextMenu={(e) => e.preventDefault()}
              onKeyDown={(e) => onKey(e, true)}
              onKeyUp={(e) => onKey(e, false)}
            >
              <Mic className="h-7 w-7" aria-hidden="true" />
              {recording ? '말하세요' : phase === 'starting' ? '준비 중…' : '꾹 눌러 녹음'}
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" className="h-10" onClick={listen}>
                <Play className="h-4 w-4" aria-hidden="true" />
                들어 보기
              </Button>
              <Button type="button" variant="outline" className="h-10" disabled={phase === 'saving'} onClick={reset}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                다시
              </Button>
            </div>
          )}
          <div className="h-2 w-40 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className="h-full bg-primary" style={{ width: `${Math.round((phase === 'recorded' ? 1 : progress) * 100)}%` }} />
          </div>
          <p className="m-0 min-h-5 text-center text-sm text-muted-foreground" role="status">
            {hint ?? (recording ? '떼면 멈춰요(최대 2초)' : phase === 'recorded' ? '마음에 들면 저장하세요.' : '버튼을 누르는 동안 녹음돼요.')}
          </p>
        </div>

        <DialogFooter className="flex-row justify-between gap-2">
          <Button type="button" variant="ghost" className="h-10" onClick={close}>
            {firstTime ? '건너뛰기' : '닫기'}
          </Button>
          <Button type="button" className="h-10" disabled={phase !== 'recorded'} onClick={() => void save()}>
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
