import React from "react";
import { AbsoluteFill, Audio, interpolate, random, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/Geist";
import { loadFont as loadMono } from "@remotion/google-fonts/GeistMono";
import timings from "./vo-timings.json";

export const sans = loadFont("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] }).fontFamily;

// TEND site palette (src/app/globals.css) plus warm state colors for ask/never.
export const C = {
  ink: "#0e1813", ink2: "#16241d", cream: "#ece5d6", paper: "#f6f2ea", card: "#ffffff",
  green: "#176b50", sage: "#8dbba5", amber: "#e39a45", red: "#c4553a", mute: "#6f685b", text: "#11100e",
};

export const FPS = 30;
// a zero blur filter still makes a layer, and headless Chromium sometimes drops those layers
export const bl = (px: number) => (px > 0.05 ? `blur(${px}px)` : undefined);
const LEAD = 0.35; // seconds of picture before the first word
const GAP = 0.55; // breath after each line

type Line = { key: string; file: string; dur: number };
export type Group = { keys: string[]; from: number; dur: number; marks: number[]; lines: Line[] };

// Lays voice lines out on a timeline; a group of keys shares one scene.
export function timeline(video: keyof typeof timings, groups: string[][], tail = 1.2): { groups: Group[]; total: number } {
  const all = timings[video] as Line[];
  let t = 0;
  const out = groups.map((keys, gi) => {
    const lines = keys.map((k) => {
      const l = all.find((x) => x.key === k);
      if (!l) throw new Error(`no voice line ${video}/${k}`);
      return l;
    });
    const lead = gi === 0 ? LEAD : 0.15;
    const marks: number[] = [];
    let local = lead;
    for (const l of lines) { marks.push(Math.round(local * FPS)); local += l.dur + GAP; }
    const g = { keys, from: Math.round(t * FPS), dur: Math.round(local * FPS), marks, lines };
    t += local;
    return g;
  });
  out[out.length - 1].dur += Math.round(tail * FPS);
  return { groups: out, total: out.reduce((a, g) => a + g.dur, 0) };
}

export const Voice: React.FC<{ g: Group }> = ({ g }) => (
  <>{g.lines.map((l, i) => <Sequence key={l.key} from={g.marks[i]}><Audio src={staticFile(l.file)} /></Sequence>)}</>
);

export const useSpring = (delay = 0, config = { damping: 18, mass: 0.8 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config });
};

// Primer-style blur in / out at the edges of every scene.
export const Scene: React.FC<{ dur: number; dark?: boolean; children: React.ReactNode; glow?: string }> = ({ dur, dark, children, glow }) => {
  const f = useCurrentFrame();
  const out = interpolate(f, [dur - 7, dur], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ background: dark ? C.ink : C.paper, fontFamily: sans, color: dark ? C.cream : C.text }}>
      <Grid dark={dark} />
      {dark && <Glow color={glow ?? C.sage} />}
      <AbsoluteFill style={out > 0 ? { filter: bl(out * 18), opacity: 1 - out * 0.6, transform: `scale(${1 + out * 0.04})` } : undefined}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

const Grid: React.FC<{ dark?: boolean }> = ({ dark }) => (
  <AbsoluteFill
    style={dark
      ? { backgroundImage: "linear-gradient(rgba(236,229,214,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(236,229,214,.045) 1px, transparent 1px)", backgroundSize: "80px 80px" }
      : { backgroundImage: "radial-gradient(rgba(17,16,14,.09) 1.4px, transparent 1.4px)", backgroundSize: "40px 40px" }}
  />
);

// ElevenLabs-style glow breathing along the bottom edge.
export const Glow: React.FC<{ color: string }> = ({ color }) => {
  const f = useCurrentFrame();
  const a = 0.38 + 0.08 * Math.sin(f / 22);
  return <AbsoluteFill style={{ background: `radial-gradient(60% 45% at 50% 118%, ${color}${Math.round(a * 255).toString(16).padStart(2, "0")}, transparent 70%)` }} />;
};

// Blur-to-focus entrance (Probo headline, Primer cards).
export const BlurIn: React.FC<{ at?: number; y?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ at = 0, y = 24, children, style }) => {
  const p = useSpring(at);
  // no filter/transform once settled: stacked idle filters make headless Chromium drop layers
  const done = p > 0.995;
  return <div style={{ opacity: Math.min(1, p), filter: done ? undefined : `blur(${(1 - p) * 14}px)`, transform: done ? undefined : `translateY(${(1 - p) * y}px)`, ...style }}>{children}</div>;
};

