import type { RoomEventSink } from '@/ws/roomEventSink';
import { errorText } from '@/ws/errorLabels';
import type { StompEnvelope } from '@/types/stomp';
import type { YutMadangPrivateView, YutMadangTableView } from '@/types/yutmadang';
import { playCues } from '@/features/sound/tableSfx';
import { playVoice } from '@/features/sound/voiceClips';
import { motionReduced, useCardAnimStore } from '@/features/theme/cardAnimStore';
import { yutMadangCues, yutMadangErrorCues, yutMadangSfxSeat, yutMadangVoice } from './yutMadangSfx';
import { useYutMadangStore } from './yutMadangStore';
import { playSignatureMoments } from '@/features/sound/signatureVoice';
import { isSignatureShout, yutMadangSignatureMoments } from './yutMadangSignature';

/** 서버 거절 사유(윷마당 `RejectionReason`, 룰 §5.6) → 사용자 문구. 게임 중립 코드는 공용 표가 맡는다. */
const ERROR_LABEL: Record<string, string> = {
  MATCH_OVER: '이미 끝난 판이에요.',
  NOT_YOUR_TURN: '아직 내 차례가 아니에요.',
  WRONG_PHASE: '지금은 그 일을 할 때가 아니에요.',
  PENDING_CHOICE: '먼저 고를 것이 있어요.',
  NO_CHOICE: '고를 것이 없어요.',
  MUST_THROW: '먼저 윷을 던져야 해요.',
  NO_THROW_LEFT: '더 던질 수 없어요.',
  BAD_RESULT: '그 결과는 이미 썼어요.',
  BAD_PIECE: '그 말은 움직일 수 없어요.',
  BAD_PICK: '그 카드는 고를 수 없어요.',
  CARD_NOT_IN_HAND: '손에 없는 카드예요.',
  CARD_TIMING: '지금은 그 카드를 쓸 때가 아니에요.',
  CARD_ALREADY_USED: '카드는 한 차례에 한 장만 쓸 수 있어요.',
  CARD_TARGET: '그 대상에는 쓸 수 없어요.',
  INVALID_ACTION: '할 수 없는 동작이에요.',
};

/**
 * 윷마당용 {@link RoomEventSink} — 모듈 상수, 메서드마다 호출 시점에 `getState()` 를 읽는다(D-103). 비공개 큐에는 제시 카드·내 손·쓸 수 있는
 * 카드·거절이 온다.
 */
export const yutMadangRoomSink: RoomEventSink<YutMadangTableView, YutMadangPrivateView> = {
  reset(roomId) {
    useYutMadangStore.getState().reset(roomId);
  },

  applySnapshot(snap) {
    useYutMadangStore.getState().applySnapshot(snap);
  },

  applyEvent(envelope) {
    const before = useYutMadangStore.getState();
    const result = before.applyEvent(envelope);
    if (result === 'applied') {
      // D-378 — 판이 말 이동을 연출하면(연출 켬·동작 줄이기 아님) 이동 소리를 도착 시각에 맞춘다.
      const motion = useCardAnimStore.getState().enabled && !motionReduced();
      playCues(yutMadangCues(envelope, before, useYutMadangStore.getState(), yutMadangSfxSeat(), motion));
      // D-371 — 윷·모·빽도 외침(모두가 듣는다). 실제 이벤트에만 — 스냅샷은 이 길을 지나지 않는다.
      // D-388 — 윷·모는 던진 사람의 시그니처 사운드(없으면 같은 외침)로, 판 끝 1위도 — `yutMadangSignature` 가 정한다. 빽도만 여기서.
      const shout = yutMadangVoice(envelope);
      if (shout && !isSignatureShout(shout.key)) playVoice(shout.key, { delayMs: shout.delayMs });
      playSignatureMoments(yutMadangSignatureMoments(envelope));
    }
    return result;
  },

  applyPrivateEvent(envelope: StompEnvelope<unknown>) {
    const store = useYutMadangStore.getState();
    if (envelope.type === 'ERROR') {
      const p = envelope.payload as { code: string; message: string };
      store.clearPending();
      store.setError(errorText(p.code, p.message, ERROR_LABEL));
      playCues(yutMadangErrorCues(p.code));
      return;
    }
    store.applyPrivate(envelope.type, envelope.payload);
  },

  setError(message) {
    useYutMadangStore.getState().setError(message, true);
  },
};

export { ERROR_LABEL as yutMadangErrorLabels };
