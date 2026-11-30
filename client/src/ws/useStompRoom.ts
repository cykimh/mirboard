import { Client } from '@stomp/stompjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/api/client';
import { errorText } from '@/api/errorText';
import { roomsApi } from '@/api/rooms';
import { useRoomChatStore } from '@/features/chat/roomChatStore';
import { useReactionStore } from '@/features/chat/reactionStore';
import type { RoomEventSink } from './roomEventSink';
import { judgeSeq } from './seqGate';
import { runResumeGate, watchHiddenIdle } from './hiddenIdle';
import type { VoiceMessage, VoiceSignal } from '@/features/voice/useVoiceChat';
import type { ResyncEnvelope, StompEnvelope } from '@/types/stomp';

interface ChatPayload {
  userId: number;
  username: string;
  message: string;
}

/**
 * D-329 — 서버가 "판 상태가 아직 없다"(`RESYNC_NOT_AVAILABLE`)고 답하면 이 간격(ms)으로 다시 묻는다. 방이 IN_GAME 이 되는 순간과 라운드
 * 시작기가 판 상태를 저장하는 순간 사이에 게임판이 붙으면(REST 로 방을 읽은 경우 — 서버는 메타 알림을 저장 뒤로 미뤘다) 첫 resync 가 그
 * 틈에 닿는다. 다 써도 없으면 그때 알린다.
 */
export const RESYNC_NOT_AVAILABLE_RETRY_MS: readonly number[] = [250, 500, 1000, 2000, 4000];

/** resync 가 끝내 실패했을 때의 문구 — 서버 영어 원문(`No active game state to resync`)을 그대로 띄우지 않는다(D-138·D-329). */
export const RESYNC_FAILED_TEXT = '화면을 다시 불러오지 못했어요';

/**
 * 방의 STOMP 연결 + 이벤트 디스패치. 공개 토픽과 본인 큐를 동시 구독.
 *
 * Phase 5d 부터: 공개 이벤트는 `sink.applyEvent` 로 부분 패치를 시도하고, 리듀서가
 * 없는 라이프사이클 이벤트 / seq gap / unknown 일 때만 /resync 로 권위 있는
 * 스냅샷 재취득. 초기 mount 와 STOMP onConnect 는 항상 /resync (재접속 안전망).
 *
 * <p><b>D-103: 본 훅은 게임을 모른다.</b> 과거 `useTichuStore` 를 직접 구독해 두 번째 게임의
 * 이벤트를 받을 자리가 없었다. 지금은 {@link RoomEventSink} 를 주입받고, 게임별 sink 가
 * 스토어에 꽂는다. 채팅·리액션·재접속 재가동은 게임과 무관하므로 그대로 훅에 남는다.
 *
 * <p><b>D-124: 순번 판정(중복·구멍)은 이 훅만 한다.</b> 기준점은 resync 의 `eventSeq` 이고
 * 판정은 `judgeSeq`(./seqGate) — 게임 스토어는 판정이 끝난 이벤트만 받는 순수 리듀서다.
 *
 * <p><b>D-130 — resync 응답이 기준점보다 낡으면 버린다.</b> 서버는 상태와 순번을 방 락 안에서 함께 읽지만(D-126) REST
 * 응답과 STOMP 프레임의 도착 순서는 정해져 있지 않다 — 늦게 닿은 응답이 이미 반영한 이벤트를 되돌려, 사람 차례에서는
 * 다음 이벤트가 오지 않아 판이 멈췄다. 서버 순번은 방이 살아 있는 동안 줄지 않는다. 방이 바뀐 뒤 도착한 이전 방의
 * 응답도 버린다(방 전환마다 오르는 세대 — 안 그러면 이전 방 응답이 새 방의 기준점을 올려 새 방 스냅샷을 '낡음'으로
 * 버렸다). 정리된 이전 소켓의 콜백(구독·닫힘)도 무시한다(D-130 — `deactivate()` 는 비동기라 DISCONNECT 영수증이 올
 * 때까지 그 소켓의 핸들러가 계속 돈다). 언마운트도 세대를 올려 직전에 보낸 resync 의 늦은 응답을 닫는다. 게임판은
 * `requestResync` 로 권위 스냅샷을 다시 청할 수 있다(게임 스토어가 "다시 받아야 함"을 표시하면 — 훅은 여전히 스토어를
 * 모른다).
 *
 * <p><b>D-329 — 스냅샷이 기준점을 세우기 전에는 순번 있는 이벤트를 적용하지 않는다.</b> 게임 스토어는 스냅샷 위에 덧칠하는 리듀서라
 * 빈 스토어에 이벤트만 쌓으면 스냅샷에만 있는 값(담바둑 좌석 색·담 넘기 남은 수 등)이 비어 판이 어긋난다 — 첫 resync 가 404 였던
 * 담바둑 판은 51수 뒤 "내 차례"인데 고를 돌이 없어 멈췄다(CI E2E). 그 전에 온 이벤트는 버리고 resync 를 청한다(이벤트 뒤에 읽은
 * 스냅샷은 그 이벤트를 담는다). `RESYNC_NOT_AVAILABLE` 은 {@link RESYNC_NOT_AVAILABLE_RETRY_MS} 간격으로 다시 묻고, 끝내 실패한
 * resync 는 한국어 문구로 알린다.
 *
 * @param sink 게임별 이벤트 싱크. **모듈 상수**를 넘길 것 — 규약은
 *             {@link RoomEventSink} javadoc 참조.
 */
