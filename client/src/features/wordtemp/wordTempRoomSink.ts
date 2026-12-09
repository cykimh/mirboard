import type { RoomEventSink } from '@/ws/roomEventSink';
import { errorText } from '@/ws/errorLabels';
import type { StompEnvelope } from '@/types/stomp';
import type { FlagAcceptedPayload, HintVoidPayload, VoidReason, WordTempPrivateView, WordTempTableView } from '@/types/wordtemp';
import { showToast } from '@/components/toast/toastStore';
import { playCues } from '@/features/sound/tableSfx';
import { wordTempCues } from './wordTempSfx';
import { useWordTempStore } from './wordTempStore';
import { playSignatureMoments } from '@/features/sound/signatureVoice';
import { wordTempSignatureMoments } from './wordTempSignature';

interface ErrorPayload {
  code: string;
  message: string;
}

/** 서버 거절 사유(낱말 온도 `RejectionReason`, `docs/rules-wordtemp.md` §5) → 문구. 게임 중립 코드(BUSY 등)는 공용 표가 맡는다. */
const ERROR_LABEL: Record<string, string> = {
  MATCH_OVER: '이미 끝난 판이에요.',
  NOT_YOUR_PHASE: '지금은 낼 수 없어요.',
  BAD_CHOICE: '고를 수 없는 낱말이에요.',
  ALREADY_CHOSEN: '이미 낱말을 골랐어요.',
  HINT_FORMAT: '힌트는 한글 낱말 1~10자로 내 주세요.',
  HINT_IS_ANSWER: '정답이 들어간 낱말은 힌트로 낼 수 없어요.',
  HINT_INSIDE_ANSWER: '정답 안에 들어 있는 낱말은 힌트로 낼 수 없어요.',
  HINT_BLOCKED: '쓸 수 없는 낱말이에요. 다른 낱말로 내 주세요.',
  HINT_DUPLICATE: '이미 낸 힌트예요.',
  HINT_LIMIT: '이번 차수의 힌트를 다 냈어요.',
  SCORING_IN_PROGRESS: '앞 힌트를 채점하는 중이에요. 잠깐만요.',
  UNKNOWN_WORD: '아직 모르는 낱말이에요. 다른 낱말로 내 주세요.',
  // 판당 실시간 채점 한도(서버 D-325·D-326 쪽 새 사유) — 표에 있는 낱말은 계속 받는다.
  LIVE_LIMIT: '이번 판의 새 낱말 채점 한도를 다 썼어요 — 미리 채점된 낱말만 받아요',
  NO_HINTS_YET: '힌트를 하나 이상 내야 끝낼 수 있어요.',
  GUESS_FORMAT: '답은 한글 낱말 1~10자로 내 주세요.',
  ALREADY_GUESSED: '이번 차수에는 이미 답을 냈어요.',
  FLAG_UNKNOWN_HINT: '온도가 나온 힌트만 알릴 수 있어요.',
  FLAG_DUPLICATE: '이미 알려 주신 힌트예요.',
  FLAG_LIMIT: '이번 판에 알릴 수 있는 횟수를 다 썼어요.',
};

/**
 * 거절돼도 낱말 자체는 아직 판정받지 못한 사유 — 보낸 힌트를 입력란에 되돌려 넣는다(D-327, 보낼 때 입력란이 비워진다). 채점기가 쓸 수
 * 없다고 본 낱말(`NOT_A_NOUN`)·정답과 겹침·중복처럼 그 낱말이 안 되는 사유는 되돌리지 않는다(그대로 다시 내면 또 안 된다).
 */
const RESTORE_HINT_CODES: ReadonlySet<string> = new Set(['UNKNOWN_WORD', 'LIVE_LIMIT', 'SCORING_IN_PROGRESS', 'BUSY']);

/** 채점 결과로 무효가 된 힌트(§6.2) — 거절이 아니라 안내다. 개수는 서버가 돌려줬다. 앞에 그 낱말을 붙여 보인다(D-327). */
const VOID_LABEL: Record<VoidReason, string> = {
  // 코드 이름은 옛 이름 그대로지만 "명사가 아니다"는 뜻이 아니다(D-323) — 채점기가 힌트로 쓸 수 없다고 본 낱말 전부다.
  NOT_A_NOUN: '채점기가 이 낱말은 힌트로 쓸 수 없다고 봤어요. 개수는 돌려드렸으니 다른 낱말로 내 주세요.',
  SCORING_FAILED: '채점이 늦어졌어요. 다시 내 주세요.',
};

