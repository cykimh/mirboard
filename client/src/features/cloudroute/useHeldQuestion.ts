import { useEffect, useRef, useState } from 'react';
import type { CloudRoutePending } from '@/types/cloudroute';

/** D-397 — 질문을 붙잡는 상한(ms). 연출이 어떤 까닭으로 안 끝나도 이만큼 뒤에는 버튼이 나온다. */
export const QUESTION_HOLD_MAX_MS = 5000;

/** 턴 제한이 있으면 그 20% 를 넘겨 붙잡지 않는다 — 생각할 시간을 빼앗지 않게. */
export function questionHoldMs(turnSeconds: number): number {
  return turnSeconds > 0 ? Math.min(QUESTION_HOLD_MAX_MS, turnSeconds * 200) : QUESTION_HOLD_MAX_MS;
}

/** 말이 어느 칸에 도착해서 생기는 질문 — 먼저 뜨면 도착할 칸을 미리 알려 준다. 굴리기·소용돌이는 늘 바로 뜬다. */
const ARRIVAL_KINDS = new Set<CloudRoutePending['kind']>(['PURCHASE', 'BUILD', 'TAKEOVER', 'FLIGHT', 'FESTIVAL', 'GIFT', 'SALE']);

interface Options {
  /** 연출 감독이 지금 도는지(그리는 그 순간의 값). */
  isBusy: () => boolean;
  /** 이 세션이 이벤트로 받은 질문인지 — 스냅샷(재접속)이면 붙잡지 않는다. */
  fromEvent: boolean;
  motion: boolean;
  turnSeconds: number;
}

/**
 * D-397 — 이 질문을 아직 보여 주지 말아야 하는지. 서버 상태·타이머는 그대로고 **보여 주는 것만** 늦춘다.
 * 한 번 보인 질문은 다시 숨기지 않고(질문은 `DECISION_REQUIRED` 마다 새 객체다), 상한이 지나면 스스로 다시 그려 보인다.
 * 연출이 꺼졌거나·스냅샷이거나·잇달아 파는 중(방금 보던 질문이 또 `SALE`)이면 붙잡지 않는다.
 */
export function useHeldQuestion(pending: CloudRoutePending | null, { isBusy, fromEvent, motion, turnSeconds }: Options): boolean {
  const shown = useRef<CloudRoutePending | null>(null);
  const [released, setReleased] = useState<CloudRoutePending | null>(null);
  const holding =
    pending !== null &&
    motion &&
    fromEvent &&
    ARRIVAL_KINDS.has(pending.kind) &&
    shown.current !== pending &&
    released !== pending &&
    !(pending.kind === 'SALE' && shown.current?.kind === 'SALE') &&
    isBusy();

  useEffect(() => {
    if (!holding) shown.current = pending;
  }, [pending, holding]);

  const capMs = questionHoldMs(turnSeconds);
  useEffect(() => {
    if (!holding) return;
    const id = window.setTimeout(() => setReleased(pending), capMs);
    return () => window.clearTimeout(id);
  }, [holding, pending, capMs]);

  return holding;
}
