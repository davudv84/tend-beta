import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/Geist";
import { loadFont as loadMono } from "@remotion/google-fonts/GeistMono";
import timings from "./vo-timings.json";

export const sans = loadFont("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] }).fontFamily;

// Only black, white and the app's green (sampled from the "Allow once" button in public/screens).
export const C = {
  bg: "#11100e", surface: "#1b1918", raised: "#25231f", white: "#f4f3ef", paper: "#ffffff", ink: "#11100e",
  green: "#90baa5", mute: "#9a978f", line: "rgba(244,243,239,.12)",
};

export const FPS = 30;
// a zero blur filter still makes a layer, and headless Chromium sometimes drops those layers
export const bl = (px: number) => (px > 0.05 ? `blur(${px}px)` : undefined);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const LEAD = 0.35; // seconds before the first line
const GAP = 0.55; // breath after each line

type Line = { key: string; dur: number };
export type Group = { keys: string[]; from: number; dur: number; marks: number[]; lines: Line[] };

// Pacing follows the script in vo.json (durations of a read-through), so a voice can be dropped in later.
export function timeline(video: keyof typeof timings, groups: string[][], tail = 1.4): { groups: Group[]; total: number } {
  const all = timings[video] as Line[];
  let t = 0;
  const out = groups.map((keys, gi) => {
    const lines = keys.map((k) => {
      const l = all.find((x) => x.key === k);
      if (!l) throw new Error(`no script line ${video}/${k}`);
      return l;
    });
    const marks: number[] = [];
    let local = gi === 0 ? LEAD : 0.15;
    for (const l of lines) { marks.push(Math.round(local * FPS)); local += l.dur + GAP; }
    const g = { keys, from: Math.round(t * FPS), dur: Math.round(local * FPS), marks, lines };
    t += local;
    return g;
  });
  out[out.length - 1].dur += Math.round(tail * FPS);
  return { groups: out, total: out.reduce((a, g) => a + g.dur, 0) };
}

export const useSpring = (delay = 0, config = { damping: 18, mass: 0.8 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - delay, fps, config });
};

// Blur in / out at the edges of every scene; black by default, white when light.
export const Scene: React.FC<{ dur: number; light?: boolean; children: React.ReactNode }> = ({ dur, light, children }) => {
  const f = useCurrentFrame();
  const out = interpolate(f, [dur - 7, dur], [0, 1], clamp);
  return (
    <AbsoluteFill style={{ background: light ? C.paper : C.bg, fontFamily: sans, color: light ? C.ink : C.white }}>
      <AbsoluteFill style={light
        ? { backgroundImage: "radial-gradient(rgba(17,16,14,.08) 1.4px, transparent 1.4px)", backgroundSize: "40px 40px" }
        : { backgroundImage: `linear-gradient(${C.line} 1px, transparent 1px), linear-gradient(90deg, ${C.line} 1px, transparent 1px)`, backgroundSize: "80px 80px", opacity: 0.35 }} />
      {!light && <Glow />}
      <AbsoluteFill style={out > 0 ? { filter: bl(out * 18), opacity: 1 - out * 0.6, transform: `scale(${1 + out * 0.04})` } : undefined}>{children}</AbsoluteFill>
    </AbsoluteFill>
  );
};

// Soft green glow breathing along the bottom edge.
const Glow: React.FC = () => {
  const f = useCurrentFrame();
  const a = Math.round((0.22 + 0.05 * Math.sin(f / 22)) * 255).toString(16).padStart(2, "0");
  return <AbsoluteFill style={{ background: `radial-gradient(60% 45% at 50% 118%, ${C.green}${a}, transparent 70%)` }} />;
};

// Blur-to-focus entrance; no filter or transform once settled.
export const BlurIn: React.FC<{ at?: number; y?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ at = 0, y = 24, children, style }) => {
  const p = useSpring(at);
  const done = p > 0.995;
  return <div style={{ opacity: Math.min(1, p), filter: done ? undefined : bl((1 - p) * 14), transform: done ? undefined : `translateY(${(1 - p) * y}px)`, ...style }}>{children}</div>;
};

