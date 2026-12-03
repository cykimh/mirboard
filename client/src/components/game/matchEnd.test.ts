import { describe, expect, it } from 'vitest';
import { MATCH_END_BACK, MATCH_END_EXIT, matchEndTitle, matchOutcomeCue } from './matchEnd';
import type { MatchEndView, OutcomeCue } from './matchEnd';

/** D-336 — 판 끝 제목·승패음 표 하나(설계 §5.3). 결과 카드의 모양은 게임마다, 제목·소리·버튼 이름은 여기 한 곳. */
const v = (over: Partial<MatchEndView>): MatchEndView => ({
  spectator: false,
  draw: false,
  ranked: false,
  won: false,
  rank: null,
  ...over,
});

describe('matchEndTitle · matchOutcomeCue', () => {
  it.each<[string, Partial<MatchEndView>, string, OutcomeCue | null]>([
    ['1:1·팀전 이김', { won: true }, '이겼어요!', 'match.win'],
    ['1:1·팀전 짐', { won: false }, '졌어요', 'match.lose'],
    ['비김', { draw: true }, '비겼어요', 'match.draw'],
    ['순위전 1위', { ranked: true, rank: 1, won: true }, '1위!', 'match.win'],
    ['순위전 2위', { ranked: true, rank: 2 }, '2위', 'match.draw'],
    ['순위전 4위', { ranked: true, rank: 4 }, '4위', 'match.draw'],
    ['관전자', { spectator: true }, '판이 끝났어요', null],
  ])('%s', (_label, over, title, cue) => {
    expect(matchEndTitle(v(over))).toBe(title);
    expect(matchOutcomeCue(v(over))).toBe(cue);
  });

  it('순위전에서 순위가 없으면(빠짐·탈주) "판이 끝났어요"이고 승패음이 없다', () => {
    expect(matchEndTitle(v({ ranked: true, rank: null }))).toBe('판이 끝났어요');
    expect(matchOutcomeCue(v({ ranked: true, rank: null }))).toBeNull();
  });

  it('순위가 JSON 에서 빠져(undefined) 와도 "undefined위" 가 되지 않는다', () => {
    const missing = { ...v({ ranked: true }), rank: undefined } as unknown as MatchEndView;
    expect(matchEndTitle(missing)).toBe('판이 끝났어요');
    expect(matchOutcomeCue(missing)).toBeNull();
  });

  it('관전자는 비김이어도 "판이 끝났어요"', () => {
    expect(matchEndTitle(v({ spectator: true, draw: true }))).toBe('판이 끝났어요');
    expect(matchOutcomeCue(v({ spectator: true, draw: true }))).toBeNull();
  });

  it('비김은 순위보다 먼저 — 순위전 1위끼리 비기면 "비겼어요"', () => {
    expect(matchEndTitle(v({ ranked: true, rank: 1, won: true, draw: true }))).toBe('비겼어요');
    expect(matchOutcomeCue(v({ ranked: true, rank: 1, won: true, draw: true }))).toBe('match.draw');
  });

  it('버튼 이름은 "대기실로"·"나가기"', () => {
    expect(MATCH_END_BACK).toBe('대기실로');
    expect(MATCH_END_EXIT).toBe('나가기');
  });
});
