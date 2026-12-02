import { FloatingNotice } from '@/components/notice/FloatingNotice';

/** 한 번 더 시간을 넘기면 어떻게 되는지 — 지는 게임(오목) / 빠지는 게임(담바둑) / 벌칙 없음. */
export type LastChance = 'lose' | 'out' | null;

/**
 * D-336 — 시간 초과 안내 문구 표(설계 `docs/plans/game-feel.md` §5.2). `did` 는 게임이 채운다
 * (원카드 "1장 먹었어요", 오목 "뒀어요", 담바둑 "옮겼어요", 얏추 "○○ 칸에 기록했어요").
 */
export function timeoutNoticeText(did: string, lastChance: LastChance): string {
  const base = `시간이 지나 자동으로 ${did}`;
  if (lastChance === 'lose') return `${base} — 한 번 더 넘기면 져요`;
  if (lastChance === 'out') return `${base} — 한 번 더 넘기면 빠져요`;
  return base;
}

interface Props {
  /** 내 자리의 자동 처리 이벤트 순번 — null 이면 안 그린다. 바뀌면 닫는 시간을 다시 잰다. */
  seq: number | null;
  did: string;
  lastChance: LastChance;
  /** 6초 뒤 또는 [×] — 게임판이 순번을 비운다. */
  onClose: () => void;
}

/** D-336 — 내 차례가 시간 초과로 자동 처리된 순간 화면 위에 한 번 뜨는 경고(D-269 층). 남의 자동 처리에는 쓰지 않는다. */
export function TimeoutNotice({ seq, did, lastChance, onClose }: Props) {
  if (seq === null) return null;
  return (
    <FloatingNotice tone="warning" restartKey={seq} onClose={onClose}>
      {timeoutNoticeText(did, lastChance)}
    </FloatingNotice>
  );
}
