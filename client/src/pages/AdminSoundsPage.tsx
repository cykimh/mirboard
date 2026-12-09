import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Play, Trash2, Upload } from 'lucide-react';
import { soundSrc, soundsApi, type SoundClipInfo } from '@/api/sounds';
import { gamesApi } from '@/api/games';
import type { GameSummary } from '@/types/api';
import { useAuthStore } from '@/features/auth/authStore';
import { useIsAdmin } from '@/features/auth/useIsAdmin';
import { groupGames } from '@/features/lobby/gameGroups';
import { VOICE_CLIPS, loadVoiceClips, playVoice, type VoiceKey } from '@/features/sound/voiceClips';
import {
  COMMON_SOUND_PREFIX,
  SFX_SLOTS,
  gameSoundPrefix,
  sfxIdOf,
  soundKeyPrefix,
} from '@/features/sound/soundSlots';
import { isTableCue, playTableSfx } from '@/features/sound/tableSfx';
import { getAudioCtx } from '@/features/sound/useSfx';
import { showToast } from '@/components/toast/toastStore';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AdminVoiceSignatures } from '@/features/sound/AdminVoiceSignatures';

/** 서버 한도와 같다(`SoundClipService.MAX_BYTES`) — 목록 응답의 `maxBytes` 가 오면 그 값을 쓴다. */
const DEFAULT_MAX_BYTES = 500 * 1024;
const PREVIEW_VOLUME = 0.85;

function sizeText(bytes: number): string {
  return bytes < 1024 ? `${bytes}B` : `${Math.round(bytes / 1024)}KB`;
}

function typeText(contentType: string): string {
  return contentType.replace('audio/', '').replace('mpeg', 'mp3');
}

/** 관리 화면의 칸 하나 — 음성(`VOICE_CLIPS`) 또는 효과음(`SFX_SLOTS`). */
interface Slot {
  key: string;
  kind: 'voice' | 'sfx';
  /** 영역 안에서 보이는 이름(게임 이름 없이). */
  name: string;
  /** 버튼 이름표(게임 이름까지 — 화면 전체에서 겹치지 않게). */
  fullName: string;
  /** 비어 있을 때 무엇이 나는지. */
  fallback: string;
  description?: string;
}

interface Section {
  /** 키의 소속(`common`·게임 접두어). */
  prefix: string;
  title: string;
  voices: Slot[];
  sfx: Slot[];
}

/** VOICE_CLIPS 이름표는 "얏추 · 풀 하우스" 꼴이다 — 영역 안에서는 게임 이름을 뗀다. */
function withoutGame(label: string): string {
  const at = label.indexOf(' · ');
  return at < 0 ? label : label.slice(at + 3);
}

/**
 * D-372 — 소리 칸을 키 접두어(소속)로 영역에 나눈다. 순서는 공용 → 메인 화면의 게임 순서(카탈로그 + `groupGames`) → 카탈로그에 없는
 * 소속(이름은 접두어 그대로). 칸이 없는 게임도 영역은 보인다(아직 올릴 칸이 없다는 안내).
 */
function buildSections(games: readonly GameSummary[]): Section[] {
  const sections = new Map<string, Section>();
  const ensure = (prefix: string, title: string) => {
    let s = sections.get(prefix);
    if (!s) {
      s = { prefix, title, voices: [], sfx: [] };
      sections.set(prefix, s);
    }
    return s;
  };
  ensure(COMMON_SOUND_PREFIX, '공용 (모든 게임)');
  for (const group of groupGames(games)) {
    for (const g of group.games) ensure(gameSoundPrefix(g.id), g.displayName);
  }
  for (const v of VOICE_CLIPS) {
    const s = ensure(soundKeyPrefix(v.key), soundKeyPrefix(v.key));
    const name = withoutGame(v.label);
    s.voices.push({
      key: v.key,
      kind: 'voice',
      name,
      fullName: `${s.title} · ${name}`,
      fallback: `브라우저가 "${v.phrase}" 를 읽어요`,
    });
  }
  for (const f of SFX_SLOTS) {
    const s = ensure(soundKeyPrefix(f.key), soundKeyPrefix(f.key));
    s.sfx.push({
      key: f.key,
      kind: 'sfx',
      name: f.label,
      fullName: `${s.title} · ${f.label}`,
      fallback: '지금 합성음이 나요',
      description: f.description,
    });
  }
  return [...sections.values()];
}

