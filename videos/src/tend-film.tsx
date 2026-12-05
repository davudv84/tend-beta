import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, Sequence, useCurrentFrame } from "remotion";
import { bl, BlurIn, BrandMark, C, Center, Cursor, Logo, Pill, sans } from "./kit";
// Real screens: clicked through the read-only live demo on tendhq.dev (banner and account row cropped off).
import overview from "../captures/overview.webp";
import approvals from "../captures/approvals.webp";
import card from "../captures/approval-card.webp";
import activity from "../captures/activity.webp";
import activityBlocked from "../captures/activity-blocked.webp";
import rules from "../captures/rules.webp";
import rulesMore from "../captures/rules-more.webp";

// One film, built on the Mercury Books launch structure: promise, product reveal, a dashboard click-through,
// three captioned feature demos, wordmark. Silent until the design is approved.
export const TOTAL = 1110;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const out = Easing.bezier(0.22, 1, 0.36, 1);
const io = Easing.inOut(Easing.cubic);
const r = (f: number, a: number, b: number, from = 0, to = 1, easing = out) => interpolate(f, [a, b], [from, to], { ...clamp, easing });

// Capture size in CSS px (2x screenshots of a 1440-wide window, cropped to 789 high).
const CW = 1440, CH = 789;

// Dark field with a soft green glow from below and slow dust, the film's backdrop.
const Field: React.FC = () => {
  const f = useCurrentFrame();
  const breathe = 0.85 + 0.15 * Math.sin(f / 40);
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <AbsoluteFill style={{ background: `radial-gradient(60% 55% at ${50 + 6 * Math.sin(f / 90)}% 112%, rgba(144,186,165,${0.26 * breathe}), transparent 70%)` }} />
      {Array.from({ length: 70 }, (_, i) => {
        const x = (i * 977) % 1920, y0 = (i * 563) % 1080, sp = 0.15 + (i % 7) * 0.05;
        const y = (((y0 - f * sp) % 1080) + 1080) % 1080;
        return <div key={i} style={{ position: "absolute", left: x, top: y, width: 2 + (i % 3), height: 2 + (i % 3), borderRadius: 9, background: C.white, opacity: 0.06 + 0.08 * (0.5 + 0.5 * Math.sin(f / 15 + i)) }} />;
      })}
    </AbsoluteFill>
  );
};

// A scene that un-blurs in and blurs out through the dark field; neighbours never double-expose.
const Part: React.FC<{ from: number; to: number; children: React.ReactNode }> = ({ from, to, children }) => (
  <Sequence from={from} durationInFrames={to - from}>
    <PartInner len={to - from}>{children}</PartInner>
  </Sequence>
);
const PartInner: React.FC<{ len: number; children: React.ReactNode }> = ({ len, children }) => {
  const f = useCurrentFrame();
  const a = r(f, 0, 10), z = r(f, len - 8, len, 0, 1, Easing.in(Easing.cubic));
  // Every scene keeps a slow push, so text holds never sit dead still.
  return <AbsoluteFill style={{ opacity: a * (1 - z), filter: bl((1 - a) * 14 + z * 14), transform: `scale(${1 + 0.04 * (f / len)})` }}>{children}</AbsoluteFill>;
};

// Two centered lines, the second one dimmer: the film's caption voice.
const Lines: React.FC<{ a: string; b: string; at: number; size?: number }> = ({ a, b, at, size = 64 }) => (
  <Center style={{ fontFamily: sans, letterSpacing: "-0.03em", fontWeight: 600, fontSize: size, lineHeight: 1.18, textAlign: "center" }}>
    <BlurIn at={at}><div style={{ color: C.white }}>{a}</div></BlurIn>
    <BlurIn at={at + 14}><div style={{ color: C.mute }}>{b}</div></BlurIn>
  </Center>
);

const Chip: React.FC<{ size?: number; glow?: number }> = ({ size = 40, glow = 0 }) => (
  <div style={{ display: "inline-flex", alignItems: "center", gap: size * 0.4, padding: `${size * 0.32}px ${size * 0.6}px`, borderRadius: size * 0.4, background: C.surface, border: `1px solid ${C.line}`, boxShadow: `0 0 ${20 + glow * 60}px rgba(144,186,165,${0.15 + glow * 0.45})` }}>
    <BrandMark size={size} at={-99} />
    <span style={{ fontSize: size * 0.72, fontWeight: 600, letterSpacing: "0.16em", color: C.white }}>TEND</span>
  </div>
);

// Real screen at width w. Children are positioned in the capture's CSS px.
const Shot: React.FC<{ src: string; w: number; children?: React.ReactNode; style?: React.CSSProperties }> = ({ src, w, children, style }) => {
  const s = w / CW;
  return (
    <div style={{ position: "relative", width: w, height: CH * s, borderRadius: 18, overflow: "hidden", boxShadow: "0 50px 140px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.08)", ...style }}>
      <Img src={src} style={{ width: w, height: CH * s, display: "block" }} />
      <div style={{ position: "absolute", left: 0, top: 0, width: CW, height: CH, transform: `scale(${s})`, transformOrigin: "0 0" }}>{children}</div>
    </div>
  );
};

