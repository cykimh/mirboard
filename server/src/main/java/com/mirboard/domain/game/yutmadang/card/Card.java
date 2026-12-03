package com.mirboard.domain.game.yutmadang.card;

/** 윷마당 카드 16장 (`docs/rules-yutmadang.md` §9). id 는 이름 로마자 — 화면 이름은 {@link #label()}. */
public enum Card {
    OGOKBAP("오곡밥", Rarity.COMMON, Timing.PRE),
    JWIBULNORI("쥐불놀이", Rarity.COMMON, Timing.PRE),
    DEOWIPALGI("더위팔기", Rarity.RARE, Timing.POST),
    YEONNALLIGI("연날리기", Rarity.COMMON, Timing.MOVE),
    NEOLTTWIGI("널뛰기", Rarity.COMMON, Timing.PRE),
    GANGGANGSULLAE("강강술래", Rarity.RARE, Timing.PRE),
    JIREUMGIL("지름길 열쇠", Rarity.COMMON, Timing.MOVE),
    JULDARIGI("줄다리기", Rarity.COMMON, Timing.PRE),
    JANGSEUNG("장승", Rarity.COMMON, Timing.PRE),
    KKACHI("까치 소식", Rarity.RARE, Timing.PRE),
    BUJEOK("부적", Rarity.COMMON, Timing.PRE),
    SUMBAKKOKJIL("숨바꼭질", Rarity.COMMON, Timing.PRE),
    AENGMAGI("액막이", Rarity.COMMON, Timing.HELD),
    BOKJUMEONI("복주머니", Rarity.UNDERDOG, Timing.PRE),
    CHAMMEOGI("참먹이", Rarity.RARE, Timing.MOVE),
    GOSSAUM("고싸움", Rarity.RARE, Timing.PRE);

    /** 나오는 비율 등급(§8.1). */
    public enum Rarity {
        COMMON, RARE, UNDERDOG
    }

    /**
     * 쓰는 때(§8.3). {@code PRE} 던지기 전 · {@code POST} 던진 뒤(따로 쓰기 — 더위팔기) · {@code MOVE} 던진 뒤(첫 이동에 붙이기) ·
     * {@code HELD} 지녀 두기(저절로).
     */
    public enum Timing {
        PRE, POST, MOVE, HELD
    }

    private final String label;
    private final Rarity rarity;
    private final Timing timing;

    Card(String label, Rarity rarity, Timing timing) {
        this.label = label;
        this.rarity = rarity;
        this.timing = timing;
    }

    public String label() {
        return label;
    }

    public Rarity rarity() {
        return rarity;
    }

    public Timing timing() {
        return timing;
    }
}
