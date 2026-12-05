import React from "react";
import { AbsoluteFill } from "remotion";
import { BlurIn, C, Center, Cursor, Hi, Logo, Pill, Scene, Screen, SelectBox, Terminal, Thread, WordSwap } from "./kit";
import { at, CtaScene, film, FocusLine, G, H, KeyGlyph, LogStack, Side } from "./scenes";

const Float: React.FC<{ x: number; y: number; t: number; children: React.ReactNode }> = ({ x, y, t, children }) => (
  <div style={{ position: "absolute", left: x, top: y }}><BlurIn at={t} y={30}>{children}</BlurIn></div>
);
const Top: React.FC<{ t?: number; size?: number; children: React.ReactNode }> = ({ t = 0, size = 72, children }) => (
  <AbsoluteFill style={{ alignItems: "center", top: 96 }}><BlurIn at={t}><H size={size}>{children}</H></BlurIn></AbsoluteFill>
);
const At: React.FC<{ x: number; y: number; children: React.ReactNode }> = ({ x, y, children }) => <div style={{ position: "absolute", left: x, top: y }}>{children}</div>;

// Regions of the real screens (fractions of each screenshot), measured from public/screens.
const ASK = { allow: [0.16, 0.7], deny: [0.42, 0.7], exact: [0.035, 0.39, 0.93, 0.13], note: [0.03, 0.79, 0.9, 0.07] } as const;
const CARD = { exact: [0.018, 0.232, 0.964, 0.093], action: [0.012, 0.748, 0.3, 0.045] } as const;
const POLICY = { allowNotes: [0.034, 0.768, 0.087, 0.053], allowRead: [0.034, 0.92, 0.087, 0.053], ask: [0.126, 0.385, 0.14, 0.053], never: [0.272, 0.615, 0.092, 0.053] } as const;
const hi = (r: readonly number[], t: number, until?: number) => <Hi x={r[0]} y={r[1]} w={r[2]} h={r[3]} at={t} until={until} />;

// 1 — Launch film: the whole product.
export const Hero = film("hero", [["send", "change", "spend"], ["nobody"], ["meet"], ["asks"], ["allow"], ["ask"], ["never"], ["log"], ["local"], ["cta"]], [
  (g) => (
    <Scene dur={g.dur}>
      <Float x={250} y={250} t={g.marks[0] + 6}><Pill isMono>send_email</Pill></Float>
      <Float x={1380} y={330} t={g.marks[1]}><Pill isMono>update_record</Pill></Float>
      <Float x={360} y={760} t={g.marks[2]}><Pill isMono>pay_invoice</Pill></Float>
      <Center>
        <BlurIn><div style={{ fontSize: 46, color: C.mute, marginBottom: 30 }}>Your AI agent can</div></BlurIn>
        <SelectBox at={g.marks[0]}><WordSwap words={["Send.", "Change.", "Spend."]} marks={g.marks} size={190} style={{ width: 820 }} /></SelectBox>
      </Center>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur} light>
      <Thread frames={36} y={760} amp={50} />
      <Center><BlurIn at={g.marks[0]}><H size={170}>Nobody checks first.</H></BlurIn></Center>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <Center><Logo size={210} at={g.marks[0] - 8} /></Center>
      <AbsoluteFill style={{ alignItems: "center", top: 790 }}><BlurIn at={g.marks[0] + 24}><Pill>A checkpoint between your agent and what it can do</Pill></BlurIn></AbsoluteFill>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <Top>Before a tool runs, your agent asks <G>TEND.</G></Top>
      <At x={310} y={230}><Screen shot="overview" w={1300} at={4} tilt={[32, 0, 0]} rest={[10, 0, 0]} zoom={[[0, 1, 0.5, 0.2], [g.dur, 1.08, 0.5, 0.2]]} /></At>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <Side title={<G>Allow.</G>} sub="Your rule says it's fine." t={g.marks[0]} />
      <At x={980} y={150}>
        <Screen shot="policy" w={820} at={g.marks[0] + 4} zoom={[[at(g, 0, 0.15), 1, 0.2, 0.85], [at(g, 0, 0.45), 1.35, 0.2, 0.85]]}>
          {hi(POLICY.allowNotes, at(g, 0, 0.45))}{hi(POLICY.allowRead, at(g, 0, 0.55))}
        </Screen>
      </At>
    </Scene>
  ),
  (g) => {
    const click = at(g, 0, 0.66);
    return (
      <Scene dur={g.dur}>
        <Side title="Ask me." sub="You see the exact request." t={g.marks[0]} />
        <At x={980} y={140}>
          <Screen shot="ask" w={820} at={g.marks[0] + 4}>
            {hi(ASK.exact, at(g, 0, 0.3), click - 14)}
            <Cursor from={[760, 760]} to={[ASK.allow[0] * 820, ASK.allow[1] * 697]} at={click - 22} click={click} />
          </Screen>
        </At>
        <At x={1040} y={870}><Screen shot="decide" w={700} at={click + 8} tilt={[0, 0, 0]} radius={14} /></At>
      </Scene>
    );
  },
  (g) => (
    <Scene dur={g.dur}>
      <Side title="Never." sub="Blocked, every time." t={g.marks[0]} />
      <At x={860} y={220}>
        <Screen shot="blocked" w={1000} at={g.marks[0] + 2} zoom={[[g.marks[0] + 14, 1, 0.63, 0.68], [g.marks[0] + 44, 1.5, 0.63, 0.68]]}>
          <Hi x={0.598} y={0.445} w={0.072} h={0.5} at={g.marks[0] + 46} />
        </Screen>
      </At>
    </Scene>
  ),
  (g) => <LogStack g={g} title={<>Every decision,<br /><G>logged.</G></>} />,
  (g) => (
    <FocusLine light g={g} parts={[
      [g.marks[0], <>Runs on your<br />own computer.</>],
      [at(g, 0, 0.45), <>Your API keys<br />never reach TEND.</>],
    ]} />
  ),
  (g) => <CtaScene g={g} />,
]);