export function useStompRoom<TTable = unknown, TPrivate = unknown>(
  roomId: string,
  token: string | null,
  sink: RoomEventSink<TTable, TPrivate>,
) {
  const [connected, setConnected] = useState(false);
  const clientRef = useRef<Client | null>(null);
  // sink 를 ref 에 담아 effect 의존성에서 뺀다 — 호출부가 인라인 객체를 넘겨도 소켓
  // 재연결·reset·resync 루프가 원리적으로 불가능해진다. 대가는 stale closure 위험이고,
  // 그래서 sink 메서드는 호출 시점에 getState() 를 읽어야 한다(RoomEventSink 규약 2).
  const sinkRef = useRef(sink);
  sinkRef.current = sink;
  /**
   * D-124 — 공개 이벤트 순번의 기준점. 스토어가 아니라 훅이 가진다(판정을 게임마다 복사하지
   * 않도록). resync 스냅샷의 `eventSeq` 가 권위값이고, sink 가 반영했거나 의도적으로 버린
   * 순번 있는 이벤트마다 전진한다.
   */
  const lastSeqRef = useRef(0);
  /** D-329 — 이 방(세대)에서 스냅샷을 한 번이라도 반영했는가. 그 전에는 순번 있는 이벤트를 적용하지 않는다. */
  const baselineRef = useRef(false);
  /** D-329 — `RESYNC_NOT_AVAILABLE` 다시 묻기(걸어 둔 타이머·쓴 횟수). 성공하거나 방이 바뀌면 비운다. */
  const notAvailableRetryRef = useRef<{ timer: ReturnType<typeof setTimeout> | null; attempts: number }>({
    timer: null,
    attempts: 0,
  });
  /**
   * D-130 — 방 전환(reset)마다 오르는 세대. 그 전에 보낸 resync 의 늦은 응답(이전 방 — 토큰이 바뀌었다면 이전 사용자)을
   * 버린다.
   */
  const epochRef = useRef(0);
  const resetChat = useRoomChatStore((s) => s.reset);
  const appendChat = useRoomChatStore((s) => s.appendIncoming);
  const appendReaction = useReactionStore((s) => s.add);
  const resetReactions = useReactionStore((s) => s.reset);
  /** GameTable 에서 채팅 패널 열림 여부를 ref 로 넘겨주면 appendChat 가 unreadCount 분기. */
  const chatPanelOpenRef = useRef(false);
  /** D-155 — 음성 신호 받는 쪽(`useVoiceChat`). 방 공지·본인 큐 둘 다 여기로. */
  const voiceHandlers = useRef(new Set<(m: VoiceMessage) => void>());

  /** D-329 — 걸어 둔 다시 묻기를 거두고 횟수를 비운다(성공·방 전환·언마운트). */
  const clearNotAvailableRetry = useCallback(() => {
    const retry = notAvailableRetryRef.current;
    if (retry.timer !== null) clearTimeout(retry.timer);
    retry.timer = null;
    retry.attempts = 0;
  }, []);

  const resync = useCallback(async () => {
    if (!token) return;
    const epoch = epochRef.current;
    try {
      const snap = await roomsApi.resync<ResyncEnvelope<TTable, TPrivate>>(
        token,
        roomId,
      );
      // D-130 — 그 사이 방이 바뀌었다(reset) — 이전 방의 응답이 새 방의 기준점을 올리지 않게 버린다.
      if (epoch !== epochRef.current) return;
      // D-130 — 이미 반영한 공개 이벤트보다 낡은 응답(그 뒤 프레임이 먼저 닿았다)은 버린다. 같은 순번은 적용한다.
      if (snap.eventSeq < lastSeqRef.current) return;
      // 껍데기를 가공하지 않고 그대로 넘긴다 — 게임별 필드 해석은 sink 책임.
      sinkRef.current.applySnapshot(snap);
      // 순번 기준점은 스냅샷이 다시 세운다 (D-124).
      lastSeqRef.current = snap.eventSeq;
      baselineRef.current = true;
      clearNotAvailableRetry();
    } catch (err) {
      if (epoch !== epochRef.current) return;
      // D-329 — 판 상태가 아직 없다(방은 IN_GAME 인데 라운드 시작기가 저장하기 전) — 잠시 뒤 다시 묻는다. 이미 걸어 둔 다시 묻기가
      // 있으면 그것에 맡긴다(마운트·접속 resync 가 함께 404 여도 타이머는 하나).
      if (err instanceof ApiError && err.code === 'RESYNC_NOT_AVAILABLE') {
        const retry = notAvailableRetryRef.current;
        if (retry.timer !== null) return;
        if (retry.attempts < RESYNC_NOT_AVAILABLE_RETRY_MS.length) {
          const delay = RESYNC_NOT_AVAILABLE_RETRY_MS[retry.attempts];
          retry.attempts += 1;
          retry.timer = setTimeout(() => {
            retry.timer = null;
            if (epoch === epochRef.current) void resyncRef.current();
          }, delay);
          return;
        }
      }
      sinkRef.current.setError(errorText(err, RESYNC_FAILED_TEXT));
    }
  }, [token, roomId, clearNotAvailableRetry]);
  /** 다시 묻기 타이머가 부를 최신 resync(렌더마다 갈아 끼운다 — 같은 방·토큰이면 같은 함수). */
  const resyncRef = useRef(resync);
  resyncRef.current = resync;

  useEffect(() => {
    epochRef.current += 1; // resync() 보다 먼저 — 이 앞에 보낸 resync 의 응답은 이제 낡았다
    sinkRef.current.reset(roomId);
    lastSeqRef.current = 0;
    baselineRef.current = false;
    clearNotAvailableRetry();
    resetChat(roomId);
    resetReactions();
    resync();
  }, [roomId, resetChat, resetReactions, resync, clearNotAvailableRetry]);

  useEffect(() => {
    if (!token) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const brokerURL = `${proto}//${window.location.host}/ws`;
    // D-130 — deactivate() 는 비동기라(DISCONNECT 영수증을 기다린다) 정리된 뒤에도 이 소켓의 구독·닫힘 콜백이 한동안 돈다.
    // 그 콜백이 새 방의 상태·연결 표시를 건드리지 않도록 정리된 뒤엔 전부 무시한다. 기준은 `clientRef` 가 아니라 이 지역
    // 플래그다 — 모의 Client 는 activate() 가 onConnect 를 동기로 부르는데 그 시점엔 clientRef 가 아직 비어 있다.
    let disposed = false;

    const client = new Client({
      brokerURL,
      connectHeaders: { Authorization: `Bearer ${token}` },
      reconnectDelay: 2000,
      // D-158 — 하트비트 10초. 서버가 예전엔 0,0 으로 답해 꺼져 있었다 — 망이 바뀌어 죽은 소켓을 몰라 "연결됨"인 채로 멈췄다.
      // 하트비트를 놓치면 닫힘 핸드셰이크를 기다리지 않고 소켓을 버리고 곧바로 다시 붙는다.
      heartbeatIncoming: 10_000,
      heartbeatOutgoing: 10_000,
      discardWebsocketOnCommFailure: true,
      onConnect: () => {
        if (disposed) return;
        setConnected(true);
        // D-130 — 구독을 모두 보낸 뒤에 resync 한다(맨 끝). resync 를 먼저 보내면 서버가 스냅샷을 읽은 뒤·구독을 등록하기 전에
        // 낸 이벤트가 스냅샷에도 프레임에도 없다. 이 순서는 그 틈을 좁힐 뿐 보장은 아니다 — SUBSCRIBE 등록은 서버에서
        // 비동기이고 단순 브로커는 SUBSCRIBE 영수증을 주지 않는다. 남은 틈은 다음 이벤트의 구멍 판정·탭 복귀 resync·
        // (원카드) 해소 없는 창 resync 가 메운다. 그 사이 닿은 프레임보다 낡은 응답은 위에서 버린다.
        client.subscribe(`/topic/room/${roomId}`, (frame) => {
          if (disposed) return;
          const env = JSON.parse(frame.body) as StompEnvelope<unknown>;
          // D-124 — 순번 판정은 여기서만 한다. sink 는 판정이 끝난 이벤트만 받는다.
          const verdict = judgeSeq(lastSeqRef.current, env.seq);
          if (verdict === 'duplicate') return;
          if (!baselineRef.current && verdict !== 'unsequenced') {
            // D-329 — 아직 스냅샷이 없다 — 빈 스토어에 덧칠하지 않고 이 이벤트까지 담은 스냅샷을 청한다(기준점은 그대로 0).
            resync();
            return;
          }
          if (verdict === 'gap') {
            // 놓친 이벤트가 있다 — 권위 스냅샷 재취득(기준점도 스냅샷이 다시 세운다).
            resync();
            return;
          }
          const result = sinkRef.current.applyEvent(env);
          if (result === 'unhandled') {
            // 리듀서 없는 라이프사이클 이벤트 — 권위 스냅샷 재취득. 기준점은 그대로 둔다.
            resync();
            return;
          }
          // 'applied' | 'ignored' — 순번 있는 이벤트면 기준점을 전진시킨다.
          if (verdict === 'next' && typeof env.seq === 'number') lastSeqRef.current = env.seq;
        });
        // 본인 큐는 프레임을 가리지 않고 전량 게임 sink 로 넘긴다 — `ERROR` 까지 포함(D-103).
        // 게임마다 에러 코드가 달라 라벨링 위치가 게임 쪽이어야 하고, 같은 큐인데
        // HAND_DEALT 는 게임이 ERROR 는 훅이 처리하는 비대칭도 없어진다.
        client.subscribe(`/user/queue/room/${roomId}`, (frame) => {
          if (disposed) return;
          const env = JSON.parse(frame.body) as StompEnvelope<unknown>;
          sinkRef.current.applyPrivateEvent(env);
        });
        // Phase 8B — 인-게임 채팅 구독.
        client.subscribe(`/topic/room/${roomId}/chat`, (frame) => {
          if (disposed) return;
          const env = JSON.parse(frame.body) as StompEnvelope<ChatPayload>;
          if (env.type !== 'CHAT') return;
          appendChat(
            {
              eventId: env.eventId,
              ts: env.ts,
              userId: env.payload.userId,
              username: env.payload.username,
              message: env.payload.message,
            },
            chatPanelOpenRef.current,
          );
        });
        // P2(7) — 이모지 반응 구독.
        client.subscribe(`/topic/room/${roomId}/reaction`, (frame) => {
          if (disposed) return;
          const env = JSON.parse(frame.body) as StompEnvelope<{
            fromSeat: number;
            emoji: string;
          }>;
          if (env.type !== 'REACTION') return;
          appendReaction(env.payload.fromSeat, env.payload.emoji);
        });
        // D-155 — 음성 대화 신호(방 공지 JOIN·LEAVE + 본인 큐 OFFER·ANSWER·ICE). 소리는 P2P 라 여기로 오지 않는다.
        const onVoice = (frame: { body: string }) => {
          if (disposed) return;
          const env = JSON.parse(frame.body) as StompEnvelope<VoiceMessage>;
          if (env.type !== 'VOICE') return;
          voiceHandlers.current.forEach((h) => h(env.payload));
        };
        client.subscribe(`/topic/room/${roomId}/voice`, onVoice);
        client.subscribe(`/user/queue/room/${roomId}/voice`, onVoice);
        // 연결/재연결 직후 권위 있는 스냅샷으로 순번 기준점 동기화 — 구독을 모두 보낸 뒤에.
        resync();
      },
      onDisconnect: () => {
        if (!disposed) setConnected(false);
      },
      onStompError: () => {
        if (!disposed) setConnected(false);
      },
      // D-130 — 네트워크 끊김·서버 재시작·배포(1006/1001)는 onDisconnect 가 아니라 이것만 부른다(onDisconnect 는 클라가 먼저
      // DISCONNECT 를 보내 영수증을 받을 때만). 없으면 끊긴 뒤에도 "연결"로 보여 재연결 배너가 안 뜨고 보내기가 조용히 버려졌다.
      onWebSocketClose: () => {
        if (!disposed) setConnected(false);
      },
    });
    client.activate();
    clientRef.current = client;

    // 모바일 백그라운드(앱 전환·화면 잠금) 시 OS 가 소켓을 죽인다. 하트비트(D-158)가 결국 알아채지만 백그라운드에선
    // 타이머가 늦춰지므로 기다리지 않는다. 포그라운드 복귀/네트워크 회복 때
    // 소켓을 즉시 재가동하고 권위 스냅샷으로 화면을 곧바로 최신화(resync 는 REST 라
    // 소켓 상태와 무관). 이렇게 해야 탈주 유예가 끝나기 전에 빠르게 재접속된다.
    // D-273 — 다시 붙이기 전에 방 화면 재동기화(관전 목록 복귀 — `setResumeGate`)를 기다린다. 숨긴 탭이 스스로 끊었든 휴대폰이 잃었든
    // 진행 중인 판의 관전자는 이미 관전 목록에서 빠졌을 수 있다. 기다리는 사이 다시 숨겨져도 붙인다 — 그래야 서버가 다시 받은 자리에
    // 세션이 있고, 다시 오래 숨기면 아래 감시가 또 끊는다.
    const onResume = () => {
      if (document.visibilityState !== 'visible') return;
      void runResumeGate().then(() => {
        if (disposed) return;
        client.activate(); // 이미 active 면 no-op, 끊겼으면 재연결을 앞당김
        resync();
      });
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('online', onResume);
    // D-273 — 오래 숨긴 탭은 스스로 끊어 운영 서버가 잠들게 한다. 다시 보이면 위 onResume 이 다시 붙이고 resync 한다.
    const stopIdleWatch = watchHiddenIdle(() => {
      if (!disposed) void client.deactivate();
    });

    return () => {
      disposed = true;
      stopIdleWatch();
      // 언마운트·전환·토큰 변경 — 이미 날아간 resync 의 늦은 응답(언마운트 직전에 보낸 것 포함)도 이제 낡았다.
      epochRef.current += 1;
      clearNotAvailableRetry();
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('online', onResume);
      client.deactivate();
      clientRef.current = null;
      setConnected(false);
    };
  }, [token, roomId, resync, clearNotAvailableRetry]);

  const sendAction = useCallback(
    (action: Record<string, unknown>): boolean => {
      const client = clientRef.current;
      // 보냈는지 돌려준다 — 끊긴 사이에 누른 수는 보내지 못하므로 게임판이 "응답 대기"를 걸지 않게(담바둑 S3 리뷰).
      if (!client?.connected) return false;
      client.publish({
        destination: `/app/room/${roomId}/action`,
        body: JSON.stringify(action),
      });
      return true;
    },
    [roomId],
  );

  /**
   * D-229 — 상태를 바꾸지 않는 미리보기(`/app/room/{id}/preview`, 서버 포트 ⑧). 게임 중립 — 무엇을 보낼지는 게임판이 정한다. 서버는
   * 받을 수 없는 프레임을 ERROR 없이 버리고, 게임이 걸러 준 순번 없는 공개 이벤트만 방 토픽으로 낸다.
   */
  const sendPreview = useCallback(
    (preview: Record<string, unknown>) => {
      const client = clientRef.current;
      if (!client?.connected) return;
      client.publish({
        destination: `/app/room/${roomId}/preview`,
        body: JSON.stringify(preview),
      });
    },
    [roomId],
  );

  const sendChat = useCallback(
    (message: string) => {
      const client = clientRef.current;
      if (!client?.connected) return;
      const trimmed = message.trim();
      if (!trimmed) return;
      client.publish({
        destination: `/app/room/${roomId}/chat`,
        body: JSON.stringify({ message: trimmed.slice(0, 500) }),
      });
    },
    [roomId],
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      const client = clientRef.current;
      if (!client?.connected) return;
      client.publish({
        destination: `/app/room/${roomId}/reaction`,
        body: JSON.stringify({ emoji }),
      });
    },
    [roomId],
  );

  const sendVoice = useCallback(
    (signal: VoiceSignal) => {
      const client = clientRef.current;
      if (!client?.connected) return;
      client.publish({ destination: `/app/room/${roomId}/voice`, body: JSON.stringify(signal) });
    },
    [roomId],
  );

  const subscribeVoice = useCallback((handler: (m: VoiceMessage) => void) => {
    voiceHandlers.current.add(handler);
    return () => {
      voiceHandlers.current.delete(handler);
    };
  }, []);

  return {
    connected,
    sendAction,
    sendPreview,
    sendChat,
    sendReaction,
    sendVoice,
    subscribeVoice,
    chatPanelOpenRef,
    requestResync: resync,
  };
}
