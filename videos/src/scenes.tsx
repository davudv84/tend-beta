import React from "react";
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame } from "remotion";
import { bl, BlurIn, C, Card, Center, Cursor, FlipPill, FPS, Group, Mark, mono, Pill, Roll, Scene, Thread, timeline, Voice, Wordmark, useSpring } from "./kit";

type Groups = Parameters<typeof timeline>;
// One film = voice timeline + one scene per group.
export const film = (video: Groups[0], groups: string[][], scenes: ((g: Group) => React.ReactNode)[]) => {
  const tl = timeline(video, groups);
  const Comp: React.FC = () => (
    <AbsoluteFill style={{ background: C.ink }}>
      {tl.groups.map((g, i) => (
        <Sequence key={i} from={g.from} durationInFrames={g.dur}>{scenes[i](g)}<Voice g={g} /></Sequence>
      ))}
    </AbsoluteFill>
  );
  return { Comp, total: tl.total };
};

export const at = (g: Group, line: number, share = 0) => g.marks[line] + Math.round(g.lines[line].dur * share * FPS);

export const H: React.FC<{ size?: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ size = 120, children, style }) => (
  <div style={{ fontSize: size, fontWeight: 700, letterSpacing: "-0.045em", lineHeight: 1.02, ...style }}>{children}</div>
);

const draw = (f: number, from: number, frames = 24) => interpolate(f, [from, from + frames], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: (t) => 1 - Math.pow(1 - t, 3) });

// Agent → TEND → Allow / Ask me / Never (Probo diagram on cream).
export const Diagram: React.FC<{ line1: number; branches: number; tool?: string; travel?: boolean }> = ({ line1, branches, tool = "send_email", travel }) => {
  const f = useCurrentFrame();
  const a = draw(f, line1, 26);
  const outs: [string, "green" | "amber" | "red", number][] = [["Allow", "green", 330], ["Ask me", "amber", 540], ["Never", "red", 750]];
  const dot = { stroke: C.green, strokeWidth: 6, strokeLinecap: "round" as const, strokeDasharray: "0.1 16", fill: "none" };
  const tx = 600 + a * 70;
  return (
    <AbsoluteFill>
      <svg width={1920} height={1080} style={{ position: "absolute" }}>
        <line x1={640} y1={540} x2={640 + a * 220} y2={540} {...dot} />
        {outs.map(([, , y], i) => {
          const b = draw(f, branches + i * 6, 22);
          const d = `M1060,540 C1180,540 1160,${y} 1290,${y}`;
          // solid path drawn in a mask reveals the dotted path progressively
          return (
            <g key={i}>
              <mask id={`m${i}`}><path d={d} stroke="#fff" strokeWidth={20} fill="none" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - b} /></mask>
              <path d={d} {...dot} mask={`url(#m${i})`} />
            </g>
          );
        })}
      </svg>
      <div style={{ position: "absolute", left: 150, top: 405 }}>
        <BlurIn><Card style={{ width: 460, padding: 36 }}>
          <div style={{ fontSize: 26, color: C.mute, marginBottom: 14 }}>Support agent</div>
          <div style={{ fontSize: 40, fontWeight: 600, marginBottom: 22 }}>wants to run</div>
          {!travel && <Pill isMono size={28}>{tool}</Pill>}
        </Card></BlurIn>
      </div>
      {travel && <div style={{ position: "absolute", left: tx, top: 462, opacity: a > 0 ? 1 : 0 }}><Pill isMono size={24} tone="neutral">{tool}</Pill></div>}
      <div style={{ position: "absolute", left: 870, top: 450 }}><Mark size={180} at={line1 + 10} assemble={false} /></div>
      {outs.map(([label, tone, y], i) => (
        <div key={label} style={{ position: "absolute", left: 1300, top: y - 36 }}>
          <BlurIn at={branches + 10 + i * 6} y={0}><Pill tone={tone} size={40}>{label}</Pill></BlurIn>
        </div>
      ))}
    </AbsoluteFill>
  );
};