// 2 — Feature film: Ask me first.
export const AskMe = film("askme", [["some"], ["stops"], ["exact"], ["once"], ["no"], ["cta"]], [
  (g) => (
    <Scene dur={g.dur}>
      <Float x={220} y={200} t={4}><Pill isMono>send_email</Pill></Float>
      <Float x={1400} y={260} t={10}><Pill isMono>pay_invoice</Pill></Float>
      <Float x={1250} y={800} t={16}><Pill isMono>delete_record</Pill></Float>
      <Thread frames={40} y={700} amp={40} />
      <Center><BlurIn at={g.marks[0]}><H size={130} style={{ textAlign: "center" }}>Some actions shouldn't<br /><G>run on their own.</G></H></BlurIn></Center>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur} light>
      <Top>Your agent stops, and asks you.</Top>
      <At x={140} y={270}><Screen shot="approvals" w={1220} at={4} tilt={[26, -10, 0]} rest={[6, -6, 0]} /></At>
      <At x={1450} y={220}><Screen shot="phone" w={320} at={18} tilt={[20, 14, 0]} rest={[4, -4, 0]} radius={40} /></At>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <Top t={g.marks[0]}>The exact request.</Top>
      <At x={310} y={240}>
        <Screen shot="card" w={1300} at={g.marks[0] + 6} zoom={[[at(g, 0, 0.2), 1, 0, 0.28], [at(g, 0, 0.5), 1.2, 0, 0.28]]}>
          {hi(CARD.exact, at(g, 0, 0.5))}
        </Screen>
      </At>
    </Scene>
  ),
  (g) => {
    const click = at(g, 0, 0.15);
    return (
      <Scene dur={g.dur}>
        <At x={120} y={190}>
          <Screen shot="ask" w={820} at={-10} tilt={[0, 0, 0]}>
            <Cursor from={[760, 760]} to={[ASK.allow[0] * 820, ASK.allow[1] * 697]} at={click - 20} click={click} />
          </Screen>
        </At>
        <At x={1040} y={210}><BlurIn at={click + 4}><H size={110}>Runs once.<br /><G>Never twice.</G></H></BlurIn></At>
        <At x={1040} y={560}><Screen shot="decide" w={740} at={click + 10} tilt={[0, 0, 0]} radius={14} /></At>
        <At x={1040} y={760}><Screen shot="ran" w={780} at={at(g, 0, 0.5)} tilt={[0, 0, 0]} radius={14} /></At>
      </Scene>
    );
  },
  (g) => {
    const click = at(g, 0, 0.3);
    return (
      <Scene dur={g.dur} light>
        <At x={140} y={400}><BlurIn at={g.marks[0] - 4}><H size={120}>Say no.<br />Nothing runs.</H></BlurIn></At>
        <At x={1000} y={190}>
          <Screen shot="ask" w={800} at={g.marks[0]} tilt={[0, 0, 0]}>
            <Cursor from={[760, 760]} to={[ASK.deny[0] * 800, ASK.deny[1] * 680]} at={click - 20} click={click} />
            {hi(ASK.note, click + 10)}
          </Screen>
        </At>
      </Scene>
    );
  },
  (g) => <CtaScene g={g} line="Ask me first." />,
]);