// Probo word swap: each word blurs in at its mark and blurs out at the next.
export const WordSwap: React.FC<{ words: React.ReactNode[]; marks: number[]; size?: number; style?: React.CSSProperties }> = ({ words, marks, size = 180, style }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ position: "relative", height: size * 1.2, ...style }}>
      {words.map((w, i) => {
        const pin = spring({ frame: f - marks[i], fps, config: { damping: 16 } });
        const next = marks[i + 1];
        const pout = next === undefined ? 0 : interpolate(f, [next - 4, next + 4], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const o = pin * (1 - pout);
        if (o <= 0.001) return null;
        return (
          <div key={i} style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size, fontWeight: 700, letterSpacing: "-0.045em",
            opacity: o, filter: bl((1 - pin) * 16 + pout * 16), transform: `translateY(${(1 - pin) * 40 - pout * 40}px) scale(${0.94 + pin * 0.06})` }}>{w}</div>
        );
      })}
    </div>
  );
};

type Tone = "neutral" | "dark" | "green" | "amber" | "red" | "ghost";
const tones: Record<Tone, { bg: string; fg: string; bd: string }> = {
  neutral: { bg: C.card, fg: C.text, bd: "rgba(17,16,14,.12)" },
  dark: { bg: C.ink2, fg: C.cream, bd: "rgba(236,229,214,.16)" },
  green: { bg: "#dcefe5", fg: C.green, bd: "#b5dcc7" },
  amber: { bg: "#fbe8d0", fg: "#9a5a14", bd: "#f2c995" },
  red: { bg: "#f7ddd5", fg: "#9c3520", bd: "#ecb7a8" },
  ghost: { bg: "rgba(236,229,214,.06)", fg: C.cream, bd: "rgba(236,229,214,.22)" },
};
const dots: Partial<Record<Tone, string>> = { green: C.green, amber: C.amber, red: C.red };

export const Pill: React.FC<{ tone?: Tone; children: React.ReactNode; size?: number; isMono?: boolean; style?: React.CSSProperties }> = ({ tone = "neutral", children, size = 30, isMono, style }) => {
  const t = tones[tone];
  return (
    <div style={{ display: "inline-flex", alignItems: "center", gap: size * 0.4, padding: `${size * 0.36}px ${size * 0.75}px`, borderRadius: 999, background: t.bg, color: t.fg,
      border: `1.5px solid ${t.bd}`, fontSize: size, fontWeight: 500, fontFamily: isMono ? mono : sans, whiteSpace: "nowrap", ...style }}>
      {dots[tone] && <span style={{ width: size * 0.38, height: size * 0.38, borderRadius: 99, background: dots[tone] }} />}
      {children}
    </div>
  );
};

// Primer pill that rolls from one state to the next.
export const FlipPill: React.FC<{ at: number; a: [Tone, string]; b: [Tone, string]; size?: number }> = ({ at, a, b, size = 30 }) => {
  const p = useSpring(at, { damping: 15, mass: 0.6 });
  return (
    <div style={{ position: "relative", display: "inline-grid" }}>
      <div style={{ gridArea: "1/1", opacity: 1 - p, transform: `translateY(${-p * 20}px)`, filter: bl(p * 6) }}><Pill tone={a[0]} size={size}>{a[1]}</Pill></div>
      <div style={{ gridArea: "1/1", opacity: p, transform: `translateY(${(1 - p) * 20}px)`, filter: bl((1 - p) * 6) }}><Pill tone={b[0]} size={size}>{b[1]}</Pill></div>
    </div>
  );
};

export const Card: React.FC<{ children: React.ReactNode; style?: React.CSSProperties; dark?: boolean }> = ({ children, style, dark }) => (
  <div style={{ background: dark ? C.ink2 : C.card, borderRadius: 32, padding: 44, border: `1.5px solid ${dark ? "rgba(236,229,214,.12)" : "rgba(17,16,14,.07)"}`,
    boxShadow: dark ? "0 40px 80px rgba(0,0,0,.35)" : "0 30px 70px rgba(60,48,30,.12), 0 4px 14px rgba(60,48,30,.06)", ...style }}>{children}</div>
);

