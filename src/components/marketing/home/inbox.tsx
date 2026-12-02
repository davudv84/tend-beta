"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { BrandMark } from "@/ui/brand-mark";
import { RequestCardView } from "@/ui/request-card-view";
import { DemoButton } from "@/ui/demo-button";
import { HeroBackdrop } from "../hero-backdrop";
import { Container, PrimaryLink, QuietLink } from "../kit";

/**
 * The top of the homepage: TEND's approvals queue, working. Three sample requests wait in the app's own request card (RequestCardView,
 * the same markup the app renders), the visitor answers them, and each answer writes a row into an Activity strip whose rows carry a
 * SHA-256 of the row before them, as TEND's log does. Everything is local and labelled "Sample workspace": nothing reaches an agent.
 */

type Kind = "run" | "spend" | "unknown";
type Sample = { id: string; agent: string; tool: string; action: string; kind: Kind; exact: string; item?: string; why: "shell" | "refund" | "email" };
type Row = { id: string; time: string; agent: string; what: string; outcome: "ran" | "denied" | "blocked"; hash?: string };

const SAMPLES: Sample[] = [
  { id: "req_7f3a91", agent: "Claude Code · checkout-service", tool: "shell", action: "Bash", kind: "run", exact: "git push origin feature/discount-codes", why: "shell" },
  { id: "req_2c80d4", agent: "Support agent", tool: "issue_refund", action: "refund", kind: "spend", exact: "Refund €42.00 to the card used for order #48213", item: "order-48213", why: "refund" },
  { id: "req_b51e07", agent: "Research agent", tool: "send_email", action: "send", kind: "unknown", exact: "Email the weekly brief to team@example.com", item: "team-mailing-list", why: "email" },
];
/** What was already in the sample log before the visitor arrived: one blocked by a rule, one that ran within the rules. */
const SEED: Row[] = [
  { id: "evt_01", time: "18:40", agent: "Nightly data sync", what: "Drop table orders_staging", outcome: "blocked" },
  { id: "evt_02", time: "19:02", agent: "Support agent", what: "Draft a reply to ticket #9921", outcome: "ran" },
];
const CLOCK = ["19:06", "19:07", "19:09"];

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Each row's hash covers its own fields and the previous row's hash, so editing any earlier row changes every hash after it. */
async function chain(rows: Row[]): Promise<Row[]> {
  const out: Row[] = [];
  let prev = "0".repeat(64);
  for (const r of rows) {
    const hash = await sha256(`${prev}|${r.id}|${r.time}|${r.agent}|${r.what}|${r.outcome}`);
    out.push({ ...r, hash });
    prev = hash;
  }
  return out;
}

export function InboxHero({ accounts, demo }: { accounts: boolean; demo: boolean }) {
  const t = useT();
  const f = t.front;
  const create = accounts ? "/account/sign-up" : "/operator";
  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden bg-[#181818]">
      <HeroBackdrop />
      <Container className="grid gap-9 pt-9 pb-20 md:gap-12 md:pt-20 lg:grid-cols-12 lg:items-center lg:gap-10 lg:pt-24 lg:pb-28">
        <div className="lg:col-span-5">
          <h1 id="hero-title" className="mk-display max-w-[13ch] text-[clamp(2.6rem,5.4vw,4.75rem)] text-balance">{f.title}</h1>
          <p className="mt-5 max-w-[38ch] text-[17px] leading-[1.5] text-foreground/75 md:text-[19px]">{f.body}</p>
          <div className="mt-8 flex flex-wrap gap-2.5 [&>a]:whitespace-nowrap">
            {demo ? <DemoButton note={false} /> : <PrimaryLink href={create} size="lg">{f.create}</PrimaryLink>}
            {demo
              ? <QuietLink href={create} size="lg">{f.create}</QuietLink>
              : <QuietLink href="/how-it-works" size="lg">{f.hero.howItWorks}</QuietLink>}
          </div>
          {demo && <p className="mt-3 text-[13px] text-foreground/60">{f.liveDemoNote}</p>}
        </div>
        <div className="lg:col-span-7">
          <Inbox />
        </div>
      </Container>
    </section>
  );
}