// A capture that rises into place, then drifts in with the camera toward (fx, fy).
const Cam: React.FC<{ at: number; zoom: [number, number]; span: [number, number]; focus: [number, number]; children: React.ReactNode }> = ({ at, zoom, span, focus, children }) => {
  const f = useCurrentFrame();
  const rise = r(f, at, at + 28);
  const z = interpolate(f, span, zoom, { ...clamp, easing: io });
  return (
    <Center style={{ perspective: 2200 }}>
      <div style={{ transform: `translateY(${(1 - rise) * 90}px) rotateX(${(1 - rise) * 16}deg) scale(${z})`, transformOrigin: `${focus[0] * 100}% ${focus[1] * 100}%` }}>{children}</div>
    </Center>
  );
};

// A real page swap on click: before `at` one capture, from `at` the next.
// Lets the cursor leave after its click, so it never sits on what the camera pushes toward.
const Gone: React.FC<{ at: number; children: React.ReactNode }> = ({ at, children }) => {
  const f = useCurrentFrame();
  return <div style={{ position: "absolute", inset: 0, opacity: 1 - r(f, at, at + 10) }}>{children}</div>;
};

const Swap: React.FC<{ a: string; b: string; at: number; w: number; children?: React.ReactNode }> = ({ a, b, at, w, children }) => {
  const f = useCurrentFrame();
  return <Shot src={f < at ? a : b} w={w}>{children}</Shot>;
};

// Centered feature label with an icon, like a chapter card.
const Label: React.FC<{ icon: string; text: string }> = ({ icon, text }) => (
  <Center>
    <BlurIn at={12}>
      <div style={{ display: "flex", alignItems: "center", gap: 22, fontFamily: sans, fontSize: 50, fontWeight: 500, letterSpacing: "-0.02em", color: C.white }}>
        <svg width={44} height={44} viewBox="0 0 24 24" fill="none" stroke={C.green} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={icon} /></svg>
        {text}
      </div>
    </BlurIn>
  </Center>
);
const CHECK = "M20 6 9 17l-5-5";
const LIST = "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01";
const RULE = "M14 3v4a1 1 0 0 0 1 1h4M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2zM9 13h6M9 17h6";