/** 올린 파일 미리 듣기 — 음소거와 무관하다(관리 화면). */
function previewFile(key: string, version: number) {
  try {
    const audio = new Audio(soundSrc(key, version));
    audio.volume = PREVIEW_VOLUME;
    audio.play().catch(() => {});
  } catch {
    // 재생 못 함 — silent.
  }
}

/** 비어 있는 효과음 칸의 기본 합성음 미리 듣기. 합성 큐가 아닌 칸(게임 훅의 합성 함수 몫)은 게임에서만 들을 수 있다. */
async function previewDefaultSfx(key: string) {
  const id = sfxIdOf(key);
  if (!id || !isTableCue(id)) return;
  const ctx = getAudioCtx();
  try {
    if (ctx && ctx.state === 'suspended') await ctx.resume();
  } catch {
    // 못 깨움 — 아래에서 조용히 건너뛴다.
  }
  playTableSfx(id);
}

function canPreviewDefault(slot: Slot): boolean {
  if (slot.kind === 'voice') return true;
  const id = sfxIdOf(slot.key);
  return id !== null && isTableCue(id);
}

/**
 * D-265·D-372 — 관리 화면: 게임 음성·효과음 올리기. 게임별 영역(공용 먼저)마다 "음성"·"효과음" 칸 — 칸마다 지금 상태(올린 파일 / 기본 소리)·
 * 미리 듣기·올리기·지우기. 관리자에게만 보이지만 화면 가드는 편의일 뿐이고, 권한은 서버 `/api/admin/sounds` 가 매번 판정한다.
 */
