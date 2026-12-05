import React from "react";
import { AbsoluteFill } from "remotion";
import { BlurIn, C, Center, Mark, Pill, Scene, SelectBox, Terminal, Thread, Wordmark, WordSwap, FlipPill, Roll } from "./kit";
import { ApprovalCard, at, CtaScene, Diagram, film, FocusLine, H, KeyGlyph, LogScene } from "./scenes";

const Float: React.FC<{ x: number; y: number; t: number; children: React.ReactNode }> = ({ x, y, t, children }) => (
  <div style={{ position: "absolute", left: x, top: y }}><BlurIn at={t} y={30}>{children}</BlurIn></div>
);

// 1 — Launch film: the whole product in about 40 seconds.
export const Hero = film("hero", [["send", "change", "spend"], ["nobody"], ["meet"], ["asks"], ["allow"], ["ask"], ["never"], ["log"], ["local"], ["cta"]], [
  (g) => (
    <Scene dur={g.dur} dark>
      <Float x={250} y={250} t={g.marks[0] + 6}><Pill tone="ghost" isMono>send_email</Pill></Float>
      <Float x={1380} y={330} t={g.marks[1]}><Pill tone="ghost" isMono>update_record</Pill></Float>
      <Float x={360} y={760} t={g.marks[2]}><Pill tone="ghost" isMono>pay_invoice</Pill></Float>
      <Center>
        <BlurIn at={0}><div style={{ fontSize: 46, color: C.mute, marginBottom: 30 }}>Your AI agent can</div></BlurIn>
        <SelectBox at={g.marks[0]}><WordSwap words={["Send.", "Change.", "Spend."]} marks={g.marks} size={190} style={{ width: 820 }} /></SelectBox>
      </Center>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur} dark glow={C.amber}>
      <Thread at={0} frames={36} y={760} amp={50} color={C.amber} />
      <Center><BlurIn at={g.marks[0]}><H size={170}>Nobody checks <span style={{ color: C.amber }}>first.</span></H></BlurIn></Center>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur} dark>
      <Thread at={0} frames={20} y={540} amp={30} />
      <Center style={{ flexDirection: "row", gap: 56 }}>
        <Mark size={230} at={g.marks[0] - 6} />
        <BlurIn at={g.marks[0] + 14}><Wordmark size={190} dark /></BlurIn>
      </Center>
      <AbsoluteFill style={{ alignItems: "center", top: 780 }}><BlurIn at={g.marks[0] + 26}><Pill tone="ghost">A checkpoint for what your agent does</Pill></BlurIn></AbsoluteFill>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <AbsoluteFill style={{ alignItems: "center", top: 120 }}><BlurIn><H size={68}>Before a tool runs, your agent asks.</H></BlurIn></AbsoluteFill>
      <Diagram line1={at(g, 0, 0.2)} branches={at(g, 0, 0.55)} />
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <Side title={<span style={{ color: C.green }}>Allow.</span>} sub="Your rule says it's fine." t={g.marks[0]} />
      <div style={{ position: "absolute", left: 980, top: 330 }}>
        <BlurIn at={g.marks[0] + 6}>
          <div style={{ background: C.card, borderRadius: 32, padding: 44, width: 760, boxShadow: "0 30px 70px rgba(60,48,30,.12)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontFamily: "monospace", fontSize: 44 }}>read_ticket</span>
              <FlipPill at={at(g, 0, 0.45)} a={["neutral", "Checking rule"]} b={["green", "Allowed"]} />
            </div>
            <div style={{ marginTop: 34, paddingTop: 26, borderTop: "1.5px solid rgba(17,16,14,.07)", fontSize: 30, color: C.mute }}>
              Rule · <span style={{ fontFamily: "monospace", color: C.text }}>read_ticket:read:allow</span>
            </div>
          </div>
        </BlurIn>
      </div>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <Side title={<span style={{ color: "#b46a1c" }}>Ask me.</span>} sub="You see the exact action." t={g.marks[0]} />
      <div style={{ position: "absolute", left: 900, top: 250 }}>
        <BlurIn at={g.marks[0] + 4}><ApprovalCard width={840} to={at(g, 0, 0.35)} subject={at(g, 0, 0.45)} click={at(g, 0, 0.66)} /></BlurIn>
      </div>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur} dark glow={C.red}>
      <Side title={<>Never.</>} sub="Blocked, every time." t={g.marks[0]} dark />
      <div style={{ position: "absolute", left: 1000, top: 300, display: "flex", flexDirection: "column", gap: 26 }}>
        {[0, 1, 2].map((i) => <Attempt key={i} t={g.marks[0] + 10 + i * 14} />)}
      </div>
    </Scene>
  ),
  (g) => <LogScene g={g} />,
  (g) => (
    <FocusLine g={g} parts={[
      [g.marks[0], <>Runs on your<br />own computer.</>],
      [at(g, 0, 0.45), <>Your API keys<br /><span style={{ color: C.sage }}>never reach TEND.</span></>],
    ]} />
  ),
  (g) => <CtaScene g={g} />,
]);

