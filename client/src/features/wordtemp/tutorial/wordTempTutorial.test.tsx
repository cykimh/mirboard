import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GAME_TUTORIAL_LOADERS, loadTutorial } from '@/features/tutorial/gameTutorials';
import { BOIL_FROM, HOT_FROM, WARM_FROM } from '../wordTempMath';
import { useWordTempStore } from '../wordTempStore';
import { WORD_TEMP_TUTORIAL } from './wordTempTutorial';
import { TUTORIAL_FLOORS, WORD_TEMP_TUTORIAL_STEPS } from './wordTempTutorialSteps';

/** 룰을 바꾸면 여기가 먼저 빨개진다 — 핵심 문구를 붙잡는다(`docs/rules-wordtemp.md`). */
describe('낱말 온도 튜토리얼', () => {
  const text = (i: number) => {
    const { container, unmount } = render(<>{WORD_TEMP_TUTORIAL_STEPS[i].body}</>);
    const t = container.textContent ?? '';
    unmount();
    return t;
  };
  const all = () => WORD_TEMP_TUTORIAL_STEPS.map((_, i) => text(i)).join('\n');
  afterEach(() => act(() => useWordTempStore.getState().reset('r0')));

  it('레지스트리에 등록돼 있다(D-121·D-363) — 고유한 열람 키, 판 토큰 클래스', async () => {
    await expect(loadTutorial('WORD_TEMP')).resolves.toBe(WORD_TEMP_TUTORIAL);
    await expect(loadTutorial('word_temp')).resolves.toBe(WORD_TEMP_TUTORIAL);
    expect(WORD_TEMP_TUTORIAL.seenKey).toBe('mirboard.tutorial.wordtemp.seen.v1');
    expect(WORD_TEMP_TUTORIAL.bodyClassName?.split(' ')).toContain('wt-tokens');
    const all = await Promise.all(Object.keys(GAME_TUTORIAL_LOADERS).map((id) => loadTutorial(id)));
    const keys = all.map((t) => t!.seenKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('여섯 단계 — 온도·차례·힌트·기준 온도·점수·약속(D-320)', () => {
    expect(WORD_TEMP_TUTORIAL_STEPS).toHaveLength(6);
    const t = all();
    for (const phrase of [
      '온도 0~100°', '40~74°', '75~95°', '96° 이상', '모두가 한 번씩 출제자', '5차', '10개까지', '낼 때마다 모두에게',
      '그 자리에서 추리', '채점 중…', '1차 60° · 2차 65° · 3차 70° · 4차 75° · 5차 80°', '기준을 못 넘기면', '이번 차수 점수는 없어요',
      '답 하나', '한꺼번에 공개', '정답 점수', '1차부터 4·4·3·3·2점', '일찍 맞힐수록 더', '차수 점수', '1차부터 1·1·2·2·3점',
      '라운드 번호만큼 곱해져요', '공동 순위', '최하위',
    ]) {
      expect(t, phrase).toContain(phrase);
    }
    // 예전 규칙(나만 보는 온도·가장 높은 하나만 공개)의 문구가 남아 있지 않다
    for (const gone of ['나에게만', '온도가 가장 높은 하나', '최저 온도', '차수 번호만큼', '+1점']) expect(t).not.toContain(gone);
  });

  it('기준 온도는 판의 값(스토어)이 있으면 그것으로, 없으면(대기실에서 처음 열 때) 운영 기본값으로 그린다(D-327)', () => {
    act(() => useWordTempStore.getState().reset('r0'));
    expect(text(3)).toContain(TUTORIAL_FLOORS.map((f, i) => `${i + 1}차 ${f}°`).join(' · '));
    act(() => useWordTempStore.setState({ floors: [50, 55, 60, 65, 70] }));
    expect(text(3)).toContain('1차 50° · 2차 55° · 3차 60° · 4차 65° · 5차 70°');
    // 차수 수와 차수 점수(D-334)도 판의 값을 따른다
    act(() => useWordTempStore.setState({ floors: [60, 65, 70] }));
    expect(text(1)).toContain('최대 3차');
    expect(text(4)).toContain('1차부터 1·1·2점');
    expect(text(4)).toContain('1차부터 4·4·3점'); // 정답 점수도 같은 방식으로 앞에서부터(D-367)
  });

  it('기준 온도 단계 — 추리 30초·맞히면 출제 점수 없음·힌트 0개면 차례 끝·[이상해요](판에는 영향 없음)', () => {
    const t = text(3);
    for (const phrase of ['추리는 30초', '누가 맞히면 출제자는 그 차수 0점', '하나도 안 내면', '[이상해요]', '판에는 영향 없음', '그대로 나가요']) {
      expect(t, phrase).toContain(phrase);
    }
  });

  it('사회적 약속 한 줄 — 채팅으로 정답을 알려 주지 않기(룰 §12)', () => {
    expect(text(5)).toContain('채팅으로 정답을 알려 주지 않기');
  });

  it('튜토리얼의 띠 경계가 화면이 쓰는 값과 같다(최저 온도는 서버가 준다 — 문구는 룰 §3.4)', () => {
    expect([WARM_FROM, HOT_FROM, BOIL_FROM]).toEqual([40, 75, 96]);
  });

  it('단계마다 룰 문서 근거(§)가 있다', () => {
    for (const s of WORD_TEMP_TUTORIAL_STEPS) expect(s.source).toMatch(/§/);
  });
});