// Words swap in place: each blurs in at its mark and out at the next.
export const WordSwap: React.FC<{ words: React.ReactNode[]; marks: number[]; size?: number; style?: React.CSSProperties }> = ({ words, marks, size = 180, style }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ position: "relative", height: size * 1.2, ...style }}>
      {words.map((w, i) => {
        const pin = spring({ frame: f - marks[i], fps, config: { damping: 16 } });
        const next = marks[i + 1];
        const pout = next === undefined ? 0 : interpolate(f, [next - 4, next + 4], [0, 1], clamp);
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

export const Pill: React.FC<{ children: React.ReactNode; size?: number; isMono?: boolean; green?: boolean; light?: boolean; style?: React.CSSProperties }> = ({ children, size = 30, isMono, green, light, style }) => (
  <div style={{ display: "inline-flex", alignItems: "center", gap: size * 0.4, padding: `${size * 0.36}px ${size * 0.75}px`, borderRadius: 999, whiteSpace: "nowrap",
    background: green ? C.green : light ? C.ink : "rgba(244,243,239,.06)", color: green ? C.ink : C.white, border: `1.5px solid ${green ? C.green : light ? C.ink : C.line}`,
    fontSize: size, fontWeight: 500, fontFamily: isMono ? mono : sans, ...style }}>{children}</div>
);

// Selection box with corner handles.
export const SelectBox: React.FC<{ children: React.ReactNode; at?: number }> = ({ children, at = 0 }) => {
  const p = useSpring(at);
  const h = (pos: React.CSSProperties) => <div style={{ position: "absolute", width: 18, height: 18, background: C.bg, border: `2.5px solid ${C.green}`, ...pos }} />;
  return (
    <div style={{ position: "relative", padding: "10px 44px", transform: `scale(${0.9 + 0.1 * p})`, opacity: p }}>
      <div style={{ position: "absolute", inset: 0, border: `2.5px solid ${C.green}` }} />
      {h({ left: -10, top: -10 })}{h({ right: -10, top: -10 })}{h({ left: -10, bottom: -10 })}{h({ right: -10, bottom: -10 })}
      {children}
    </div>
  );
};

// Dotted green thread: a wave drawn left to right with a glowing head.
export const Thread: React.FC<{ at?: number; frames?: number; y?: number; amp?: number }> = ({ at = 0, frames = 40, y = 540, amp = 60 }) => {
  const f = useCurrentFrame();
  const p = interpolate(f, [at, at + frames], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const fy = (x: number) => y + amp * Math.sin((x / 1920) * Math.PI * 2.2 + f / 40);
  let d = "";
  for (let x = -20; x <= 1940; x += 12) d += `${x === -20 ? "M" : "L"}${x},${fy(x).toFixed(1)}`;
  const hx = p * 1920;
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>
      <defs><clipPath id={`c${at}${y}`}><rect x={-40} y={0} width={hx + 40} height={1080} /></clipPath></defs>
      <path d={d} fill="none" stroke={C.green} strokeWidth={7} strokeLinecap="round" strokeDasharray="0.1 18" clipPath={`url(#c${at}${y})`} />
      {p > 0 && p < 1 && <circle cx={hx} cy={fy(hx)} r={12} fill={C.green} style={{ filter: `drop-shadow(0 0 14px ${C.green})` }} />}
    </svg>
  );
};

// TEND's mark (src/ui/brand-mark.tsx): the frame draws, then the request square slides in through the opening.
export const BrandMark: React.FC<{ size?: number; at?: number; color?: string }> = ({ size = 200, at = 0, color = C.green }) => {
  const f = useCurrentFrame();
  const frame = interpolate(f, [at, at + 16], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const line = interpolate(f, [at + 8, at + 18], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  const sq = useSpring(at + 14, { damping: 15, mass: 0.7 });
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ overflow: "visible" }}>
      <path d="M19 4.5H5.5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1H19" stroke={color} strokeWidth="2" strokeLinecap="square" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - frame} />
      <path d={`M${22 - 7 * line} 12H22`} stroke={color} strokeWidth="2" opacity={line > 0 ? 1 : 0} />
      <rect x={9 + (1 - sq) * 11} y="9" width="6" height="6" fill={color} opacity={Math.min(1, sq * 2)} />
    </svg>
  );
};

// Mark + letterspaced wordmark, as in the site header (src/components/marketing/logo.tsx).
export const Logo: React.FC<{ size?: number; at?: number; light?: boolean }> = ({ size = 120, at = 0, light }) => (
  <div style={{ display: "flex", alignItems: "center", gap: size * 0.42 }}>
    <BrandMark size={size} at={at} />
    <BlurIn at={at + 12} y={0}><div style={{ fontSize: size * 0.62, fontWeight: 600, letterSpacing: "0.16em", color: light ? C.ink : C.white }}>TEND</div></BlurIn>
  </div>
);

export const Cursor: React.FC<{ from: [number, number]; to: [number, number]; at: number; click: number; scale?: number }> = ({ from, to, at, click, scale = 1 }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = spring({ frame: f - at, fps, config: { damping: 20, mass: 1.1 } });
  const press = interpolate(f, [click - 3, click, click + 5], [1, 0.82, 1], clamp);
  const ring = interpolate(f, [click, click + 16], [0, 1], clamp);
  const x = from[0] + (to[0] - from[0]) * p, y = from[1] + (to[1] - from[1]) * p;
  return (
    <div style={{ position: "absolute", left: x, top: y, opacity: interpolate(f, [at - 6, at], [0, 1], clamp), transform: `scale(${scale})`, transformOrigin: "0 0" }}>
      {f >= click && <div style={{ position: "absolute", left: -40, top: -40, width: 80, height: 80, borderRadius: 99, border: `3px solid ${C.green}`, opacity: 1 - ring, transform: `scale(${0.4 + ring})` }} />}
      <svg width="44" height="54" viewBox="0 0 22 27" style={{ transform: `scale(${press})`, transformOrigin: "0 0", filter: "drop-shadow(0 4px 6px rgba(0,0,0,.35))" }}>
        <path d="M1 1 L1 21 L6.5 16 L10.5 25 L14 23.5 L10 15 L18 15 Z" fill={C.ink} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </div>
  );
};

export const Center: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", flexDirection: "column", ...style }}>{children}</AbsoluteFill>
);