// ElevenLabs selection box with corner handles.
export const SelectBox: React.FC<{ children: React.ReactNode; at?: number; color?: string }> = ({ children, at = 0, color = C.sage }) => {
  const p = useSpring(at);
  const h = (pos: React.CSSProperties) => <div style={{ position: "absolute", width: 18, height: 18, background: C.ink, border: `2.5px solid ${color}`, ...pos }} />;
  return (
    <div style={{ position: "relative", padding: "10px 44px", transform: `scale(${0.9 + 0.1 * p})`, opacity: p }}>
      <div style={{ position: "absolute", inset: 0, border: `2.5px solid ${color}` }} />
      {h({ left: -10, top: -10 })}{h({ right: -10, top: -10 })}{h({ left: -10, bottom: -10 })}{h({ right: -10, bottom: -10 })}
      {children}
    </div>
  );
};

// Dotted thread (Primer/Probo): a wave drawn left to right with a glowing head.
export const Thread: React.FC<{ at?: number; frames?: number; y?: number; amp?: number; color?: string; width?: number; phase?: number }> = ({ at = 0, frames = 40, y = 540, amp = 60, color = C.sage, width = 1920, phase = 0 }) => {
  const f = useCurrentFrame();
  const p = interpolate(f, [at, at + frames], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: (t) => 1 - Math.pow(1 - t, 3) });
  const fy = (x: number) => y + amp * Math.sin((x / width) * Math.PI * 2.2 + phase + f / 40);
  let d = "";
  for (let x = -20; x <= width + 20; x += 12) d += `${x === -20 ? "M" : "L"}${x},${fy(x).toFixed(1)}`;
  const hx = p * width;
  return (
    <svg width={width} height={1080} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>
      <defs><clipPath id={`c${at}${y}`}><rect x={-40} y={0} width={hx + 40} height={1080} /></clipPath></defs>
      <path d={d} fill="none" stroke={color} strokeWidth={7} strokeLinecap="round" strokeDasharray="0.1 18" clipPath={`url(#c${at}${y})`} />
      {p > 0 && p < 1 && <circle cx={hx} cy={fy(hx)} r={12} fill={color} style={{ filter: `drop-shadow(0 0 14px ${color})` }} />}
    </svg>
  );
};

// TEND's 16×16 app icon (src/app/icon.svg); pixels fly in to assemble it.
const PIX: [number, number, number, string][] = [
  [7, 2, 1, "#ece5d6"], [6, 3, 3, "#ece5d6"], [5, 4, 5, "#ece5d6"], [3, 5, 9, "#ece5d6"], [1, 6, 1, "#ece5d6"], [3, 6, 9, "#ece5d6"], [13, 6, 1, "#ece5d6"], [2, 7, 11, "#ece5d6"],
  [7, 9, 1, "#a9c2a0"], [2, 11, 4, "#6f685b"], [7, 11, 6, "#6f685b"], [4, 12, 3, "#6f685b"], [8, 12, 3, "#6f685b"], [6, 13, 1, "#6f685b"], [8, 13, 1, "#6f685b"],
];
const CELLS = PIX.flatMap(([x, y, w, c]) => Array.from({ length: w }, (_, i) => ({ x: x + i, y, c })));

export const Mark: React.FC<{ size?: number; at?: number; assemble?: boolean }> = ({ size = 240, at = 0, assemble = true }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const u = size / 16;
  const tile = spring({ frame: f - at - (assemble ? 18 : 0), fps, config: { damping: 16 } });
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <div style={{ position: "absolute", inset: 0, borderRadius: size * 0.22, background: C.text, border: `2px solid rgba(141,187,165,.35)`, opacity: tile, transform: `scale(${0.85 + 0.15 * tile})`,
        boxShadow: `0 0 ${size * 0.5}px rgba(141,187,165,${0.25 * tile})` }} />
      {CELLS.map((c, i) => {
        const p = assemble ? spring({ frame: f - at - Math.floor(random(`d${i}`) * 14), fps, config: { damping: 14, mass: 0.7 } }) : 1;
        const sx = (random(`x${i}`) - 0.5) * size * 5, sy = (random(`y${i}`) - 0.5) * size * 3;
        return <div key={i} style={{ position: "absolute", left: c.x * u, top: c.y * u, width: u + 0.5, height: u + 0.5, background: c.c, opacity: Math.min(1, p * 1.5),
          transform: `translate(${(1 - p) * sx}px, ${(1 - p) * sy}px)` }} />;
      })}
    </div>
  );
};

export const Wordmark: React.FC<{ size?: number; dark?: boolean }> = ({ size = 120, dark }) => (
  <div style={{ fontSize: size, fontWeight: 700, letterSpacing: "0.04em", color: dark ? C.cream : C.text }}>TEND</div>
);

