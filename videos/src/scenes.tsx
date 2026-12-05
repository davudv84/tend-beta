import React from "react";
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame } from "remotion";
import { bl, BlurIn, C, Center, FPS, Group, Logo, Pill, Scene, Screen, timeline } from "./kit";

type Groups = Parameters<typeof timeline>;
// One film = the script's pacing + one scene per group. Silent for now: the voice comes once the design is approved.
export const film = (video: Groups[0], groups: string[][], scenes: ((g: Group) => React.ReactNode)[]) => {
  const tl = timeline(video, groups);
  const Comp: React.FC = () => (
    <AbsoluteFill style={{ background: C.bg }}>
      {tl.groups.map((g, i) => <Sequence key={i} from={g.from} durationInFrames={g.dur}>{scenes[i](g)}</Sequence>)}
    </AbsoluteFill>
  );
  return { Comp, total: tl.total };
};

// Frame at a share of a script line's length.
export const at = (g: Group, line: number, share = 0) => g.marks[line] + Math.round(g.lines[line].dur * share * FPS);

export const H: React.FC<{ size?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ size = 120, children, style }) => (
  <div style={{ fontSize: size, fontWeight: 700, letterSpacing: "-0.045em", lineHeight: 1.02, ...style }}>{children}</div>
);

export const G: React.FC<{ children: React.ReactNode }> = ({ children }) => <span style={{ color: C.green }}>{children}</span>;

// Big headline on the left, a real screen on the right.
export const Side: React.FC<{ title: React.ReactNode; sub: string; t: number; light?: boolean }> = ({ title, sub, t, light }) => (
  <div style={{ position: "absolute", left: 140, top: 390 }}>
    <BlurIn at={t - 4}><H size={170}>{title}</H></BlurIn>
    <BlurIn at={t + 10}><div style={{ fontSize: 44, color: light ? "#5c5a55" : C.mute, marginTop: 24 }}>{sub}</div></BlurIn>
  </div>
);

// Blur-to-focus line, swapping to the next part at its frame.
export const FocusLine: React.FC<{ g: Group; parts: [number, React.ReactNode][]; light?: boolean }> = ({ g, parts, light }) => {
  const f = useCurrentFrame();
  return (
    <Scene dur={g.dur} light={light}>
      <Center>
        {parts.map(([t, node], i) => {
          const next = parts[i + 1]?.[0];
          const pin = interpolate(f, [t, t + 22], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
          const pout = next === undefined ? 0 : interpolate(f, [next - 6, next + 2], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
          if (pin * (1 - pout) <= 0) return null;
          return <div key={i} style={{ position: "absolute", opacity: pin * (1 - pout), filter: bl((1 - pin) * 30 + pout * 20), transform: `scale(${1.08 - pin * 0.08})`, textAlign: "center" }}><H size={118}>{node}</H></div>;
        })}
      </Center>
    </Scene>
  );
};

// Every decision in the log: three real screens stacked in 3D, dropping in one by one.
export const LogStack: React.FC<{ g: Group; title: React.ReactNode }> = ({ g, title }) => {
  const s0 = g.marks[0] + 6;
  return (
    <Scene dur={g.dur}>
      <div style={{ position: "absolute", left: 140, top: 340, width: 700 }}>
        <BlurIn at={g.marks[0]}><H size={100}>{title}</H></BlurIn>
        <BlurIn at={s0 + 20}><div style={{ fontSize: 38, color: C.mute, marginTop: 34 }}>Nothing is summarized away.</div></BlurIn>
      </div>
      <div style={{ position: "absolute", left: 930, top: 300, transformStyle: "preserve-3d", transform: "rotateX(52deg) rotateZ(-32deg)" }}>
        {(["approvals", "blocked", "activity"] as const).map((shot, i) => <Slab key={shot} shot={shot} i={i} at={s0 + i * 12} />)}
      </div>
    </Scene>
  );
};

const Slab: React.FC<{ shot: "approvals" | "blocked" | "activity"; i: number; at: number }> = ({ shot, i, at: t }) => {
  const f = useCurrentFrame();
  const drop = interpolate(f, [t, t + 18], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: (x) => 1 - Math.pow(1 - x, 3) });
  return (
    <div style={{ position: "absolute", left: 0, top: 0, transform: `translateZ(${i * 110 + drop * 300}px)`, opacity: 1 - drop }}>
      <Screen shot={shot} w={760} at={-99} tilt={[0, 0, 0]} />
    </div>
  );
};

export const CtaScene: React.FC<{ g: Group; line?: string }> = ({ g, line = "Try it in 5 minutes." }) => (
  <Scene dur={g.dur}>
    <Center>
      <Logo size={150} at={0} />
      <BlurIn at={g.marks[0] + 10} style={{ marginTop: 70 }}><div style={{ fontSize: 64, fontWeight: 600, letterSpacing: "-0.03em" }}>{line}</div></BlurIn>
      <BlurIn at={at(g, 0, 0.55)} style={{ marginTop: 40 }}><Pill green size={44} style={{ padding: "22px 46px", fontWeight: 600 }}>tendhq.dev</Pill></BlurIn>
      <BlurIn at={at(g, 0, 0.55) + 14} style={{ marginTop: 44 }}><div style={{ fontSize: 26, color: C.mute }}>Beta · test with fictional data only</div></BlurIn>
    </Center>
  </Scene>
);

export const KeyGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 200, color = C.white }) => (
  <svg width={size} height={size * 0.5} viewBox="0 0 100 50" fill="none" stroke={color} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="22" cy="25" r="16" /><path d="M38 25 H92 M78 25 V38 M90 25 V35" />
  </svg>
);