// Hook, second beat: three real screens fanned in depth, drifting toward camera.
const Fan: React.FC = () => {
  const f = useCurrentFrame();
  const cards = [rules, activity, overview];
  return (
    <AbsoluteFill style={{ perspective: 1800 }}>
      {cards.map((src, i) => {
        const t = r(f, 6 + i * 7, 40 + i * 7);
        const drift = f * 0.9;
        return (
          <div key={i} style={{ position: "absolute", left: 420 + i * 230, top: 230 + i * 60, opacity: t, transform: `translateZ(${-500 + i * 220 + drift}px) rotateY(${-24 + i * 3}deg) rotateX(${10}deg) translateY(${(1 - t) * 160}px)` }}>
            <Shot src={src} w={900} />
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// Product intro: the promise on the left, a ribbed glass panel with the TEND chip on the right.
const Intro: React.FC = () => {
  const f = useCurrentFrame();
  const press = f >= 70 ? r(f, 70, 90) : 0;
  return (
    <AbsoluteFill style={{ fontFamily: sans }}>
      <div style={{ position: "absolute", left: 160, top: 430, fontSize: 60, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.18 }}>
        <BlurIn at={8}><div style={{ color: C.white }}>TEND holds risky tool calls</div></BlurIn>
        <BlurIn at={20}><div style={{ color: C.mute }}>until you say yes.</div></BlurIn>
      </div>
      <div style={{ position: "absolute", left: 1180, top: 150, width: 560, height: 780, borderRadius: 28, overflow: "hidden", transform: `translateY(${r(f, 0, 40, 60, 0)}px)`, opacity: r(f, 0, 24),
        background: "repeating-linear-gradient(90deg, rgba(255,255,255,.055) 0 2px, rgba(255,255,255,.015) 2px 14px), radial-gradient(70% 50% at 50% 55%, rgba(144,186,165,.34), rgba(17,16,14,.9) 75%)", border: `1px solid ${C.line}` }}>
        <Center><div style={{ transform: `scale(${f >= 70 && f < 76 ? 0.94 : 1})` }}><Chip size={44} glow={0.4 + 0.6 * press + 0.2 * Math.sin(f / 9)} /></div></Center>
        <Cursor from={[520, 700]} to={[300, 410]} at={38} click={70} />
      </div>
    </AbsoluteFill>
  );
};

// "Introducing TEND": the cursor clicks the chip and the camera goes through it into the app.
const Introducing: React.FC = () => {
  const f = useCurrentFrame();
  const through = r(f, 52, 78, 0, 1, Easing.in(Easing.cubic));
  return (
    <AbsoluteFill style={{ fontFamily: sans, transform: `scale(${1 + through * 5})`, transformOrigin: "1060px 540px", opacity: 1 - r(f, 66, 80) }}>
      <Center style={{ flexDirection: "row", gap: 28 }}>
        <BlurIn at={6}><div style={{ fontSize: 56, fontWeight: 500, letterSpacing: "-0.02em", color: C.white }}>Introducing</div></BlurIn>
        <BlurIn at={16}><div style={{ transform: `scale(${f >= 48 && f < 54 ? 0.94 : 1})` }}><Chip size={46} glow={r(f, 48, 60)} /></div></BlurIn>
      </Center>
      <Cursor from={[1500, 900]} to={[1080, 560]} at={24} click={48} />
    </AbsoluteFill>
  );
};

// "Allow once" is read-only (faded) in the demo; its active state is drawn over the capture.
const CardScene: React.FC = () => {
  const f = useCurrentFrame();
  const W = 1500, H = (W * 770) / 2168, s = W / 1084; // card crop: 1084 x 385 CSS px
  const t = r(f, 0, 30);
  const z = interpolate(f, [0, 120], [1, 1.07], { ...clamp, easing: io });
  const toast = r(f, 66, 84);
  return (
    <Center style={{ fontFamily: sans }}>
      <div style={{ transform: `translateY(${(1 - t) * 70}px) scale(${(0.94 + 0.06 * t) * z})`, transformOrigin: "20% 80%" }}>
        <div style={{ position: "relative", width: W, height: H, borderRadius: 18, overflow: "hidden", boxShadow: "0 50px 140px rgba(0,0,0,.6)" }}>
          <Img src={card} style={{ width: W, height: H, display: "block" }} />
          <div style={{ position: "absolute", left: 0, top: 0, transform: `scale(${s})`, transformOrigin: "0 0" }}>
            <div style={{ position: "absolute", left: 25, top: 331, width: 125.7, height: 44, borderRadius: 8, background: "#176b50", opacity: r(f, 54, 60), color: "#fff", fontSize: 16, fontWeight: 500, display: "flex", alignItems: "center", justifyContent: "center" }}>Allow once</div>
            <Cursor from={[420, 470]} to={[96, 356]} at={26} click={54} scale={1 / s} />
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "center", marginTop: 34, opacity: toast, transform: `translateY(${(1 - toast) * 20}px)` }}>
          <Pill green size={30} style={{ padding: "16px 30px", fontWeight: 600 }}>Allowed · this exact request runs once</Pill>
        </div>
      </div>
    </Center>
  );
};

const Outro: React.FC = () => (
  <Center style={{ fontFamily: sans }}>
    <Logo size={130} at={6} />
    <BlurIn at={34} style={{ marginTop: 64 }}><Pill green size={40} style={{ padding: "20px 42px", fontWeight: 600 }}>tendhq.dev</Pill></BlurIn>
    <BlurIn at={48} style={{ marginTop: 44 }}><div style={{ fontSize: 26, color: C.mute }}>TEND is in beta, for testing with fictional data.</div></BlurIn>
  </Center>
);

const W = 1640; // screen width for the click-through passages

export const TendFilm: React.FC = () => (
  <AbsoluteFill style={{ fontFamily: sans }}>
    <Field />
    <Part from={0} to={84}><Lines a="Your AI agents ask." b="You decide." at={8} /></Part>
    <Part from={84} to={156}><Fan /></Part>
    <Part from={156} to={252}><Intro /></Part>
    <Sequence from={252} durationInFrames={80}><Introducing /></Sequence>
    <Part from={330} to={470}>
      <Cam at={0} zoom={[1, 1.07]} span={[10, 150]} focus={[0.3, 0.45]}>
        <Swap a={overview} b={approvals} at={96} w={W}>
          <Cursor from={[1100, 700]} to={[82, 121]} at={52} click={93} scale={CW / W} />
        </Swap>
      </Cam>
    </Part>
    <Part from={470} to={530}><Label icon={CHECK} text="Nothing happens until you allow it." /></Part>
    <Part from={530} to={650}><CardScene /></Part>
    <Part from={650} to={710}><Label icon={LIST} text="Nothing is summarized away." /></Part>
    <Part from={710} to={840}>
      <Cam at={0} zoom={[1, 1.32]} span={[66, 128]} focus={[0.6, 0.66]}>
        <Swap a={activity} b={activityBlocked} at={62} w={W}>
          <Gone at={74}><Cursor from={[1000, 650]} to={[614, 230]} at={26} click={59} scale={CW / W} /></Gone>
        </Swap>
      </Cam>
    </Part>
    <Part from={840} to={900}><Label icon={RULE} text="Anything they do not list is blocked." /></Part>
    <Part from={900} to={1010}>
      <Cam at={0} zoom={[1, 1.3]} span={[56, 108]} focus={[0.62, 0.9]}>
        <Swap a={rules} b={rulesMore} at={50} w={W}>
          <Gone at={60}><Cursor from={[1150, 760]} to={[770, 588]} at={18} click={47} scale={CW / W} /></Gone>
        </Swap>
      </Cam>
    </Part>
    <Sequence from={1000}><Outro /></Sequence>
  </AbsoluteFill>
);