// ElevenLabs rolling number with faded neighbours above and below.
export const Roll: React.FC<{ from: number; to: number; at: number; frames?: number; size?: number; color?: string }> = ({ from, to, at, frames = 30, size = 120, color = C.cream }) => {
  const f = useCurrentFrame();
  const v = interpolate(f, [at, at + frames], [from, to], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: (t) => 1 - Math.pow(1 - t, 2) });
  const base = Math.floor(v), frac = v - base;
  const moving = interpolate(f, [at + frames, at + frames + 10], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ position: "relative", height: size * 1.1, width: `${String(to).length * 0.62}em`, overflow: "visible", fontVariantNumeric: "tabular-nums", fontWeight: 600, fontSize: size, color }}>
      {[-1, 0, 1, 2].map((k) => {
        const n = base + k;
        if (n < from || n > to) return null;
        const off = (k - frac) * size * 1.05;
        return <div key={n} style={{ position: "absolute", left: 0, top: -off, opacity: Math.max(0, 1 - Math.abs(k - frac) * 0.78) * (k === 0 && frac < 0.5 ? 1 : moving), filter: bl(Math.abs(k - frac) * 3) }}>{n}</div>;
      })}
    </div>
  );
};

export const Cursor: React.FC<{ from: [number, number]; to: [number, number]; at: number; click: number }> = ({ from, to, at, click }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: f - at, fps, config: { damping: 20, mass: 1.1 } });
  const press = interpolate(f, [click - 3, click, click + 5], [1, 0.82, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const ring = interpolate(f, [click, click + 16], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const x = from[0] + (to[0] - from[0]) * p, y = from[1] + (to[1] - from[1]) * p;
  return (
    <div style={{ position: "absolute", left: x, top: y, opacity: interpolate(f, [at - 6, at], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>
      {f >= click && <div style={{ position: "absolute", left: -40, top: -40, width: 80, height: 80, borderRadius: 99, border: `3px solid ${C.green}`, opacity: 1 - ring, transform: `scale(${0.4 + ring})` }} />}
      <svg width="44" height="54" viewBox="0 0 22 27" style={{ transform: `scale(${press})`, transformOrigin: "0 0", filter: "drop-shadow(0 4px 6px rgba(0,0,0,.25))" }}>
        <path d="M1 1 L1 21 L6.5 16 L10.5 25 L14 23.5 L10 15 L18 15 Z" fill={C.text} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </div>
  );
};

export const Center: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", ...style }}>{children}</AbsoluteFill>
);

// Terminal window running the real quickstart (README: npm run demo).
export const Terminal: React.FC<{ at: number; width?: number }> = ({ at, width = 1040 }) => {
  const f = useCurrentFrame();
  const cmd = "npm run demo";
  const typed = cmd.slice(0, Math.max(0, Math.floor((f - at) / 2)));
  const done = at + cmd.length * 2 + 8;
  const rows: [string, string, string][] = [
    ["✓", C.sage, "read_ticket      allowed by your rule"],
    ["?", C.amber, "send_email       waiting for you (y/n)"],
    ["✕", C.red, "delete_record    never: blocked"],
  ];
  return (
    <div style={{ width, borderRadius: 24, background: "#0b120f", border: "1.5px solid rgba(236,229,214,.14)", boxShadow: "0 40px 90px rgba(0,0,0,.4)", fontFamily: mono, fontSize: 30, color: C.cream, overflow: "hidden" }}>
      <div style={{ display: "flex", gap: 12, padding: "20px 26px", borderBottom: "1px solid rgba(236,229,214,.08)" }}>
        {["#5b5348", "#5b5348", "#5b5348"].map((c, i) => <span key={i} style={{ width: 16, height: 16, borderRadius: 99, background: c }} />)}
      </div>
      <div style={{ padding: "28px 34px", lineHeight: 1.75 }}>
        <div><span style={{ color: C.sage }}>$ </span>{typed}<span style={{ opacity: f % 30 < 15 ? 1 : 0 }}>▍</span></div>
        {rows.map(([s, c, t], i) => {
          const o = interpolate(f, [done + i * 9, done + i * 9 + 6], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
          return <div key={i} style={{ opacity: o, whiteSpace: "pre" }}><span style={{ color: c }}>{s}  </span>{t}</div>;
        })}
      </div>
    </div>
  );
};
