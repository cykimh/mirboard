import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * D-332 — 다른 탭에 가 있는 동안 내 차례가 오면 탭 제목이 깜빡인다(소리·진동 없이 제목만). 모든 게임 공통이고 게임 이름을 모른다 —
 * 각 게임판이 자기 스토어로 계산한 "지금 내가 해야 할 일이 있다"를 {@link useTurnTitleAlert} 에 넘긴다.
 *
 * <p>숨긴 탭은 10분(진행 중인 판 60분) 뒤 소켓을 끊는다(D-273 `ws/hiddenIdle`). 그 뒤로는 차례가 와도 이 탭이 모르므로 깜빡임은
 * 그 사이에만 효과가 있다 — 끊기 규칙은 그대로 둔다.
 */
export const TURN_TITLE_TEXT = '● 내 차례';
/** 제목을 번갈아 바꾸는 간격. */
export const TURN_TITLE_INTERVAL_MS = 1000;

// 깜빡임은 모듈 한 곳에서만 돈다 — 게임판이 둘 겹쳐 떠도(지연 로딩의 찰나·StrictMode 의 다시 붙이기) interval 은 하나다.
// 깜빡여 달라는 쪽(훅 하나 = 주인 하나)이 하나라도 있으면 돈다.
const wanting = new Set<object>();
let timer: ReturnType<typeof setInterval> | null = null;
/** 돌려놓을 제목 — 깜빡이기 시작할 때의 제목. 깜빡이는 동안 다른 코드가 제목을 바꾸면 그 제목을 대신 기억한다(덮어쓰지 않게). */
let baseTitle = '';

function tick(): void {
  const current = document.title;
  if (current !== TURN_TITLE_TEXT && current !== baseTitle) baseTitle = current;
  document.title = current === TURN_TITLE_TEXT ? baseTitle : TURN_TITLE_TEXT;
}

function start(): void {
  baseTitle = document.title;
  document.title = TURN_TITLE_TEXT; // 첫 1초를 기다리지 않는다 — 탭 목록을 훑는 순간에 보이게
  timer = setInterval(tick, TURN_TITLE_INTERVAL_MS);
}

function stop(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
  // 알림 글자가 떠 있을 때만 되돌린다 — 그 사이 다른 코드가 제목을 바꿨으면(방을 떠나며 기본 제목으로 되돌리기 등) 그 제목을 둔다.
  if (document.title === TURN_TITLE_TEXT) document.title = baseTitle;
}

function setWanted(owner: object, on: boolean): void {
  if (on) wanting.add(owner);
  else wanting.delete(owner);
  if (wanting.size > 0 && timer === null) start();
  else if (wanting.size === 0 && timer !== null) stop();
}

/** 테스트용 — 도는 깜빡임을 멈추고(제목 복원) 주인 목록을 비운다. */
export function resetTurnTitleAlert(): void {
  wanting.clear();
  if (timer !== null) stop();
}

/**
 * `myTurn` — 지금 내가 해야 할 일이 있는가(관전자·빠진 좌석·끝난 판이면 false). 탭이 숨겨진 동안 이 값이 true 가 되면 제목이
 * {@link TURN_TITLE_INTERVAL_MS} 마다 {@link TURN_TITLE_TEXT} ↔ 원래 제목으로 번갈아 바뀌고, 다시 보이거나 `myTurn` 이 false 가
 * 되거나 언마운트되면 원래 제목으로 돌아온다. 보이는 탭에서는 아무것도 하지 않는다.
 *
 * <p>이미 화면에서 본 차례는 깜빡이지 않는다 — 내 차례인 채로 탭을 옮기면 본인이 알고 떠난 것이라 곧바로 깜빡이면 성가시다. 숨긴 채
 * 게임판이 붙었는데 이미 내 차례면(못 본 차례) 깜빡인다.
 */
export function useTurnTitleAlert(myTurn: boolean): void {
  const [owner] = useState(() => ({}));
  const turn = useRef(myTurn);
  /** 이번 내 차례를 보이는 화면에서 봤는가 — 차례가 끝나면 지운다. */
  const seen = useRef(false);

  const refresh = useCallback(() => {
    if (!document.hidden) {
      if (turn.current) seen.current = true;
      setWanted(owner, false);
      return;
    }
    setWanted(owner, turn.current && !seen.current);
  }, [owner]);

  useEffect(() => {
    turn.current = myTurn;
    if (!myTurn) seen.current = false;
    refresh();
  }, [myTurn, refresh]);

  useEffect(() => {
    document.addEventListener('visibilitychange', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      setWanted(owner, false);
    };
  }, [owner, refresh]);
}
