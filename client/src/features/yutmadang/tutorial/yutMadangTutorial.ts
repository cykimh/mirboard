import type { GameTutorial } from '@/features/tutorial/types';
import { YUT_MADANG_TOKENS_CLASS } from '../yutMadangTheme';
import { YUT_MADANG_TUTORIAL_STEPS } from './yutMadangTutorialSteps';

/** 윷마당 튜토리얼 선언(D-121). 다이얼로그는 body 포털이라 판 토큰을 본문에 푼다. */
export const YUT_MADANG_TUTORIAL: GameTutorial = {
  steps: YUT_MADANG_TUTORIAL_STEPS,
  description: '윷마당 기본 규칙 안내 튜토리얼',
  seenKey: 'mirboard.tutorial.yutmadang.seen.v1',
  bodyClassName: YUT_MADANG_TOKENS_CLASS,
};
