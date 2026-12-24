"use client";

import { useId, type ReactNode } from "react";
import { cx } from "@/components/ui";

/**
 * Product pictures. A product with an uploaded photo shows the photo; any other
 * product shows a drawing of its type (shirt, jeans, sneaker…) in the variation's
 * colour. The drawings are illustrations, not photos of real stock.
 */

export type ArtKind =
  | "shirt"
  | "shirt-short"
  | "tee"
  | "vneck"
  | "polo"
  | "jeans"
  | "trousers"
  | "cargo"
  | "joggers"
  | "oxford"
  | "loafer"
  | "heel"
  | "sandal"
  | "sneaker"
  | "hightop"
  | "trainer"
  | "slide"
  | "flipflop"
  | "slipper"
  | "belt"
  | "cap"
  | "socks"
  | "tie"
  | "tote"
  | "tag";

const BY_NAME: [RegExp, ArtKind][] = [
  [/polo/i, "polo"],
  [/v-?neck/i, "vneck"],
  [/\btee\b|t-?shirt/i, "tee"],
  [/short-?sleeve|linen/i, "shirt-short"],
  [/shirt|blouse/i, "shirt"],
  [/cargo/i, "cargo"],
  [/jogger|track/i, "joggers"],
  [/jean|denim/i, "jeans"],
  [/chino|trouser|pant|slack/i, "trousers"],
  [/heel|pump/i, "heel"],
  [/sandal/i, "sandal"],
  [/loafer|moccasin/i, "loafer"],
  [/high-?top/i, "hightop"],
  [/running|trainer|runner/i, "trainer"],
  [/sneaker|low-?top|canvas shoe/i, "sneaker"],
  [/slide/i, "slide"],
  [/flip-?flop/i, "flipflop"],
  [/slipper/i, "slipper"],
  [/oxford|derby|brogue|shoe|boot/i, "oxford"],
  [/belt/i, "belt"],
  [/\bcap\b|\bhat\b/i, "cap"],
  [/sock/i, "socks"],
  [/\btie\b/i, "tie"],
  [/bag|tote|purse/i, "tote"],
];

const BY_CATEGORY: Record<string, ArtKind> = {
  shirts: "shirt",
  "t-shirts": "tee",
  jeans: "jeans",
  trousers: "trousers",
  shoes: "oxford",
  sneakers: "sneaker",
  slippers: "slide",
  accessories: "tote",
};

/** Which drawing fits a product, from its name, then its category. */
export function artKindFor(name: string, category?: string): ArtKind {
  for (const [re, kind] of BY_NAME) if (re.test(name)) return kind;
  return BY_CATEGORY[(category ?? "").trim().toLowerCase()] ?? "tag";
}

/* ───────── colour helpers ───────── */

function rgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const n = Number.parseInt(h, 16);
  return Number.isNaN(n) ? [138, 138, 138] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(hex: string, to: string, t: number): string {
  const a = rgb(hex);
  const b = rgb(to);
  return `#${a
    .map((v, i) =>
      Math.round(v + (b[i] - v) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

interface Ink {
  base: string;
  /** Fill for the main shapes: the colour, or a print pattern. */
  fill: string;
  edge: string;
  deep: string;
  accent: string;
}

function inks(hex: string, fill: string): Ink {
  const l = luminance(hex);
  const dark = l < 0.05;
  return {
    base: hex,
    fill,
    edge: dark ? mix(hex, "#ffffff", 0.38) : mix(hex, "#000000", 0.4),
    deep: dark ? mix(hex, "#ffffff", 0.16) : mix(hex, "#000000", 0.58),
    accent: l > 0.6 ? mix(hex, "#000000", 0.22) : mix(hex, "#ffffff", 0.6),
  };
}

const SHADE = { fill: "#000", opacity: 0.1 } as const;
const SHINE = { fill: "#fff", opacity: 0.16 } as const;

/* ───────── drawings (200 × 200, light from the top left) ───────── */

interface Drawing {
  /** Outline shapes, used for the soft drop shadow. */
  sil: string[];
  /** Transform that centres and scales a drawing drawn off-centre (shoes). */
  fit?: string;
  body: (c: Ink, uid: string) => ReactNode;
}

const stroke = (c: Ink, w = 2.2) => ({
  stroke: c.edge,
  strokeWidth: w,
  strokeLinejoin: "round" as const,
  strokeLinecap: "round" as const,
});

const SHIRT_L =
  "M80 30 L62 38 L40 52 L24 140 L44 146 L58 84 L60 174 L140 174 L142 84 L156 146 L176 140 L160 52 L138 38 L120 30 Q100 42 80 30 Z";
const SHIRT_S =
  "M80 30 L62 38 L34 60 L46 94 L60 88 L60 174 L140 174 L140 88 L154 94 L166 60 L138 38 L120 30 Q100 42 80 30 Z";
const TEE =
  "M80 32 L60 38 L30 60 L44 94 L62 86 L62 174 L138 174 L138 86 L156 94 L170 60 L140 38 L120 32 Q100 50 80 32 Z";
const VNECK =
  "M80 32 L60 38 L30 60 L44 94 L62 86 L62 174 L138 174 L138 86 L156 94 L170 60 L140 38 L120 32 L100 64 Z";

function collarShirt(c: Ink) {
  return (
    <>
      <path d="M100 44 L120 31 L138 38 L142 84 L140 174 L100 174 Z" {...SHADE} opacity={0.07} />
      <path d="M80 30 L100 54 L86 61 L73 38 Z" fill={c.fill} {...stroke(c, 1.8)} />
      <path d="M120 30 L100 54 L114 61 L127 38 Z" fill={c.fill} {...stroke(c, 1.8)} />
      <path d="M80 30 L100 54 L86 61 L73 38 Z" {...SHINE} />
      <path d="M100 54 V174" {...stroke(c, 1.4)} fill="none" />
      {[74, 96, 118, 140, 162].map((y) => (
        <circle key={y} cx={104} cy={y} r={2.3} fill={c.edge} />
      ))}
    </>
  );
}

const DRAWINGS: Record<ArtKind, Drawing> = {
  shirt: {
    sil: [SHIRT_L],
    body: (c) => (
      <>
        <path d={SHIRT_L} fill={c.fill} {...stroke(c)} />
        <path d="M160 52 L176 140 L166 143 L150 78 Z" {...SHADE} opacity={0.12} />
        <path d="M58 84 L44 146 L36 144 L52 82 Z" {...SHADE} opacity={0.08} />
        <path d="M27 126 L46 131 M173 126 L154 131" {...stroke(c, 1.6)} fill="none" />
        <path d="M68 76 h18 v15 q-9 4 -18 0 Z" fill="none" {...stroke(c, 1.4)} />
        {collarShirt(c)}
      </>
    ),
  },
  "shirt-short": {
    sil: [SHIRT_S],
    body: (c) => (
      <>
        <path d={SHIRT_S} fill={c.fill} {...stroke(c)} />
        <path d="M138 38 L166 60 L154 94 L146 90 L150 62 Z" {...SHADE} opacity={0.1} />
        <path d="M38 80 L52 86 M162 80 L148 86" {...stroke(c, 1.5)} fill="none" />
        {collarShirt(c)}
      </>
    ),
  },
  tee: {
    sil: [TEE],
    body: (c) => (
      <>
        <path d={TEE} fill={c.fill} {...stroke(c)} />
        <path d="M100 48 L120 32 L140 38 L138 174 L100 174 Z" {...SHADE} opacity={0.07} />
        <path d="M140 38 L170 60 L156 94 L148 90 L152 62 Z" {...SHADE} opacity={0.1} />
        <path d="M79 31 Q100 54 121 31" fill="none" stroke={c.edge} strokeWidth={4} />
        <path d="M36 80 L50 88 M164 80 L150 88" {...stroke(c, 1.5)} fill="none" />
      </>
    ),
  },
  vneck: {
    sil: [VNECK],
    body: (c) => (
      <>
        <path d={VNECK} fill={c.fill} {...stroke(c)} />
        <path d="M100 64 L120 32 L140 38 L138 174 L100 174 Z" {...SHADE} opacity={0.07} />
        <path
          d="M79 31 L100 64 L121 31"
          fill="none"
          stroke={c.edge}
          strokeWidth={4}
          strokeLinejoin="round"
        />
        <path d="M36 80 L50 88 M164 80 L150 88" {...stroke(c, 1.5)} fill="none" />
      </>
    ),
  },
  polo: {
    sil: [TEE],
    body: (c) => (
      <>
        <path d={TEE} fill={c.fill} {...stroke(c)} />
        <path d="M100 48 L120 32 L140 38 L138 174 L100 174 Z" {...SHADE} opacity={0.07} />
        <path d="M95 44 h10 v34 h-10 Z" fill={c.fill} {...stroke(c, 1.5)} />
        <circle cx={100} cy={54} r={2.2} fill={c.edge} />
        <circle cx={100} cy={68} r={2.2} fill={c.edge} />
        <path d="M80 31 L99 47 L88 56 L74 38 Z" fill={c.fill} {...stroke(c, 1.8)} />
        <path d="M120 31 L101 47 L112 56 L126 38 Z" fill={c.fill} {...stroke(c, 1.8)} />
        <path d="M80 31 L99 47 L88 56 L74 38 Z" {...SHINE} />
        <path d="M36 80 L50 88 M164 80 L150 88" {...stroke(c, 1.5)} fill="none" />
      </>
    ),
  },
  jeans: {
    sil: ["M62 28 H138 V42 L146 178 H108 L100 84 L92 178 H54 L62 42 Z"],
    body: (c) => (
      <>
        <path d="M62 42 H138 L146 178 H108 L100 84 L92 178 H54 Z" fill={c.fill} {...stroke(c)} />
        <path d="M100 42 H138 L146 178 H108 L100 84 Z" {...SHADE} opacity={0.08} />
        <path d="M62 28 H138 V42 H62 Z" fill={c.fill} {...stroke(c)} />
        <g fill="none" stroke="#d9a441" strokeWidth={1.4} strokeDasharray="3 3" opacity={0.9}>
          <path d="M66 46 Q78 66 92 46 M134 46 Q122 66 108 46 M105 44 V74 Q105 80 99 83" />
          <path d="M64 31 H136 M58 168 H92 M108 168 H142" />
        </g>
        {[72, 100, 128].map((x) => (
          <rect
            key={x}
            x={x - 2}
            y={25}
            width={4}
            height={15}
            rx={1}
            fill={c.fill}
            {...stroke(c, 1.2)}
          />
        ))}
        <circle cx={100} cy={35} r={3.2} fill="#c9a227" stroke="#8a6d12" strokeWidth={1} />
      </>
    ),
  },
  trousers: {
    sil: ["M64 30 H136 V42 L142 178 H106 L100 88 L94 178 H58 L64 42 Z"],
    body: (c) => (
      <>
        <path d="M64 42 H136 L142 178 H106 L100 88 L94 178 H58 Z" fill={c.fill} {...stroke(c)} />
        <path d="M100 42 H136 L142 178 H106 L100 88 Z" {...SHADE} opacity={0.08} />
        <path d="M64 30 H136 V42 H64 Z" fill={c.fill} {...stroke(c)} />
        <path d="M80 50 L77 176 M120 50 L123 176" stroke={c.edge} strokeWidth={1.3} opacity={0.6} />
        <path d="M67 45 L77 70 M133 45 L123 70 M100 42 V80" {...stroke(c, 1.4)} fill="none" />
        <circle cx={100} cy={36} r={2.4} fill={c.edge} />
      </>
    ),
  },
  cargo: {
    sil: ["M64 30 H136 V42 L142 178 H106 L100 88 L94 178 H58 L64 42 Z"],
    body: (c) => (
      <>
        <path d="M64 42 H136 L142 178 H106 L100 88 L94 178 H58 Z" fill={c.fill} {...stroke(c)} />
        <path d="M100 42 H136 L142 178 H106 L100 88 Z" {...SHADE} opacity={0.08} />
        <path d="M64 30 H136 V42 H64 Z" fill={c.fill} {...stroke(c)} />
        <path
          d="M58 104 h22 v30 h-22 Z M120 104 h22 v30 h-22 Z"
          fill={c.fill}
          {...stroke(c, 1.6)}
        />
        <path d="M57 104 h24 v8 h-24 Z M119 104 h24 v8 h-24 Z" fill={c.edge} opacity={0.35} />
        <path d="M67 45 L77 70 M133 45 L123 70 M100 42 V80" {...stroke(c, 1.4)} fill="none" />
      </>
    ),
  },
  joggers: {
    sil: ["M62 30 H138 V42 L134 178 H108 L100 86 L92 178 H66 L62 42 Z"],
    body: (c) => (
      <>
        <path d="M62 42 H138 L134 164 H108 L100 86 L92 164 H66 Z" fill={c.fill} {...stroke(c)} />
        <path d="M100 42 H138 L134 164 H108 L100 86 Z" {...SHADE} opacity={0.08} />
        <path
          d="M62 30 H138 V42 H62 Z M66 164 H92 V178 H66 Z M108 164 H134 V178 H108 Z"
          fill={c.deep}
          {...stroke(c, 1.6)}
        />
        <path
          d="M96 42 L92 60 M104 42 L108 60"
          stroke={c.accent}
          strokeWidth={2}
          strokeLinecap="round"
        />
        <path
          d="M70 168 V176 M78 168 V176 M86 168 V176 M114 168 V176 M122 168 V176 M130 168 V176"
          stroke={c.edge}
          strokeWidth={1}
        />
      </>
    ),
  },
  oxford: {
    fit: "translate(100 102) scale(1.18) translate(-104 -126)",
    sil: [
      "M30 140 Q26 112 40 100 Q50 94 64 96 L96 98 Q112 100 124 110 L156 122 Q180 128 180 148 Q180 156 170 156 H36 Q28 156 28 148 Z",
    ],
    body: (c) => (
      <>
        <path d="M28 146 Q28 157 38 157 H170 Q181 157 181 146 Z" fill={c.deep} />
        <path
          d="M30 140 Q26 112 40 100 Q50 94 64 96 L96 98 Q112 100 124 110 L156 122 Q180 128 180 146 L30 146 Z"
          fill={c.fill}
          {...stroke(c)}
        />
        <path d="M30 146 H58 V158 H36 Q30 158 30 152 Z" fill={c.deep} />
        <path
          d="M40 100 Q62 110 90 101"
          fill="none"
          stroke={c.deep}
          strokeWidth={3.5}
          strokeLinecap="round"
        />
        <path
          d="M92 101 L102 112 M100 100 L110 110 M108 102 L117 112"
          stroke={c.accent}
          strokeWidth={2}
          strokeLinecap="round"
        />
        <path
          d="M140 118 Q150 132 147 146"
          fill="none"
          stroke={c.edge}
          strokeWidth={1.4}
          strokeDasharray="2.5 2.5"
        />
        <path
          d="M122 112 Q152 120 172 136"
          fill="none"
          stroke="#fff"
          strokeOpacity={0.28}
          strokeWidth={3}
          strokeLinecap="round"
        />
      </>
    ),
  },
  loafer: {
    fit: "translate(100 102) scale(1.18) translate(-104 -126)",
    sil: [
      "M30 140 Q28 118 40 108 Q60 104 84 106 L128 112 Q176 122 180 148 Q180 156 170 156 H36 Q28 156 28 148 Z",
    ],
    body: (c) => (
      <>
        <path d="M28 146 Q28 157 38 157 H170 Q181 157 181 146 Z" fill={c.deep} />
        <path
          d="M30 140 Q28 118 40 108 Q60 104 84 106 L128 112 Q176 122 180 146 L30 146 Z"
          fill={c.fill}
          {...stroke(c)}
        />
        <path d="M30 146 H56 V158 H36 Q30 158 30 152 Z" fill={c.deep} />
        <path
          d="M40 108 Q68 117 98 110"
          fill="none"
          stroke={c.deep}
          strokeWidth={3.5}
          strokeLinecap="round"
        />
        <path
          d="M90 112 Q106 126 128 115"
          fill="none"
          stroke={c.edge}
          strokeWidth={6}
          strokeLinecap="round"
        />
        <path
          d="M100 110 Q134 106 152 124"
          fill="none"
          stroke={c.edge}
          strokeWidth={1.4}
          strokeDasharray="2.5 2.5"
        />
        <path
          d="M130 116 Q156 122 172 136"
          fill="none"
          stroke="#fff"
          strokeOpacity={0.28}
          strokeWidth={3}
          strokeLinecap="round"
        />
      </>
    ),
  },
  heel: {
    fit: "translate(100 102) scale(1.18) translate(-104 -126)",
    sil: [
      "M32 96 Q30 112 36 120 L38 160 H50 L52 126 Q80 136 112 150 L176 154 Q186 154 180 144 Q160 128 120 126 Q84 120 64 100 Q56 92 44 92 Q34 92 32 96 Z",
    ],
    body: (c) => (
      <>
        <path d="M36 118 H52 L50 160 H38 Z" fill={c.deep} />
        <path
          d="M32 96 Q30 112 36 120 Q74 134 112 150 L176 154 Q186 154 180 144 Q160 128 120 126 Q84 120 64 100 Q56 92 44 92 Q34 92 32 96 Z"
          fill={c.fill}
          {...stroke(c)}
        />
        <path
          d="M44 96 Q56 98 64 103 Q84 121 118 128 Q88 126 68 113 Q54 104 42 100 Z"
          fill={c.deep}
          opacity={0.7}
        />
        <path
          d="M37 123 Q75 137 112 153 L178 156"
          fill="none"
          stroke={c.deep}
          strokeWidth={3}
          strokeLinecap="round"
        />
        <path
          d="M128 130 Q158 134 174 146"
          fill="none"
          stroke="#fff"
          strokeOpacity={0.3}
          strokeWidth={3}
          strokeLinecap="round"
        />
      </>
    ),
  },
  sandal: {
    fit: "translate(100 102) scale(1.18) translate(-104 -126)",
    sil: ["M28 146 Q30 138 44 138 H164 Q182 138 182 148 Q182 156 170 156 H40 Q28 156 28 146 Z"],
    body: (c) => (
      <>
        <path
          d="M28 146 Q30 138 44 138 H164 Q182 138 182 148 Q182 157 170 157 H40 Q28 157 28 146 Z"
          fill={c.deep}
        />
        <path d="M30 140 H180" stroke={c.accent} strokeWidth={2} opacity={0.6} />
        <g fill="none" strokeLinecap="round">
          <path d="M44 138 Q38 112 62 106" stroke={c.edge} strokeWidth={11} />
          <path d="M44 138 Q38 112 62 106" stroke={c.fill} strokeWidth={8} />
          <path d="M62 138 Q76 102 100 108 Q114 116 118 138" stroke={c.edge} strokeWidth={15} />
          <path d="M62 138 Q76 102 100 108 Q114 116 118 138" stroke={c.fill} strokeWidth={12} />
          <path d="M128 138 Q142 112 162 122 L168 138" stroke={c.edge} strokeWidth={13} />
          <path d="M128 138 Q142 112 162 122 L168 138" stroke={c.fill} strokeWidth={10} />
        </g>
        <circle cx={86} cy={110} r={3} fill="#c9a227" />
      </>
    ),
  },
  sneaker: {
    fit: "translate(100 102) scale(1.18) translate(-104 -126)",
    sil: [
      "M28 138 Q24 104 44 96 Q60 90 72 96 L100 96 Q118 98 132 110 L160 122 Q182 128 184 146 Q184 158 172 158 H36 Q24 158 24 146 Z",
    ],
    body: (c) => (
      <>
        <path
          d="M28 138 Q24 104 44 96 Q60 90 72 96 L100 96 Q118 98 132 110 L160 122 Q182 128 182 138 Z"
          fill={c.fill}
          {...stroke(c)}
        />
        <path d="M64 134 L118 110 L126 117 L76 138 Z" fill={c.accent} />
        <path d="M150 120 Q182 128 182 138 H150 Z" {...SHADE} />
        <path
          d="M44 96 Q60 105 78 98"
          fill="none"
          stroke={c.deep}
          strokeWidth={4}
          strokeLinecap="round"
        />
        <path
          d="M84 99 L94 108 M92 98 L102 107 M100 99 L110 108 M108 101 L118 110"
          stroke={c.accent}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
        <path
          d="M24 136 H184 V146 Q184 158 172 158 H36 Q24 158 24 146 Z"
          fill="#f4f4f2"
          stroke="#b9b6ae"
          strokeWidth={1.6}
        />
        <path d="M28 147 H180" stroke="#cfccc4" strokeWidth={1.4} />
      </>
    ),
  },
  hightop: {
    fit: "translate(100 102) scale(1.08) translate(-104 -108)",
    sil: [
      "M30 138 Q26 90 34 60 Q50 54 68 58 L74 96 L100 98 Q118 100 132 110 L160 122 Q182 128 184 146 Q184 158 172 158 H36 Q24 158 24 146 Z",
    ],
    body: (c) => (
      <>
        <path
          d="M30 138 Q26 90 34 60 Q50 54 68 58 L74 96 L100 98 Q118 100 132 110 L160 122 Q182 128 182 138 Z"
          fill={c.fill}
          {...stroke(c)}
        />
        <path d="M150 120 Q182 128 182 138 H150 Z" {...SHADE} />
        <path
          d="M34 60 Q50 66 68 58"
          fill="none"
          stroke={c.deep}
          strokeWidth={4}
          strokeLinecap="round"
        />
        <circle cx={48} cy={86} r={9} fill={c.accent} stroke={c.edge} strokeWidth={1.4} />
        <path
          d="M72 64 L84 70 M74 74 L88 80 M76 84 L94 90 M80 94 L104 100 M90 100 L116 108"
          stroke={c.accent}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
        <path
          d="M24 136 H184 V146 Q184 158 172 158 H36 Q24 158 24 146 Z"
          fill="#f4f4f2"
          stroke="#b9b6ae"
          strokeWidth={1.6}
        />
        <path d="M28 147 H180" stroke="#cfccc4" strokeWidth={1.4} />
      </>
    ),
  },
  trainer: {
    fit: "translate(100 102) scale(1.18) translate(-104 -126)",
    sil: [
      "M30 136 Q26 108 42 100 Q58 94 70 100 Q100 104 128 112 Q166 120 182 136 Q188 146 184 150 Q180 158 170 158 H38 Q24 158 26 144 Z",
    ],
    body: (c) => (
      <>
        <path
          d="M30 138 Q26 108 42 100 Q58 94 70 100 Q100 104 128 112 Q166 120 182 138 Z"
          fill={c.fill}
          {...stroke(c)}
        />
        <path
          d="M56 128 Q100 110 156 124 M70 136 Q110 122 166 132"
          fill="none"
          stroke={c.accent}
          strokeWidth={3}
          strokeLinecap="round"
        />
        <path
          d="M42 100 Q58 108 72 101"
          fill="none"
          stroke={c.deep}
          strokeWidth={4}
          strokeLinecap="round"
        />
        <path
          d="M26 138 H182 Q188 146 184 150 Q180 158 170 158 H38 Q24 158 26 144 Z"
          fill="#f4f4f2"
          stroke="#b9b6ae"
          strokeWidth={1.6}
        />
        <path d="M32 150 Q100 144 180 150" fill="none" stroke={c.accent} strokeWidth={3} />
      </>
    ),
  },
  slide: {
    fit: "translate(100 102) scale(1.18) translate(-104 -128)",
    sil: [
      "M26 146 Q26 158 38 158 H170 Q182 158 182 146 Q182 134 170 134 L166 134 Q158 108 112 106 Q64 108 56 134 H38 Q26 134 26 146 Z",
    ],
    body: (c) => (
      <>
        <path
          d="M26 144 Q26 158 38 158 H170 Q182 158 182 144 Q182 134 170 134 H38 Q26 134 26 144 Z"
          fill={c.deep}
        />
        <path
          d="M30 138 Q100 132 178 138"
          fill="none"
          stroke={c.accent}
          strokeWidth={2}
          opacity={0.5}
        />
        <path d="M56 136 Q64 108 112 106 Q158 108 166 136 Z" fill={c.fill} {...stroke(c)} />
        <path d="M70 120 Q88 110 112 110 Q94 116 84 128 Z" {...SHINE} />
        <path d="M124 109 Q158 112 164 134 H146 Q142 118 124 109 Z" {...SHADE} />
        <path
          d="M74 130 Q112 124 152 130"
          fill="none"
          stroke={c.edge}
          strokeWidth={1.4}
          strokeDasharray="3 2.5"
        />
      </>
    ),
  },
  flipflop: {
    sil: [
      "M100 26 Q134 28 136 70 Q138 100 130 122 Q126 140 130 160 Q130 184 100 184 Q70 184 70 160 Q74 140 70 122 Q62 100 64 70 Q66 28 100 26 Z",
    ],
    body: (c) => (
      <>
        <path
          d="M100 26 Q134 28 136 70 Q138 100 130 122 Q126 140 130 160 Q130 184 100 184 Q70 184 70 160 Q74 140 70 122 Q62 100 64 70 Q66 28 100 26 Z"
          fill={c.fill}
          {...stroke(c)}
        />
        <path
          d="M100 36 Q126 38 127 72 Q128 98 121 120 Q118 140 121 158 Q120 174 100 174 Q80 174 79 158 Q82 140 79 120 Q72 98 73 72 Q74 38 100 36 Z"
          fill="#000"
          opacity={0.08}
        />
        <g fill="none" strokeLinecap="round">
          <path
            d="M100 58 Q82 82 74 112 M100 58 Q118 82 126 112"
            stroke={c.edge}
            strokeWidth={10}
          />
          <path d="M100 58 Q82 82 74 112 M100 58 Q118 82 126 112" stroke={c.deep} strokeWidth={7} />
        </g>
        <circle cx={100} cy={58} r={5} fill={c.deep} stroke={c.edge} strokeWidth={1.4} />
      </>
    ),
  },
  slipper: {
    fit: "translate(100 102) scale(1.18) translate(-104 -126)",
    sil: [
      "M30 150 Q26 124 46 116 Q80 110 110 112 Q160 118 178 140 Q182 150 178 156 Q176 158 168 158 H38 Q28 158 28 150 Z",
    ],
    body: (c) => (
      <>
        <path d="M28 148 Q28 158 38 158 H168 Q180 158 180 148 Z" fill={c.deep} />
        <path
          d="M30 150 Q26 124 46 116 Q80 110 110 112 Q160 118 178 140 Q181 146 179 150 Z"
          fill={c.fill}
          {...stroke(c)}
        />
        <path
          d="M46 116 Q74 124 106 114"
          fill="none"
          stroke={c.deep}
          strokeWidth={3.5}
          strokeLinecap="round"
        />
        <path
          d="M108 114 Q132 106 152 124"
          fill="none"
          stroke={c.edge}
          strokeWidth={1.6}
          strokeDasharray="3 2.5"
        />
        <path
          d="M130 120 Q156 126 172 138"
          fill="none"
          stroke="#fff"
          strokeOpacity={0.28}
          strokeWidth={3}
          strokeLinecap="round"
        />
      </>
    ),
  },
  belt: {
    sil: [
      "M26 104 A74 62 0 1 0 174 104 A74 62 0 1 0 26 104 Z M50 104 A50 38 0 1 1 150 104 A50 38 0 1 1 50 104 Z",
    ],
    body: (c) => (
      <>
        <ellipse cx={100} cy={104} rx={62} ry={50} fill="none" stroke={c.edge} strokeWidth={24} />
        <ellipse cx={100} cy={104} rx={62} ry={50} fill="none" stroke={c.fill} strokeWidth={20} />
        <ellipse
          cx={100}
          cy={104}
          rx={62}
          ry={50}
          fill="none"
          stroke={c.accent}
          strokeWidth={1.2}
          strokeDasharray="3 3"
          opacity={0.7}
        />
        {[118, 132, 146].map((x) => (
          <circle key={x} cx={x} cy={58} r={2.4} fill={c.deep} />
        ))}
        <rect
          x={22}
          y={84}
          width={34}
          height={42}
          rx={6}
          fill="none"
          stroke="#8a6d12"
          strokeWidth={8}
        />
        <rect
          x={22}
          y={84}
          width={34}
          height={42}
          rx={6}
          fill="none"
          stroke="#d6b23a"
          strokeWidth={5}
        />
        <path d="M39 86 V124" stroke="#d6b23a" strokeWidth={4} strokeLinecap="round" />
      </>
    ),
  },
  cap: {
    sil: ["M40 122 Q40 64 96 60 Q146 60 150 112 Q178 112 188 126 Q170 134 138 130 L40 122 Z"],
    body: (c) => (
      <>
        <path d="M140 110 Q178 110 188 126 Q170 134 136 128 Z" fill={c.fill} {...stroke(c)} />
        <path d="M140 110 Q178 110 188 126 Q170 134 136 128 Z" {...SHADE} opacity={0.18} />
        <path d="M40 122 Q40 64 96 60 Q146 60 150 122 Z" fill={c.fill} {...stroke(c)} />
        <path d="M58 82 Q76 64 96 62 Q80 70 70 92 Z" {...SHINE} />
        <path
          d="M96 60 Q88 90 90 122 M96 60 Q122 86 128 122"
          fill="none"
          stroke={c.edge}
          strokeWidth={1.4}
          opacity={0.7}
        />
        <path d="M40 122 H150" stroke={c.edge} strokeWidth={3} />
        <circle cx={96} cy={60} r={5} fill={c.edge} />
        <circle cx={72} cy={88} r={2} fill={c.edge} />
        <circle cx={120} cy={86} r={2} fill={c.edge} />
      </>
    ),
  },
  socks: {
    sil: [
      "M70 30 H112 V112 Q112 124 122 132 L154 152 Q166 162 156 174 Q148 182 134 176 L86 150 Q70 142 70 124 Z",
    ],
    body: (c) => {
      const sock =
        "M70 30 H112 V112 Q112 124 122 132 L154 152 Q166 162 156 174 Q148 182 134 176 L86 150 Q70 142 70 124 Z";
      return (
        <>
          <g transform="translate(-30 6)">
            <path d={sock} fill={c.fill} {...stroke(c)} />
            <path d={sock} fill="#000" opacity={0.16} />
          </g>
          <path d={sock} fill={c.fill} {...stroke(c)} />
          <path d="M70 30 H112 V50 H70 Z" fill={c.deep} {...stroke(c, 1.6)} />
          <path d="M78 32 V48 M86 32 V48 M94 32 V48 M102 32 V48" stroke={c.edge} strokeWidth={1} />
          <path d="M70 118 Q70 142 90 151 L99 133 Q86 128 86 112 Z" fill={c.accent} />
          <path d="M140 160 L154 152 Q166 162 156 174 Q148 182 134 176 Z" fill={c.accent} />
        </>
      );
    },
  },
  tie: {
    sil: ["M88 26 H112 L116 46 L104 54 L128 150 L100 182 L72 150 L96 54 L84 46 Z"],
    body: (c, uid) => (
      <>
        <defs>
          <clipPath id={`${uid}-tie`}>
            <path d="M96 54 H104 L128 150 L100 180 L72 150 Z" />
          </clipPath>
        </defs>
        <path d="M96 54 H104 L128 150 L100 180 L72 150 Z" fill={c.fill} {...stroke(c)} />
        <g clipPath={`url(#${uid}-tie)`} stroke={c.accent} strokeWidth={6} opacity={0.75}>
          <path d="M60 80 L140 40 M60 112 L140 72 M60 144 L140 104 M60 176 L140 136 M60 208 L140 168" />
        </g>
        <path d="M100 56 L104 150" stroke="#000" strokeOpacity={0.1} strokeWidth={10} />
        <path d="M88 26 H112 L116 46 L104 56 H96 L84 46 Z" fill={c.fill} {...stroke(c)} />
        <path d="M88 26 H112 L116 46 L104 56 H96 L84 46 Z" {...SHADE} opacity={0.12} />
      </>
    ),
  },
  tote: {
    sil: ["M42 74 H158 L150 176 H50 Z"],
    body: (c) => (
      <>
        <g fill="none" strokeLinecap="round">
          <path d="M72 76 Q72 30 100 30 Q128 30 128 76" stroke={c.edge} strokeWidth={11} />
          <path d="M72 76 Q72 30 100 30 Q128 30 128 76" stroke={c.fill} strokeWidth={8} />
        </g>
        <path d="M42 74 H158 L150 176 H50 Z" fill={c.fill} {...stroke(c)} />
        <path d="M100 74 H158 L150 176 H100 Z" {...SHADE} opacity={0.08} />
        <path d="M42 74 H158 L157 90 H43 Z" fill={c.edge} opacity={0.3} />
        <path
          d="M48 96 H152 M52 168 H148"
          stroke={c.edge}
          strokeWidth={1.2}
          strokeDasharray="3 3"
        />
      </>
    ),
  },
  tag: {
    sil: ["M60 60 H128 L156 100 L128 140 H60 Z"],
    body: (c) => (
      <>
        <path d="M60 60 H128 L156 100 L128 140 H60 Z" fill={c.fill} {...stroke(c)} />
        <circle cx={128} cy={100} r={7} fill="var(--color-tile)" stroke={c.edge} strokeWidth={2} />
        <path
          d="M74 88 H112 M74 104 H104 M74 118 H96"
          stroke={c.edge}
          strokeWidth={4}
          strokeLinecap="round"
          opacity={0.6}
        />
      </>
    ),
  },
};