// 3 — Feature film: your computer, your keys.
export const Keys = film("keys", [["where"], ["stay"], ["local"], ["never"], ["log"], ["rules"], ["cta"]], [
  (g) => (
    <Scene dur={g.dur}>
      <Center style={{ gap: 70 }}>
        <SelectBox at={2}><div style={{ padding: "40px 30px" }}><KeyGlyph size={260} /></div></SelectBox>
        <BlurIn at={g.marks[0]}><H size={110}>Where do your agent's keys live?</H></BlurIn>
      </Center>
    </Scene>
  ),
  (g) => <FocusLine light g={g} parts={[[g.marks[0], <>With TEND, they<br />stay with you.</>]]} />,
  (g) => (
    <Scene dur={g.dur}>
      <Top t={g.marks[0]} size={80}>Runs on your own computer.</Top>
      <Center style={{ top: 90 }}>
        <div style={{ position: "relative", padding: 50, borderRadius: 48, border: `3px dashed ${C.green}88` }}>
          <div style={{ position: "absolute", top: -26, left: 50 }}><Pill size={26} style={{ background: C.bg }}>Your computer</Pill></div>
          <Terminal at={g.marks[0] + 10} width={1000} />
        </div>
      </Center>
    </Scene>
  ),
  (g) => (
    <Scene dur={g.dur}>
      <Top t={g.marks[0]}>Only the action reaches <G>TEND.</G></Top>
      <AbsoluteFill style={{ alignItems: "center", top: 196 }}>
        <BlurIn at={at(g, 0, 0.15)}><Pill size={26} style={{ gap: 16 }}><KeyGlyph size={52} />Your API key stays with your agent</Pill></BlurIn>
      </AbsoluteFill>
      <At x={340} y={290}>
        <Screen shot="card" w={1240} at={g.marks[0] + 6}>
          {hi(CARD.exact, at(g, 0, 0.35))}{hi(CARD.action, at(g, 0, 0.6))}
        </Screen>
      </At>
    </Scene>
  ),
  (g) => <LogStack g={g} title={<>Every decision,<br /><G>on your machine.</G></>} />,
  (g) => (
    <Scene dur={g.dur}>
      <At x={140} y={250}>
        {[["Allow.", 0], ["Ask me.", 0.2], ["Never.", 0.42]].map(([w, s]) => (
          <BlurIn key={w as string} at={at(g, 0, s as number)}><H size={130}>{w}</H></BlurIn>
        ))}
        <BlurIn at={at(g, 0, 0.68)} style={{ marginTop: 30 }}><H size={130}><G>Your rules.</G></H></BlurIn>
      </At>
      <At x={1000} y={160}>
        <Screen shot="policy" w={800} at={4}>
          {hi(POLICY.allowNotes, at(g, 0, 0))}{hi(POLICY.ask, at(g, 0, 0.2))}{hi(POLICY.never, at(g, 0, 0.42))}
        </Screen>
      </At>
    </Scene>
  ),
  (g) => <CtaScene g={g} />,
]);
