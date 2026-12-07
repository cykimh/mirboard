/**
 * Phase 18(#3, D-74) — 게임별 외부 규칙 위키 링크. 게임 카탈로그 API 는
 * 변경하지 않고(계약 불변) 클라 측에서만 게임 id → 위키 URL 을 매핑한다.
 * 맵에 없는 게임은 링크를 노출하지 않는다. D-374 — 메인 게임 카드의 "자세히" 는 뺐고, 게임 방법 팝업(`LazyTutorialDialog` →
 * `TutorialDialog` 의 "자세한 규칙")에서만 연다.
 */
const GAME_WIKI_URL: Record<string, string> = {
  tichu: 'https://en.wikipedia.org/wiki/Tichu',
  // 스컬킹은 영문 위키백과에 문서가 없다(2026-08 확인, `Skull_King` → 404). BGG 를 쓴다.
  skull_king: 'https://boardgamegeek.com/boardgame/150145/skull-king',
  // 원카드는 한국식 하우스 룰 게임이라 영문 문서가 없다. 나무위키 '원카드' 문서(퍼센트 인코딩).
  one_card: 'https://namu.wiki/w/%EC%9B%90%EC%B9%B4%EB%93%9C',
  // 얏추(코드 이름 yacht, D-207)는 나무위키 '요트(주사위 게임)' 문서(퍼센트 인코딩). 특정 상표 게임 문서가 아니라 일반 주사위 게임 문서다.
  yacht: 'https://namu.wiki/w/%EC%9A%94%ED%8A%B8(%EC%A3%BC%EC%82%AC%EC%9C%84%20%EA%B2%8C%EC%9E%84)',
  // 오목은 렌주 금수를 쓰므로 렌주 규칙이 함께 있는 나무위키 '오목' 문서.
  omok: 'https://namu.wiki/w/%EC%98%A4%EB%AA%A9',
  // 윷마당은 전통 윷놀이 위에 카드를 얹은 독창 게임 — 바탕 규칙(판·윷 결과·업기·잡기)은 나무위키 '윷놀이' 문서.
  yut_madang: 'https://namu.wiki/w/%EC%9C%B7%EB%86%80%EC%9D%B4',
};

export function gameWikiUrl(gameId: string): string | undefined {
  return GAME_WIKI_URL[gameId.toLowerCase()];
}