function Inbox() {
  const t = useT();
  const r = t.home.request;
  const k = t.land.inbox;
  const [queue, setQueue] = useState<Sample[]>(SAMPLES);
  const [rows, setRows] = useState<Row[]>(SEED);
  const [step, setStep] = useState<"ask" | "confirm">("ask");
  const [status, setStatus] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const answered = useRef(0);

  // Hash the log whenever it changes; rows render without a hash for the instant before it lands.
  useEffect(() => {
    if (rows.every((x) => x.hash)) return;
    let live = true;
    chain(rows).then((c) => { if (live) setRows(c); });
    return () => { live = false; };
  }, [rows]);

  const current = queue[0];
  const decide = (allowed: boolean) => {
    if (!current) return;
    const time = CLOCK[Math.min(answered.current, CLOCK.length - 1)];
    answered.current += 1;
    const id = `evt_${current.id.slice(4)}`;
    setRows((prev) => [...prev.map((x) => ({ ...x, hash: undefined })), { id, time, agent: current.agent.split(" · ")[0], what: current.exact, outcome: allowed ? "ran" : "denied" }]);
    setFresh(id);
    setStatus(allowed ? r.allowed : r.denied);
    setStep("ask");
    setQueue((q) => q.slice(1));
  };
  const reset = () => { setQueue(SAMPLES); setRows(SEED); setStep("ask"); setStatus(""); setFresh(null); answered.current = 0; };

  const kind = current ? { run: r.kind.run, spend: r.kind.spend, unknown: r.kind.unknown }[current.kind] : "";
  const confirmBody = current?.kind === "spend" ? r.confirmSpend : r.confirmUnknown;
  const shown = rows.slice(-4);

  return (
    <div className="ib-console overflow-hidden rounded-[24px] border border-white/[0.09] bg-[#141414] shadow-[0_40px_90px_-40px_rgb(0_0_0/0.95),0_12px_28px_-14px_rgb(0_0_0/0.6)]">
      <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-5 py-3.5 text-[13px]">
        <span className="flex items-center gap-2 font-medium text-foreground/90"><BrandMark className="size-4 text-sage" />{k.label}</span>
        <span className="text-foreground/55 tabular-nums">{k.sample} · {k.waiting(queue.length)}</span>
      </div>

      <div className="ui-next p-2.5 sm:p-3" data-theme="dark">
        {current ? (
          <div className="relative isolate" style={{ paddingBottom: `${Math.min(queue.length - 1, 2) * 9}px` }}>
          {/* The requests still waiting, as the edges of the cards stacked behind this one. */}
          {queue.slice(1, 3).map((q, i) => (
            <div key={q.id} aria-hidden className="absolute inset-x-0 rounded-[18px] border border-border bg-surface" style={{ top: 0, bottom: `${(Math.min(queue.length - 1, 2) - 1 - i) * 9}px`, marginInline: `${(i + 1) * 14}px`, opacity: 1 - (i + 1) * 0.28, zIndex: -1 - i }} />
          ))}
          <div key={current.id} className="ib-rise relative">
            <RequestCardView
              kind={kind}
              loud
              sentence={r.sentence(current.tool, current.agent, current.item ?? "", current.action)}
              meta={`${r.asked("just now")} · ${r.lapsesIn(11)}`}
              exact={{ label: r.exact, text: current.exact, mono: current.kind === "run" }}
              item={current.item ? { label: r.rows.item, value: current.item } : undefined}
              why={{ label: r.why, value: k.why[current.why] }}
              step={step}
              confirm={{ title: r.confirmTitle, body: confirmBody, yes: r.confirm, back: r.back }}
              labels={{ allow: r.allow, deny: r.deny, details: r.details, saving: r.saving, promise: r.promise }}
              onAllow={() => (current.kind === "run" ? decide(true) : setStep("confirm"))}
              onDeny={() => decide(false)}
              onConfirm={() => decide(true)}
              onBack={() => setStep("ask")}
              change={<Link href="/product/rules" className="underline underline-offset-2 hover:text-foreground">{r.change}</Link>}
              details={[
                { label: r.rows.assistant, value: current.agent },
                { label: r.rows.action, value: `${current.tool} · ${current.action}`, mono: true },
                { label: r.rows.id, value: current.id, mono: true },
              ]}
              className="rounded-[18px] border border-border bg-surface p-5 shadow-[0_10px_24px_-14px_rgb(0_0_0/0.8)] md:p-6"
            />
          </div>
          </div>
        ) : (
          <div className="ib-rise grid min-h-[300px] place-items-center rounded-[18px] border border-border bg-surface p-8 text-center">
            <div>
              <BrandMark className="mx-auto size-7 text-sage" />
              <p className="mt-4 text-heading">{k.empty}</p>
              <button type="button" onClick={reset} className="mk-press mt-5 inline-flex h-10 items-center rounded-full border border-border px-4 text-small text-foreground hover:bg-white/[0.05]">{k.reset}</button>
            </div>
          </div>
        )}
        {queue.length > 1 && (
          <div className="sr-only">
            <p>{k.next}</p>
            <ul>{queue.slice(1).map((q) => <li key={q.id}>{r.sentence(q.tool, q.agent, q.item ?? "", q.action)}</li>)}</ul>
          </div>
        )}
      </div>

      <p role="status" aria-live="polite" className="sr-only">{status}</p>

      <div className="border-t border-white/[0.07] px-5 pt-3.5 pb-4">
        <div className="flex items-baseline justify-between gap-4">
          <p className="text-[13px] font-medium text-foreground/85">{k.activity}</p>
          <p className="hidden text-[12px] text-foreground/50 sm:block">{k.try}</p>
        </div>
        <ol className="mt-2.5 grid">
          {shown.map((row) => (
            <li key={row.id} className={cn("ib-row grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-t border-white/[0.06] py-2 text-[13px] first:border-t-0 sm:grid-cols-[3.25rem_8.5rem_minmax(0,1fr)_auto_5.5rem]", fresh === row.id && "ib-fresh")}>
              <span className="hidden text-foreground/45 tabular-nums sm:block">{row.time}</span>
              <span className="hidden truncate text-foreground/80 sm:block">{row.agent}</span>
              <span className="min-w-0">
                <span className="block truncate text-foreground/70">{row.what}</span>
                <span className="mt-0.5 block font-mono text-[11px] text-foreground/40 sm:hidden">{row.time} · {row.hash ? `#${row.hash.slice(0, 7)}` : "#·······"}</span>
              </span>
              <Outcome outcome={row.outcome} labels={k} />
              <span className="hidden font-mono text-[11.5px] text-foreground/40 tabular-nums sm:block" title={row.hash}>{row.hash ? `#${row.hash.slice(0, 7)}` : "#·······"}</span>
            </li>
          ))}
        </ol>
        <p className="mt-2.5 text-[12px] leading-snug text-foreground/45">{k.chain}</p>
      </div>
    </div>
  );
}

function Outcome({ outcome, labels }: { outcome: Row["outcome"]; labels: { ran: string; notAllowed: string; byRule: string } }) {
  const text = outcome === "ran" ? labels.ran : outcome === "denied" ? labels.notAllowed : labels.byRule;
  return (
    <span className={cn("inline-flex items-center gap-1.5 justify-self-end text-[12.5px] whitespace-nowrap", outcome === "ran" ? "text-sage" : "text-foreground/55")}>
      <span aria-hidden className={cn("size-1.5 rounded-full", outcome === "ran" ? "bg-sage" : outcome === "blocked" ? "bg-clay/80" : "bg-white/35")} />
      {text}
    </span>
  );
}