// Real screenshots from public/screens, with their pixel sizes.
export const SHOTS = {
  overview: ["screens/overview-dark-2880.webp", 2880 / 1800],
  approvals: ["screens/approvals-dark-2880.webp", 2880 / 1800],
  activity: ["screens/activity-dark-2880.webp", 2880 / 1800],
  blocked: ["screens/activity-blocked-dark-2880.webp", 2880 / 1800],
  card: ["screens/approvals-card-dark-2168.webp", 2168 / 1320],
  policy: ["screens/policies-edit-dark-1380.webp", 1380 / 1120],
  ask: ["screens/step-ask-dark-1058.webp", 1058 / 900],
  decide: ["screens/step-decide-dark-704.webp", 704 / 138],
  ran: ["screens/step-ran-dark-2164.webp", 2164 / 280],
  phone: ["screens/phone-approvals-dark-1170.webp", 1170 / 2532],
} as const;
type Shot = keyof typeof SHOTS;

// A real screen that rises in from a 3D tilt; zoom keyframes are [frame, scale, focusX, focusY] (focus in 0–1 of the shot).
export const Screen: React.FC<{ shot: Shot; w: number; at?: number; tilt?: [number, number, number]; rest?: [number, number, number];
  zoom?: [number, number, number, number][]; radius?: number; children?: React.ReactNode; style?: React.CSSProperties }> = ({ shot, w, at = 0, tilt = [24, -10, 0], rest = [0, 0, 0], zoom, radius = 22, children, style }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const [src, ratio] = SHOTS[shot];
  const p = spring({ frame: f - at, fps, config: { damping: 20, mass: 1.1 } });
  const r = (i: number) => rest[i] + (tilt[i] - rest[i]) * (1 - p);
  const kf = zoom ?? [[0, 1, 0.5, 0.5]];
  const z = (i: number) => (kf.length === 1 ? kf[0][i] : interpolate(f, kf.map((k) => k[0]), kf.map((k) => k[i]), { ...clamp, easing: Easing.inOut(Easing.cubic) }));
  return (
    <div style={{ perspective: 2600, ...style }}>
      <div style={{ position: "relative", width: w, height: w / ratio, borderRadius: radius, overflow: "hidden", border: `1.5px solid ${C.line}`, background: C.surface,
        boxShadow: `0 50px 100px rgba(0,0,0,.45), 0 0 80px rgba(144,186,165,.06)`, opacity: Math.min(1, p * 1.4), filter: bl((1 - p) * 12),
        transform: `translateY(${(1 - p) * 90}px) rotateX(${r(0)}deg) rotateY(${r(1)}deg) rotateZ(${r(2)}deg)` }}>
        <div style={{ position: "absolute", inset: 0, transform: `scale(${z(1)})`, transformOrigin: `${z(2) * 100}% ${z(3) * 100}%` }}>
          <Img src={staticFile(src)} style={{ width: "100%", height: "100%", display: "block" }} />
          {children}
        </div>
      </div>
    </div>
  );
};