const Side: React.FC<{ title: React.ReactNode; sub: string; t: number; dark?: boolean }> = ({ title, sub, t, dark }) => (
  <div style={{ position: "absolute", left: 150, top: 380 }}>
    <BlurIn at={t - 4}><H size={190}>{title}</H></BlurIn>
    <BlurIn at={t + 10}><div style={{ fontSize: 46, color: dark ? C.mute : C.mute, marginTop: 24 }}>{sub}</div></BlurIn>
  </div>
);

const Attempt: React.FC<{ t: number }> = ({ t }) => (
  <BlurIn at={t} y={20}>
    <div style={{ width: 700, display: "flex", justifyContent: "space-between", alignItems: "center", padding: "30px 38px", borderRadius: 26, background: C.ink2, border: "1.5px solid rgba(236,229,214,.12)" }}>
      <span style={{ fontFamily: "monospace", fontSize: 38, color: C.cream }}>delete_record</span>
      <FlipPill at={t + 12} a={["dark", "Checking rule"]} b={["red", "Blocked"]} />
    </div>
  </BlurIn>
);

// 2 — Feature film: Ask me first.
export const AskMe = film("askme", [["some"], ["stops"], ["exact"], ["once"], ["no"], ["cta"]], [
  (g) => (
    <Scene dur={g.dur} dark glow={C.amber}>
      <Float x={220} y={200} t={4}><Pill tone="ghost" isMono>send_email</Pill></Float>
      <Float x={1400} y={260} t={10}><Pill tone="ghost" isMono>pay_invoice</Pill></Float>
      <Float x={1250} y={800} t={16}><Pill tone="ghost" isMono>delete_record</Pill></Float>
      <Thread at={0} frames={40} y={700} amp={40} color={C.amber} />
      <Center><BlurIn at={g.marks[0]}><H size={130} style={{ textAlign: "center" }}>Some actions shouldn't<br /><span style={{ color: C.amber }}>run on their own.</span></H></BlurIn></Center>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <AbsoluteFill style={{ alignItems: "center", top: 120 }}><BlurIn><H size={68}>Your agent stops, and asks you.</H></BlurIn></AbsoluteFill>
      <Diagram line1={at(g, 0, 0.15)} branches={at(g, 0, 0.6)} travel />
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <AbsoluteFill style={{ alignItems: "center", top: 110 }}><BlurIn at={g.marks[0]}><H size={76}>The exact action.</H></BlurIn></AbsoluteFill>
      <Center style={{ top: 70 }}><BlurIn at={g.marks[0] + 8}><ApprovalCard to={at(g, 0, 0.3)} subject={at(g, 0, 0.62)} /></BlurIn></Center>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <div style={{ position: "absolute", left: 120, top: 260 }}><ApprovalCard width={820} click={at(g, 0, 0.12)} /></div>
      <div style={{ position: "absolute", left: 1100, top: 270 }}>
        <BlurIn at={at(g, 0, 0.15)}><div style={{ fontSize: 34, color: C.mute }}>Runs</div></BlurIn>
        <Roll from={0} to={1} at={at(g, 0, 0.25)} frames={18} size={190} color={C.text} />
        <BlurIn at={at(g, 0, 0.6)} style={{ marginTop: 60 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
            <span style={{ fontSize: 34, color: C.mute }}>Run it again?</span>
            <FlipPill at={at(g, 0, 0.7)} a={["neutral", "Checking"]} b={["red", "Used · never twice"]} />
          </div>
        </BlurIn>
      </div>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur} dark glow={C.red}>
      <div style={{ position: "absolute", left: 150, top: 390 }}><BlurIn at={g.marks[0] - 4}><H size={150}>Say no.<br /><span style={{ color: C.mute }}>Nothing runs.</span></H></BlurIn></div>
      <div style={{ position: "absolute", left: 920, top: 270 }}><BlurIn at={g.marks[0]}><ApprovalCard dark width={840} to={-99} subject={-99} decline={at(g, 0, 0.35)} /></BlurIn></div>
    </Scene>
  ),
  (g) => <CtaScene g={g} line="Ask me first." />,
]);

// 3 — Feature film: your computer, your keys.
export const Keys = film("keys", [["where"], ["stay"], ["local"], ["never"], ["log"], ["rules"], ["cta"]], [
  (g) => (
    <Scene dur={g.dur} dark>
      <Center style={{ gap: 70 }}>
        <SelectBox at={2}><div style={{ padding: "40px 30px" }}><KeyGlyph size={260} /></div></SelectBox>
        <BlurIn at={g.marks[0]}><H size={110}>Where do your agent's keys live?</H></BlurIn>
      </Center>
    </Scene>
  ),
  (g) => (
    <FocusLine g={g} parts={[[g.marks[0], <>With TEND, they<br /><span style={{ color: C.sage }}>stay with you.</span></>]]} />
  ),
  (g) => (
    <Scene dur={g.dur} dark>
      <AbsoluteFill style={{ alignItems: "center", top: 110 }}><BlurIn at={g.marks[0]}><H size={80}>Runs on your own computer.</H></BlurIn></AbsoluteFill>
      <Center style={{ top: 90 }}>
        <div style={{ position: "relative", padding: 50, borderRadius: 48, border: `3px dashed ${C.sage}66` }}>
          <div style={{ position: "absolute", top: -26, left: 50 }}><Pill tone="dark" size={26}>Your computer</Pill></div>
          <Terminal at={g.marks[0] + 10} width={1000} />
        </div>
      </Center>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <AbsoluteFill style={{ alignItems: "center", top: 120 }}><BlurIn at={g.marks[0]}><H size={76}>Only the action reaches TEND.</H></BlurIn></AbsoluteFill>
      <Diagram line1={at(g, 0, 0.4)} branches={9999} travel />
      <div style={{ position: "absolute", left: 210, top: 690 }}>
        <BlurIn at={at(g, 0, 0.1)}><Pill size={28} style={{ gap: 16 }}><KeyGlyph size={56} color={C.text} />API key · stays with the agent</Pill></BlurIn>
      </div>
    </Scene>
  ),
  (g) => <LogScene g={g} title={<>Every decision,<br /><span style={{ color: C.sage }}>on your machine.</span></>} />,
  (g) => (
    <Scene dur={g.dur}>
      <Center style={{ gap: 60 }}>
        <div style={{ display: "flex", gap: 34 }}>
          <BlurIn at={at(g, 0, 0)}><Pill tone="green" size={64}>Allow</Pill></BlurIn>
          <BlurIn at={at(g, 0, 0.2)}><Pill tone="amber" size={64}>Ask me</Pill></BlurIn>
          <BlurIn at={at(g, 0, 0.42)}><Pill tone="red" size={64}>Never</Pill></BlurIn>
        </div>
        <BlurIn at={at(g, 0, 0.68)}><H size={150}>Your rules.</H></BlurIn>
      </Center>
    </Scene>
  ),
  (g) => <CtaScene g={g} />,
]);

