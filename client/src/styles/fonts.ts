/**
 * D-361 — 제목·버튼 글꼴 Jua(한 굵기, `font-display`·app-pop.css `--font-display`). 게임판은 쓰지 않는다.
 *
 * @font-face 87개(조각마다 unicode-range 목록, gzip 약 13KB)를 첫 화면 CSS(styles/index.css)에 넣으면 모든 화면이 그만큼 늦게 그려진다.
 * 그래서 main.tsx 가 그린 뒤 이 모듈을 불러와(`import('./styles/fonts')`) Vite 가 따로 받는 CSS 로 낸다. 글꼴이 오기 전에는 대체 글꼴로
 * 그리고 바뀐다(font-display: swap). 조각은 그 글자가 쓰일 때만 받는다. woff 예비 형식은 vite.config 의 플러그인이 걷는다.
 */
import '@fontsource/jua/400.css';