/**
 * 낱말 온도용 {@link RoomEventSink} — 모듈 상수이고 각 메서드는 호출 시점에 `useWordTempStore.getState()` 를 읽는다(D-103).
 *
 * <p>본인 큐에는 내 후보(`WORD_CANDIDATES`)·내 답(`GUESS_ACCEPTED`)·내 신고(`FLAG_ACCEPTED`, D-323)·`ERROR` 만 온다(순번 없음, D-126) — 힌트와 온도는 D-320 뒤로 공개
 * 토픽으로 모두에게 간다. 방 락 경합(`BUSY`)은 보낸 것을 한 번 다시 보내고(게임판이 신호를 본다), 그 밖의 거절·무효 안내는 화면 위
 * 안내(`FloatingNotice`, D-269)로 띄운다.
 */
export const wordTempRoomSink: RoomEventSink<WordTempTableView, WordTempPrivateView> = {
  reset(roomId) {
    useWordTempStore.getState().reset(roomId);
  },

  applySnapshot(snap) {
    useWordTempStore.getState().applySnapshot(snap);
  },

  applyEvent(envelope) {
    const before = useWordTempStore.getState();
    const result = before.applyEvent(envelope);
    // D-267 — 효과음은 실제로 적용한 공개 이벤트에서만(스냅샷은 applySnapshot 길이라 울리지 않는다).
    if (result === 'applied') playCues(wordTempCues(envelope, before, useWordTempStore.getState()));
    // D-388 — 시그니처 사운드(정답 맞힘·판 끝 1위).
    if (result === 'applied') playSignatureMoments(wordTempSignatureMoments(envelope));
    // 무효가 된 힌트(D-320 — 공개 이벤트) — 낸 사람(출제자)에게만 이유를 안내로 띄운다. 남들은 줄이 사라지는 것만 본다.
    if (result === 'applied' && envelope.type === 'HINT_VOID') {
      const p = envelope.payload as HintVoidPayload;
      const now = useWordTempStore.getState();
      if (now.mySeat >= 0 && p.seat === now.mySeat) {
        useWordTempStore.setState((st) => ({
          errorMessage: voidNotice(p),
          errorSeq: st.errorSeq + 1,
          errorSticky: false,
        }));
        // 채점이 늦어 무효가 된 낱말은 그 낱말 탓이 아니다 — 입력란에 되돌려 넣어 바로 다시 낼 수 있게(D-327).
        if (p.reason === 'SCORING_FAILED') now.restoreHint(p.text);
      }
    }
    return result;
  },

  applyPrivateEvent(envelope: StompEnvelope<unknown>) {
    const store = useWordTempStore.getState();
    if (envelope.type === 'ERROR') {
      const p = envelope.payload as ErrorPayload;
      if (p.code === 'BUSY' && store.noteBusy()) return;
      // D-327 — 화면이 마감 직전에 스스로 낸 답이 거절됐다(대개 마감이 먼저 닿았다) — 문구 없이 패스로 본다.
      if (store.sending?.auto) {
        store.autoGuessRejected();
        return;
      }
      // 보낸 힌트가 판정받지 못하고 거절됐다 — 입력란에 되돌려 넣는다(문구는 그대로 띄운다).
      if (RESTORE_HINT_CODES.has(p.code) && store.sending?.action['@action'] === 'SUBMIT_HINT') store.restoreHint();
      store.setError(errorText(p.code, p.message, ERROR_LABEL));
      return;
    }
    store.applyPrivate(envelope.type, envelope.payload);
    // D-323 — 내 "온도가 이상해요"를 받았다. 버튼을 누른 뒤의 짧은 안내라 토스트로(D-157).
    if (envelope.type === 'FLAG_ACCEPTED') {
      const p = envelope.payload as FlagAcceptedPayload;
      if (store.mySeat >= 0 && p.seat === store.mySeat) {
        showToast(`'${p.text}' 온도가 이상하다고 알렸어요. 고마워요!${p.left <= 3 ? ` (이번 판 ${p.left}번 남음)` : ''}`);
      }
    }
  },

  setError(message) {
    useWordTempStore.getState().setError(message, true); // resync 실패는 지속 상태 — 자동으로 닫지 않는다(D-269)
  },
};

/** 무효 안내 — "'짠맛' — 채점이 늦어졌어요. …"(D-327: 어느 낱말인지 말한다 — 여러 개를 이어 냈으면 헷갈렸다). */
function voidNotice(p: HintVoidPayload): string {
  return `'${p.text}' — ${VOID_LABEL[p.reason] ?? VOID_LABEL.SCORING_FAILED}`;
}

export { ERROR_LABEL as wordTempErrorLabels, VOID_LABEL as wordTempVoidLabels, voidNotice as wordTempVoidNotice };