// The approval card a person sees (product wording: Waiting for you / Allow once / Decline).
export const ApprovalCard: React.FC<{ to?: number; subject?: number; click?: number; decline?: number; dark?: boolean; width?: number }> = ({ to = -99, subject = -99, click, decline, dark, width = 860 }) => {
  const f = useCurrentFrame();
  const press = (t?: number) => (t !== undefined ? interpolate(f, [t - 2, t + 1, t + 6], [1, 0.94, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1);
  const field = (k: string, v: string, t: number) => (
    <BlurIn at={t} y={10}><div style={{ display: "flex", gap: 28, fontSize: 36, padding: "18px 0", borderTop: `1.5px solid ${dark ? "rgba(236,229,214,.08)" : "rgba(17,16,14,.07)"}` }}>
      <span style={{ width: 160, color: C.mute }}>{k}</span><span style={{ fontWeight: 500 }}>{v}</span></div></BlurIn>
  );
  const status = click !== undefined ? <FlipPill at={click + 4} a={["amber", "Waiting for you"]} b={["green", "Approved · ran once"]} />
    : decline !== undefined ? <FlipPill at={decline + 4} a={["amber", "Waiting for you"]} b={["red", "Declined · nothing ran"]} />
    : <Pill tone="amber">Waiting for you</Pill>;
  const struck = decline !== undefined ? draw(f, decline + 6, 14) : 0;
  return (
    <Card dark={dark} style={{ width, color: dark ? C.cream : C.text }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 26 }}>
        <div style={{ position: "relative", fontFamily: mono, fontSize: 44 }}>send_email
          <div style={{ position: "absolute", left: 0, top: "52%", height: 4, width: `${struck * 100}%`, background: C.red }} />
        </div>
        {status}
      </div>
      {field("To", "client 1042", to)}
      {field("Subject", "Invoice 42", subject)}
      <div style={{ display: "flex", gap: 20, marginTop: 30 }}>
        <div style={{ position: "relative", transform: click !== undefined ? `scale(${press(click)})` : undefined }}>
          <div style={{ background: C.green, color: "#fff", fontSize: 32, fontWeight: 600, padding: "20px 40px", borderRadius: 18 }}>Allow once</div>
          {click !== undefined && <Cursor from={[520, 300]} to={[150, 40]} at={click - 22} click={click} />}
        </div>
        <div style={{ position: "relative", transform: decline !== undefined ? `scale(${press(decline)})` : undefined }}>
          <div style={{ border: `2px solid ${dark ? "rgba(236,229,214,.25)" : "rgba(17,16,14,.18)"}`, fontSize: 32, fontWeight: 500, padding: "18px 38px", borderRadius: 18 }}>Decline</div>
          {decline !== undefined && <Cursor from={[420, 300]} to={[110, 40]} at={decline - 22} click={decline} />}
        </div>
      </div>
    </Card>
  );
};

// Every decision stacks into the log as isometric slabs (ElevenLabs), with a rolling count.
export const LogScene: React.FC<{ g: Group; title?: React.ReactNode }> = ({ g, title }) => {
  const s0 = g.marks[0] + 6;
  const rows: [string, string, string][] = [["Allowed", "read_ticket", C.sage], ["Approved once", "send_email", C.amber], ["Blocked", "delete_record", C.red]];
  return (
    <Scene dur={g.dur} dark>
      <div style={{ position: "absolute", left: 150, top: 300, width: 700 }}>
        <BlurIn at={g.marks[0]}><H size={104}>{title ?? <>Every decision,<br /><span style={{ color: C.sage }}>logged.</span></>}</H></BlurIn>
        <BlurIn at={s0 + 8} style={{ display: "flex", alignItems: "flex-end", gap: 24, marginTop: 60 }}>
          <Roll from={0} to={3} at={s0 + 10} frames={36} size={110} />
          <div style={{ fontSize: 32, color: C.mute, paddingBottom: 26 }}>decisions in your log</div>
        </BlurIn>
      </div>
      <div style={{ position: "absolute", left: 1000, top: 380, width: 640, height: 300, transformStyle: "preserve-3d", transform: "rotateX(56deg) rotateZ(-36deg)" }}>
        {rows.map(([label, tool, color], i) => <Slab key={i} i={i} at={s0 + i * 12} label={label} tool={tool} color={color} />)}
      </div>
    </Scene>
  );
};

const Slab: React.FC<{ i: number; at: number; label: string; tool: string; color: string }> = ({ i, at, label, tool, color }) => {
  const p = useSpring(at, { damping: 15, mass: 0.9 });
  return (
    <div style={{ position: "absolute", inset: 0, borderRadius: 28, transform: `translateZ(${i * 80 + (1 - p) * 260}px)`, opacity: p,
      background: "linear-gradient(135deg, #22352c, #13201a)", border: `2px solid ${color}88`, boxShadow: `0 0 50px ${color}33`, padding: "40px 46px", color: C.cream }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 40, fontWeight: 600 }}><span style={{ width: 20, height: 20, borderRadius: 99, background: color }} />{label}</div>
      <div style={{ fontFamily: mono, fontSize: 34, color: C.mute, marginTop: 16 }}>{tool}</div>
    </div>
  );
};

// Probo blur-to-focus line on the dark field.
export const FocusLine: React.FC<{ g: Group; parts: [number, React.ReactNode][] }> = ({ g, parts }) => {
  const f = useCurrentFrame();
  return (
    <Scene dur={g.dur} dark>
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

export const CtaScene: React.FC<{ g: Group; line?: string }> = ({ g, line = "Try it in 5 minutes." }) => (
  <Scene dur={g.dur}>
    <Center style={{ gap: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 48 }}>
        <Mark size={170} at={0} />
        <BlurIn at={16}><Wordmark size={150} /></BlurIn>
      </div>
      <BlurIn at={g.marks[0] + 4} style={{ marginTop: 56 }}><div style={{ fontSize: 60, fontWeight: 600, letterSpacing: "-0.03em" }}>{line}</div></BlurIn>
      <BlurIn at={at(g, 0, 0.55)} style={{ marginTop: 40 }}><Pill tone="dark" size={46} style={{ padding: "22px 46px" }}>tendhq.dev</Pill></BlurIn>
      <BlurIn at={at(g, 0, 0.55) + 14} style={{ marginTop: 44 }}><div style={{ fontSize: 26, color: C.mute }}>Beta · test with fictional data only</div></BlurIn>
    </Center>
  </Scene>
);

export const KeyGlyph: React.FC<{ size?: number; color?: string }> = ({ size = 200, color = C.cream }) => (
  <svg width={size} height={size * 0.5} viewBox="0 0 100 50" fill="none" stroke={color} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="22" cy="25" r="16" /><path d="M38 25 H92 M78 25 V38 M90 25 V35" />
  </svg>
);

export { Thread };