export function AdminSoundsPage() {
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const isAdmin = useIsAdmin();
  const [clips, setClips] = useState<Record<string, SoundClipInfo> | null>(null);
  const [games, setGames] = useState<GameSummary[]>([]);
  const [maxBytes, setMaxBytes] = useState(DEFAULT_MAX_BYTES);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});

  const reload = useCallback(async () => {
    if (!token) return;
    try {
      const res = await soundsApi.adminList(token);
      setClips(Object.fromEntries(res.clips.map((c) => [c.key, c])));
      setMaxBytes(res.maxBytes || DEFAULT_MAX_BYTES);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '목록을 받지 못했습니다');
    }
  }, [token]);

  useEffect(() => {
    if (isAdmin) void reload();
  }, [isAdmin, reload]);

  // 게임 이름·순서는 카탈로그에서. 못 받으면 영역 이름은 키 접두어 그대로.
  useEffect(() => {
    if (!isAdmin || !token) return;
    let alive = true;
    gamesApi
      .catalog(token)
      .then((res) => {
        if (alive) setGames(res.games ?? []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isAdmin, token]);

  const sections = useMemo(() => buildSections(games), [games]);

  /** 올리거나 지운 뒤 — 관리 목록과 재생용 목록(버전)을 같이 새로 받는다. */
  const afterChange = async () => {
    await Promise.all([reload(), loadVoiceClips(true)]);
  };

  const onFile = async (slot: Slot, file: File | undefined) => {
    if (!file || !token) return;
    if (file.size > maxBytes) {
      showToast(`파일이 너무 커요(최대 ${sizeText(maxBytes)})`, 'error');
      return;
    }
    setBusyKey(slot.key);
    try {
      await soundsApi.upload(token, slot.key, file);
      await afterChange();
      showToast('올렸어요');
    } catch (e) {
      showToast(e instanceof Error ? e.message : '올리지 못했어요', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const onDelete = async (slot: Slot) => {
    if (!token) return;
    const back = slot.kind === 'voice' ? '기본 음성' : '기본 합성음';
    if (!window.confirm(`"${slot.fullName}" 파일을 지우고 ${back}으로 돌릴까요?`)) return;
    setBusyKey(slot.key);
    try {
      await soundsApi.remove(token, slot.key);
      await afterChange();
      showToast(`${back}으로 돌렸어요`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : '지우지 못했어요', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const onListen = (slot: Slot) => {
    const clip = clips?.[slot.key];
    if (slot.kind === 'voice') {
      playVoice(slot.key as VoiceKey, { force: true });
    } else if (clip) {
      previewFile(slot.key, clip.updatedAt);
    } else {
      void previewDefaultSfx(slot.key);
    }
  };

  const renderSlot = (slot: Slot) => {
    const clip = clips?.[slot.key];
    const busy = busyKey === slot.key;
    const listenable = clip !== undefined || canPreviewDefault(slot);
    return (
      <li
        key={slot.key}
        data-testid={`sound-${slot.key}`}
        className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-medium">{slot.name}</span>
          {slot.description && <span className="text-xs text-muted-foreground">{slot.description}</span>}
          <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {clip ? (
              <>
                <Badge>올린 파일</Badge>
                {typeText(clip.contentType)} · {sizeText(clip.byteSize)} ·{' '}
                {new Date(clip.updatedAt).toLocaleString('ko-KR')}
              </>
            ) : (
              <>
                <Badge variant="secondary">{slot.kind === 'voice' ? '기본 음성' : '빈 칸'}</Badge>
                {slot.fallback}
              </>
            )}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!listenable}
            title={listenable ? undefined : '기본 소리는 게임에서 들을 수 있어요'}
            aria-label={`${slot.fullName} 듣기`}
            onClick={() => onListen(slot)}
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            듣기
          </Button>
          <input
            ref={(el) => {
              inputs.current[slot.key] = el;
            }}
            type="file"
            accept="audio/*,.mp3,.ogg,.wav,.m4a,.aac,.webm"
            className="hidden"
            aria-label={`${slot.fullName} 파일`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ''; // 같은 파일을 다시 골라도 반응하게.
              void onFile(slot, file);
            }}
          />
          <Button
            type="button"
            size="sm"
            disabled={busy}
            aria-label={`${slot.fullName} 올리기`}
            onClick={() => inputs.current[slot.key]?.click()}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {clip ? '바꾸기' : '올리기'}
          </Button>
          {clip && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              aria-label={`${slot.fullName} 지우기`}
              onClick={() => void onDelete(slot)}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              지우기
            </Button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="app-shell min-h-screen bg-background text-foreground">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-bold tracking-tight">게임 음성 관리</h1>
          <Button variant="outline" size="sm" onClick={() => navigate('/games')}>
            <ArrowLeft className="h-4 w-4" />
            메인으로
          </Button>
        </header>

        {isAdmin === false && (
          <Alert variant="destructive">
            <AlertDescription>관리자만 볼 수 있어요.</AlertDescription>
          </Alert>
        )}

        {isAdmin && (
          <>
            <p className="text-sm text-muted-foreground">
              게임 중에 나오는 음성과 효과음을 직접 올려요. 빈 칸은 기본 소리가 나요(음성은 브라우저가 문구를 읽고, 효과음은 지금 합성음).
              공용 칸은 모든 게임에 쓰이고, 게임 칸이 있으면 그쪽이 먼저예요. mp3·ogg·wav·m4a·webm, 파일 하나에 최대 {sizeText(maxBytes)}.
              올리는 파일의 저작권은 올리는 사람이 책임져요.
            </p>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {sections.map((section) => {
              const headingId = `sound-section-${section.prefix}`;
              const empty = section.voices.length === 0 && section.sfx.length === 0;
              return (
                <section
                  key={section.prefix}
                  aria-labelledby={headingId}
                  data-testid={`sound-section-${section.prefix}`}
                  className="flex flex-col gap-3"
                >
                  <h2 id={headingId} className="text-lg font-semibold">
                    {section.title}
                  </h2>
                  {empty && <p className="text-sm text-muted-foreground">이 게임은 아직 올릴 소리 칸이 없어요.</p>}
                  {section.voices.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <h3 className="text-sm font-medium text-muted-foreground">음성</h3>
                      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={`${section.title} 음성`}>
                        {section.voices.map(renderSlot)}
                      </ul>
                    </div>
                  )}
                  {section.sfx.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <h3 className="text-sm font-medium text-muted-foreground">효과음</h3>
                      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={`${section.title} 효과음`}>
                        {section.sfx.map(renderSlot)}
                      </ul>
                    </div>
                  )}
                </section>
              );
            })}
            {/* D-388 — 사람별 시그니처 사운드(듣기·지우기). */}
            {token && <AdminVoiceSignatures token={token} />}
          </>
        )}
      </div>
    </div>
  );
}