// Green highlight around a region of a screen (fractions of the shot).
export const Hi: React.FC<{ x: number; y: number; w: number; h: number; at: number; until?: number }> = ({ x, y, w, h, at, until }) => {
  const f = useCurrentFrame();
  const p = useSpring(at, { damping: 14, mass: 0.6 });
  const out = until === undefined ? 0 : interpolate(f, [until, until + 8], [0, 1], clamp);
  return (
    <div style={{ position: "absolute", left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%`, borderRadius: 14,
      border: `3px solid ${C.green}`, boxShadow: `0 0 0 6px rgba(144,186,165,.18), 0 0 40px rgba(144,186,165,.35)`, opacity: Math.min(1, p) * (1 - out), transform: `scale(${1.12 - 0.12 * p})` }} />
  );
};

// Terminal running the real quickstart (README: npm run demo).
export const Terminal: React.FC<{ at: number; width?: number }> = ({ at, width = 1040 }) => {
  const f = useCurrentFrame();
  const cmd = "npm run demo";
  const typed = cmd.slice(0, Math.max(0, Math.floor((f - at) / 2)));
  const done = at + cmd.length * 2 + 8;
  const rows: [string, string, string][] = [
    ["✓", C.green, "read_ticket      allowed by your rule"],
    ["?", C.white, "send_email       waiting for you (y/n)"],
    ["✕", C.mute, "delete_record    never: blocked"],
  ];
  return (
    <div style={{ width, borderRadius: 24, background: "#0b0a09", border: `1.5px solid ${C.line}`, boxShadow: "0 40px 90px rgba(0,0,0,.4)", fontFamily: mono, fontSize: 30, color: C.white, overflow: "hidden" }}>
      <div style={{ display: "flex", gap: 12, padding: "20px 26px", borderBottom: `1px solid ${C.line}` }}>
        {[0, 1, 2].map((i) => <span key={i} style={{ width: 16, height: 16, borderRadius: 99, background: "#3a3733" }} />)}
      </div>
      <div style={{ padding: "28px 34px", lineHeight: 1.75 }}>
        <div><span style={{ color: C.green }}>$ </span>{typed}<span style={{ opacity: f % 30 < 15 ? 1 : 0 }}>▍</span></div>
        {rows.map(([s, c, t], i) => (
          <div key={i} style={{ opacity: interpolate(f, [done + i * 9, done + i * 9 + 6], [0, 1], clamp), whiteSpace: "pre" }}><span style={{ color: c }}>{s}  </span>{t}</div>
        ))}
      </div>
    </div>
  );
};