const PRINT = /print|ankara|pattern/i;

/** Just the drawing, sized by its container. */
export function ProductArt({
  kind,
  colour,
  colourName,
  className,
}: {
  kind: ArtKind;
  colour: string;
  colourName?: string;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const print = PRINT.test(colourName ?? "");
  const drawing = DRAWINGS[kind];
  const c = inks(colour, print ? `url(#${uid}-print)` : colour);
  return (
    <svg
      viewBox="0 0 200 200"
      className={cx("block size-full", className)}
      aria-hidden
      focusable="false"
    >
      {print && (
        <defs>
          <pattern
            id={`${uid}-print`}
            width={20}
            height={20}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width={20} height={20} fill={colour} />
            <rect x={5} y={5} width={10} height={10} fill="#e8b820" />
            <circle cx={10} cy={10} r={2.6} fill="#151515" />
            <circle cx={0} cy={0} r={2.4} fill="#fff" opacity={0.85} />
          </pattern>
        </defs>
      )}
      <g transform={drawing.fit}>
        <g transform="translate(5 7)" fill="#000" fillRule="evenodd" opacity={0.12}>
          {drawing.sil.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
        {drawing.body(c, uid)}
      </g>
    </svg>
  );
}

export interface PictureSource {
  name: string;
  categoryName?: string;
  photo?: string;
}

/**
 * A product's picture on its soft tile: the uploaded photo, or the drawing.
 * Decorative by default (the product name is always shown next to it); pass alt
 * where the picture stands alone.
 */
export function ProductPicture({
  product,
  colour,
  colourName,
  alt,
  className,
  rounded = "rounded-xl",
}: {
  product: PictureSource;
  colour?: string;
  colourName?: string;
  alt?: string;
  className?: string;
  rounded?: string;
}) {
  return (
    <div
      role={alt ? "img" : undefined}
      aria-label={alt}
      aria-hidden={alt ? undefined : true}
      className={cx(
        "relative shrink-0 overflow-hidden bg-[linear-gradient(160deg,var(--color-tile),var(--color-tile-2))]",
        rounded,
        className,
      )}
    >
      {product.photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- a data URL from this device; nothing to optimise
        <img src={product.photo} alt="" className="absolute inset-0 size-full object-cover" />
      ) : (
        <ProductArt
          kind={artKindFor(product.name, product.categoryName)}
          colour={colour ?? "#8a8a8a"}
          colourName={colourName}
          className="p-[8%]"
        />
      )}
    </div>
  );
}
