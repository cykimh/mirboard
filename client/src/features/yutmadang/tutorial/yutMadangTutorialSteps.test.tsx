import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { YUT_MADANG_TUTORIAL_STEPS } from './yutMadangTutorialSteps';
import { loadTutorial } from '@/features/tutorial/gameTutorials';
import { YUT_MADANG_TUTORIAL } from './yutMadangTutorial';

/** 룰을 바꾸면 여기가 먼저 빨개진다 — 핵심 문구를 붙잡는다(`docs/rules-yutmadang.md`). */
describe('윷마당 튜토리얼', () => {
  const all = () =>
    YUT_MADANG_TUTORIAL_STEPS.map((step) => {
      const { container, unmount } = render(<>{step.body}</>);
      const t = container.textContent ?? '';
      unmount();
      return t;
    }).join('\n');

  it('레지스트리에 등록돼 있고 판 토큰을 푼다', async () => {
    await expect(loadTutorial('YUT_MADANG')).resolves.toBe(YUT_MADANG_TUTORIAL);
    expect(YUT_MADANG_TUTORIAL.seenKey).toBe('mirboard.tutorial.yutmadang.seen.v1');
    expect(YUT_MADANG_TUTORIAL.bodyClassName?.split(' ')).toContain('ym-tokens');
  });

  it('말 수·빽도·업기·잡기·지름길·카드 얻기와 쓰기·차례 전체 시간을 설명한다', () => {
    const t = all();
    for (const phrase of ['2인 4개, 3~4인 3개', '빽도', '업혀서', '잡아서', '지름길', '정확히 멈추면', '한 장', '한 차례 전체', '참먹이를 지나면', '장수와 갈래만', '[쓰기]']) {
      expect(t).toContain(phrase);
    }
  });

  it('D-382 — 힘 게이지와 낙을 한 줄씩 설명한다', () => {
    const t = all();
    for (const phrase of ['힘을 모아요', '떼는 순간의 힘', '낙 위험', '그 던지기를 잃어요']) expect(t).toContain(phrase);
  });

  it('카드 그림은 누를 수 없는 작은 그림이다', () => {
    const { container } = render(<>{YUT_MADANG_TUTORIAL_STEPS[4].body}</>);
    expect(container.querySelectorAll('button')).toHaveLength(0);
    expect(container.querySelectorAll('.ym-card')).toHaveLength(3);
  });
});
