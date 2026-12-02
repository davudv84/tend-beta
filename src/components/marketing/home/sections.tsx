"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { ArrowLeftIcon, ArrowRightIcon, BotIcon, CheckIcon, GlobeIcon, MinusIcon, PlugIcon, UsersIcon, WorkflowIcon } from "lucide-react";
import { useT } from "@/i18n/client";
import { BRAND_ICONS } from "@/lib/brand-icons";
import REPORT from "@/lib/verification-report.json";
import { INTEGRATIONS, statusOf, type IntegrationCategory, type IntegrationId } from "@/lib/integrations-catalog";
import { cn } from "@/lib/utils";
import { BrandMark } from "@/ui/brand-mark";
import { DemoButton } from "@/ui/demo-button";
import { HeroBackdrop } from "../hero-backdrop";
import { Band, Container, PrimaryLink, QuietLink } from "../kit";
import { Reveal } from "../reveal";
import { darkSet, place, type Crop, type ScreenName } from "./screens";
import { Stage, type ShowcaseKey } from "./showcase";

/**
 * The homepage after the passage, one idea per section: why TEND exists, what you control, the moment that matters in the real app,
 * how to start, what it works with, and what the beta does and doesn't do. Sections alternate between two near-black tones instead
 * of rules between them. Every claim follows docs/security-limitations.md, docs/connect.md and the integrations catalog.
 */

type Tone = "base" | "deep";
const TONE: Record<Tone, string> = { base: "bg-[#181818]", deep: "bg-[#131313]" };
const pad = "py-24 md:py-36";
const display = "mk-display text-[clamp(2.25rem,4.6vw,3.75rem)]";
const lead = "text-[17px] leading-[1.55] text-foreground/65 md:text-[18px]";

/** A section's head: the title on the left, its one sentence on the right, aligned to the title's last line (stacked on a phone). */
function Head({ id, title, body, center, className }: { id: string; title: string; body?: string; center?: boolean; className?: string }) {
  if (center) {
    return (
      <div className={cn("mx-auto max-w-[780px] text-center", className)}>
        <h2 id={id} className={display}>{title}</h2>
        {body && <p className={cn(lead, "mx-auto mt-6 max-w-[54ch]")}>{body}</p>}
      </div>
    );
  }
  return (
    <div className={cn("grid gap-6 lg:grid-cols-12 lg:items-end lg:gap-10", className)}>
      <h2 id={id} className={cn(display, "max-w-[17ch] lg:col-span-7")}>{title}</h2>
      {body && <p className={cn(lead, "max-w-[46ch] lg:col-span-5 lg:pb-2")}>{body}</p>}
    </div>
  );
}

/** The one link style of the homepage's sections: words and an arrow that moves a little on hover. */
export function TextLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("group inline-flex min-h-11 items-center gap-1.5 rounded-sm text-[15px] font-medium text-foreground/85 outline-none transition-colors hover:text-foreground", className)}>
      {children}<ArrowRightIcon className="size-3.5 transition-transform duration-300 ease-[var(--ease-out)] group-hover:translate-x-1" strokeWidth={2} aria-hidden />
    </Link>
  );
}

/** A real screen of the app (dark theme), cropped to `crop` and filling a frame of the given aspect. */
export function ScreenCrop({ name, crop, aspect, alt, sizes, className }: { name: ScreenName; crop: Crop; aspect: number; alt: string; sizes: string; className?: string }) {
  const set = darkSet(name);
  const [l, t, w, h] = place(name, crop, aspect).img;
  return (
    <div className={cn("relative overflow-hidden bg-[#181818]", className)} style={{ aspectRatio: aspect }}>
      <picture className="contents">
        <source type="image/avif" srcSet={set.avif} sizes={sizes} />
        <img src={set.src} srcSet={set.webp} sizes={sizes} alt={alt} loading="lazy" decoding="async" className="absolute max-w-none" style={{ left: l, top: t, width: w, height: h }} />
      </picture>
    </div>
  );
}

// ——— Why ———

/** The whole idea as one line of three: the agent asks, TEND answers by your rules, the tool runs only on a yes. */
export function Why() {
  const w = useT().land.why;
  const card = "rounded-2xl border border-white/[0.09] bg-[#1d1d1d] p-6";
  const verdicts = [["allow", "bg-sage"], ["ask", "bg-amber"], ["never", "bg-clay"]] as const;
  return (
    <Band label="why-title" line={false} className={TONE.base}>
      <Container className={pad}>
        <Head id="why-title" title={w.title} body={w.body} />
        <Reveal className="mt-16 md:mt-20">
          <div role="img" aria-label={w.diagram} className="grid items-center gap-0 lg:grid-cols-[minmax(0,1fr)_72px_minmax(0,1.15fr)_72px_minmax(0,1fr)]">
            <div className={card}>
              <p className="text-[13px] text-foreground/55">{w.agent}</p>
              <p className="mt-3 text-[15px] text-foreground/80">{w.asks}</p>
              <p className="mt-2 truncate rounded-lg border border-white/[0.08] bg-[#151515] px-3 py-2 font-mono text-[13px] text-foreground/90">{w.code}</p>
            </div>
            <Flow />
            <div className="relative overflow-hidden rounded-2xl border border-sage/35 bg-[#1b1d1c] p-6 shadow-[0_30px_60px_-30px_rgb(0_0_0/0.9)]">
              <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[linear-gradient(180deg,rgb(95_184_146/0.10),transparent)]" />
              <p className="relative flex items-center gap-2.5 text-[15px] font-medium text-foreground"><BrandMark className="size-5 text-sage" />{w.tend}</p>
              <ul className="relative mt-4 divide-y divide-white/[0.07] border-t border-white/[0.07]">
                {verdicts.map(([k, dot]) => (
                  <li key={k} className="flex items-center gap-3 py-2.5 text-[15px] text-foreground/85"><span aria-hidden className={cn("size-2 rounded-full", dot)} />{w.verdicts[k]}</li>
                ))}
              </ul>
            </div>
            <Flow />
            <div className={card}>
              <p className="text-[13px] text-foreground/55">{w.tools}</p>
              <p className="mt-3 text-[17px] leading-snug text-foreground/90">{w.runs}</p>
            </div>
          </div>
        </Reveal>
      </Container>
    </Band>
  );
}

/** The line between two steps, with a request travelling along it (still under reduced motion). */
function Flow() {
  return (
    <div aria-hidden className="relative mx-auto flex h-12 w-px items-center justify-center lg:h-px lg:w-full">
      <span className="absolute inset-0 bg-white/20" />
      <span className="mk-flow-dot absolute size-1.5 rounded-full bg-sage" />
    </div>
  );
}

// ——— What you control ———

/** The five cards, in the order of the story: who can act, what they may do, what waits for you, what happened, what TEND can confirm. */
const CONTROL: { key: ShowcaseKey; href: string }[] = [
  { key: "agents", href: "/product/agents" },
  { key: "rules", href: "/product/rules" },
  { key: "approvals", href: "/product/approvals" },
  { key: "activity", href: "/product/activity" },
  { key: "checks", href: "/product/checks" },
];

/** How fast the row drifts by itself, in pixels a second (as on the rest of the site). */
const DRIFT = 26;
/** Copies of the row: the strip stays inside the second and third and steps one copy's width whenever it leaves them. */
const COPIES = 4;

/**
 * What you control, as an endless row of cards that runs to both edges of the window: the same loop as "Everything around the approval"
 * on the main site. The cards are drawn four times in a row and the strip stays in the middle two by stepping one copy's width whenever it
 * leaves them, which nobody can see because the copies are identical. It drifts slowly to the left by itself and stops while the pointer
 * or the focus is on it, for a moment after anyone scrolls it, when it is off screen, and for good under reduced motion. Swipe, trackpad,
 * the arrows and the arrow keys all work, in both directions. Only the second copy is in the tab order and the accessibility tree.
 * shortcut: one copy (five cards, about 2900px) must be at least half a window wide; add copies if cards are removed or windows exceed ~5000px. No drag momentum.
 */
export function Control() {
  const t = useT();
  const c = t.land.control;
  const e = t.front.everything;
  const alts = t.land.passage.alts;
  const shots = t.front.shots;
  // One alt text per card, on the layer that is the card's main screen (the others repeat or support it).
  const alt: Record<ShowcaseKey, string> = { agents: shots.agents, rules: alts.rules, approvals: shots["step-ask"], activity: alts.activity, checks: shots.checks };
  const strip = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const n = CONTROL.length;
    const period = () => (el.children[n] as HTMLElement).offsetLeft - (el.children[0] as HTMLElement).offsetLeft;
    // Keep scrollLeft in [one copy, two copies): the same picture, one copy over, so the step cannot be seen.
    const wrap = () => {
      const w = period();
      if (el.scrollLeft < w) el.scrollLeft += w;
      else if (el.scrollLeft >= w * 2) el.scrollLeft -= w;
    };
    const home = () => { el.scrollLeft = period(); };
    home();
    addEventListener("resize", home);
    let idle = 0;
    const onScroll = () => { clearTimeout(idle); idle = window.setTimeout(wrap, 120); };
    el.addEventListener("scroll", onScroll, { passive: true });

    let frame = 0, last = 0, pos = el.scrollLeft, wrote = el.scrollLeft, quietUntil = 0, visible = false, held = false;
    const hold = () => { held = true; };
    const release = () => { held = false; };
    const on = [["pointerenter", hold], ["pointerleave", release], ["focusin", hold], ["focusout", release]] as const;
    for (const [name, fn] of on) el.addEventListener(name, fn);
    // Drag with a mouse, as a finger drags on a phone (touch and trackpad already scroll natively). A drag past a few pixels is not a click.
    let from: { x: number; left: number } | null = null, dragged = false;
    const down = (ev: PointerEvent) => { if (ev.pointerType === "mouse" && ev.button === 0) { from = { x: ev.clientX, left: el.scrollLeft }; dragged = false; } };
    const move = (ev: PointerEvent) => {
      if (!from) return;
      if (!dragged && Math.abs(ev.clientX - from.x) > 4) { dragged = true; el.setPointerCapture(ev.pointerId); el.dataset.drag = ""; }
      if (dragged) el.scrollLeft = from.left - (ev.clientX - from.x);
    };
    const up = () => { from = null; delete el.dataset.drag; };
    const noClick = (ev: MouseEvent) => { if (dragged) { ev.preventDefault(); ev.stopPropagation(); dragged = false; } };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("click", noClick, true);
    const io = new IntersectionObserver(([x]) => { visible = x.isIntersecting; });
    io.observe(el);
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      // Somebody moved it (a swipe, the wheel, an arrow): leave it alone for a moment.
      if (Math.abs(el.scrollLeft - wrote) > 2) quietUntil = now + 2500;
      if (visible && !held && now > quietUntil) {
        pos += (dt * DRIFT) / 1000;
        if (pos >= period() * 2) pos -= period();
        el.scrollLeft = pos;
      } else pos = el.scrollLeft;
      wrote = el.scrollLeft;
      frame = requestAnimationFrame(tick);
    };
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(idle);
      io.disconnect();
      removeEventListener("resize", home);
      el.removeEventListener("scroll", onScroll);
      for (const [name, fn] of on) el.removeEventListener(name, fn);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("click", noClick, true);
    };
  }, []);
  const move = (dir: 1 | -1) => {
    const el = strip.current;
    const card = el?.querySelector("li");
    if (!el || !card) return;
    el.scrollBy({ left: dir * (card.getBoundingClientRect().width + parseFloat(getComputedStyle(el).columnGap)), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const arrow = "mk-press grid size-11 place-items-center rounded-full border border-white/[0.14] text-foreground/80 outline-none hover:bg-white/[0.06]";
  // The row starts where the page's text starts and runs to the window's edge on both sides.
  const gutter = "px-5 sm:px-8 xl:px-[calc((100vw-1200px)/2+2rem)]";
  return (
    <Band label="control-title" line={false} className={TONE.deep}>
      <div className={pad}>
        <Container className="flex items-end justify-between gap-6">
          <div>
            <h2 id="control-title" className={cn(display, "max-w-[17ch]")}>{c.title}</h2>
            <p className="mt-4 text-[13px] text-foreground/55 md:hidden">{e.swipe}</p>
          </div>
          <div className="hidden gap-2 md:flex">
            <button type="button" onClick={() => move(-1)} aria-label={e.prev} className={arrow}><ArrowLeftIcon className="size-4" strokeWidth={1.75} aria-hidden /></button>
            <button type="button" onClick={() => move(1)} aria-label={e.next} className={arrow}><ArrowRightIcon className="size-4" strokeWidth={1.75} aria-hidden /></button>
          </div>
        </Container>
        {/* Focusable so the arrow keys scroll it. The strip scrolls inside its own box, so the page never gains a horizontal scrollbar. */}
        <ul ref={strip} tabIndex={0} aria-label={c.title} className={cn("mk-strip mt-12 flex cursor-grab gap-5 overflow-x-auto pb-2 select-none focus-visible:!outline-offset-[-2px] data-[drag]:cursor-grabbing md:mt-16", gutter)}>
          {Array.from({ length: COPIES }, (_, ci) => CONTROL.map(({ key, href }) => (
            <li key={`${ci}-${key}`} aria-hidden={ci !== 1 || undefined} inert={ci !== 1} className="w-[84vw] max-w-[560px] shrink-0">
              <Stage name={key} alt={ci === 1 ? alt[key] : ""} />
              <h3 className="mt-7 text-[22px] font-medium tracking-[-0.02em]">{c.items[key][0]}</h3>
              <p className="mt-2 max-w-[42ch] text-[16px] leading-[1.55] text-foreground/65">{c.items[key][1]}</p>
              <TextLink href={href} className="mt-3">{t.front.product[key].name}</TextLink>
            </li>
          )))}
        </ul>
      </div>
    </Band>
  );
}

// ——— The product ———

/** Where the three notes point on the Overview screenshot, in % of it: the request, the rule, and Allow once. */
const CALLOUTS = [["request", 67.8], ["rule", 73.7], ["once", 80]] as const;
/** The right edge of the waiting request's card on that screenshot, where the notes' lines start. */
const CARD_EDGE = 57.6;

/** The real product at the moment that matters, large: a request waiting for a person, with three notes on what you see. */
export function ProductView() {
  const t = useT();
  const v = t.land.view;
  return (
    <Band label="view-title" line={false} className={cn(TONE.base, "relative isolate overflow-hidden")}>
      <div aria-hidden className="absolute inset-x-0 top-[38%] -z-10 h-[60%] bg-[radial-gradient(50%_50%_at_50%_50%,rgb(95_184_146/0.07),transparent_70%)]" />
      <Container className={pad}>
        <Head id="view-title" title={v.title} body={v.body} center />
        {/* The desktop app from a tablet up; on a phone, the app's own phone screen, which can be read at that size. */}
        <Reveal className="mx-auto mt-14 hidden max-w-[1180px] md:mt-20 md:block">
          <figure className="rounded-[22px] border border-white/[0.1] bg-[#121212] p-2 shadow-[0_60px_120px_-50px_rgb(0_0_0/0.95)]">
            <div className="relative overflow-hidden rounded-[15px]">
              <ScreenCrop name="story-2" crop={[0, 0, 100]} aspect={1.6} alt={v.alt} sizes="(min-width: 1240px) 1180px, 94vw" />
              <div aria-hidden className="absolute inset-0 hidden lg:block">
                {CALLOUTS.map(([k, y]) => (
                  <div key={k} className="absolute flex items-center" style={{ left: `${CARD_EDGE}%`, top: `${y}%`, transform: "translateY(-50%)" }}>
                    <span className="size-1.5 rounded-full bg-sage" />
                    <span className="h-px w-12 bg-sage/60 xl:w-16" />
                    <span className="ml-3 rounded-md border border-white/[0.1] bg-[#121212]/90 px-2.5 py-1 text-[13.5px] whitespace-nowrap text-foreground/90 backdrop-blur-sm">{v.callouts[k]}</span>
                  </div>
                ))}
              </div>
            </div>
          </figure>
          {/* The same notes for everyone who doesn't see the drawing. */}
          <ul className="sr-only">{CALLOUTS.map(([k]) => <li key={k}>{v.callouts[k]}</li>)}</ul>
        </Reveal>
        {/* One whole phone screen with the waiting request and both buttons, sized by the window's width and height so it always fits. */}
        <Reveal className="mx-auto mt-12 md:hidden" style={{ width: "min(78vw, 300px, calc((100svh - 160px) * 0.455))" }}>
          <div className="rounded-[46px] border border-white/[0.14] bg-[#0b0b0b] p-[7px] shadow-[0_40px_80px_-30px_rgb(0_0_0/0.95),inset_0_0_0_1px_rgb(255_255_255/0.04)]">
            <ScreenCrop name="pstory-2" crop={[0, 0, 100]} aspect={1170 / 2532} alt={v.phoneAlt} sizes="300px" className="rounded-[39px]" />
          </div>
        </Reveal>
        <div className="mt-10 flex justify-center">
          <TextLink href="/product/approvals">{v.link}</TextLink>
        </div>
      </Container>
    </Band>
  );
}

// ——— What it works with ———

/** The order verified integrations are named in: the agents people run first, then frameworks, then the plain protocols. */
const ORDER: IntegrationId[] = ["claudeCode", "claude", "openai", "ollama", "langchain", "langgraph", "crewai", "autogen", "pydanticAi", "mastra", "mcp", "http", "openaiCompatible"];
/** The verified ones in three groups by the catalog's own categories. */
const GROUPS: ["agents" | "frameworks" | "protocols", IntegrationCategory[]][] = [["agents", ["agent", "provider"]], ["frameworks", ["framework"]], ["protocols", ["protocol"]]];
const rank = (id: IntegrationId) => { const i = ORDER.indexOf(id); return i < 0 ? ORDER.length : i; };
/** Where no official brand mark is in the catalog (brand-icons.ts), a neutral symbol stands in: never an invented logo or a letter. */
const FALLBACK: Partial<Record<IntegrationId, React.ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean }>>> = {
  openai: BotIcon, autogen: UsersIcon, pydanticAi: BotIcon, mastra: WorkflowIcon, http: GlobeIcon, openaiCompatible: PlugIcon,
};

/**
 * What TEND works with, from the catalog and its verification report: the verified ones in three small groups, then the rest, labelled
 * as such. "Verified" is TEND's own test suite, and the section says so; there is no certification, customer or partner here.
 */
export function Works() {
  const t = useT();
  const k = t.land.works;
  const by = (ok: (s: string) => boolean) => INTEGRATIONS.filter((i) => ok(statusOf(i))).sort((a, b) => rank(a.id) - rank(b.id));
  const verified = by((s) => s === "verified");
  const implemented = by((s) => s === "compatible" || s === "blocked");
  const planned = by((s) => s === "planned");
  const date = REPORT.generatedAt.slice(0, 10);
  return (
    <Band label="works-title" line={false} className={TONE.base}>
      <Container className={pad}>
        <Head id="works-title" title={k.title} body={k.body} />
        <Reveal className="mt-14 md:mt-20">
          <div className="grid gap-px overflow-hidden rounded-2xl border border-white/[0.09] bg-white/[0.09] md:grid-cols-3">
            {GROUPS.map(([g, cats]) => {
              const list = verified.filter((i) => cats.includes(i.category));
              if (!list.length) return null;
              return (
                <div key={g} className="bg-[#1a1a1a] p-6 md:p-7">
                  <h3 className="text-[13px] text-foreground/55">{k.groups[g]}</h3>
                  <ul className="mt-4 grid gap-3.5">
                    {list.map((i) => {
                      const Fallback = FALLBACK[i.id];
                      return (
                        <li key={i.id} className="flex items-center gap-3 text-[15.5px] tracking-[-0.01em] text-foreground/90">
                          <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg border border-white/[0.08] bg-[#222] text-foreground/85">
                            {i.logo ? <svg viewBox="0 0 24 24" className="size-[18px] fill-current"><path d={BRAND_ICONS[i.logo].path} /></svg>
                              : Fallback ? <Fallback className="size-[17px]" strokeWidth={1.6} aria-hidden /> : null}
                          </span>
                          <span className="min-w-0 flex-1 truncate">{i.name}</span>
                          <CheckIcon className="size-4 shrink-0 text-sage" strokeWidth={2.25} aria-label={k.verified} />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        </Reveal>
        <div className="mt-8 grid gap-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-start md:gap-12">
          <div className="grid gap-5">
            <p className="max-w-[62ch] text-[14.5px] leading-[1.55] text-foreground/65">{k.note(verified.length, date)}</p>
            {([[k.notTested, implemented], [k.planned, planned]] as const).filter(([, l]) => l.length).map(([label, list]) => (
              <div key={label}>
                <p className="text-[13.5px] text-foreground/60">{label}</p>
                <ul className="mt-2.5 flex flex-wrap gap-2">
                  {list.map((i) => <li key={i.id} className="rounded-full border border-dashed border-white/[0.16] px-3 py-1 text-[13.5px] text-foreground/65">{i.name}</li>)}
                </ul>
              </div>
            ))}
            <p className="max-w-[62ch] text-[13.5px] leading-[1.55] text-foreground/55">{k.generic}</p>
          </div>
          <ul className="flex flex-col md:items-end">
            <li><TextLink href="/verification-report">{k.report}</TextLink></li>
            <li><TextLink href="/docs">{k.docs}</TextLink></li>
          </ul>
        </div>
      </Container>
    </Band>
  );
}

// ——— Trust ———

/** The beta, said plainly: what TEND does today (tested) and what it doesn't, side by side, with the documents behind them. */
export function Trust() {
  const r = useT().land.trust;
  const links = [[r.links.limits, "/security"], [r.links.threat, "/threat-model"], [r.links.report, "/verification-report"]] as const;
  const lists = [[r.doesTitle, r.does, true], [r.notTitle, r.not, false]] as const;
  return (
    <Band label="trust-title" line={false} className={TONE.deep}>
      <Container className={pad}>
        <p className="inline-flex items-center gap-2 rounded-full border border-amber/30 bg-amber/[0.08] px-3 py-1 text-[13px] text-amber"><span aria-hidden className="size-1.5 rounded-full bg-amber" />{r.badge}</p>
        <Head id="trust-title" title={r.title} body={r.body} className="mt-6" />
        <div className="mt-14 grid gap-4 md:mt-20 md:grid-cols-2">
          {lists.map(([h, list, yes], n) => (
            <Reveal key={h} delay={n * 80} className="rounded-2xl border border-white/[0.08] bg-[#1a1a1a] p-7 md:p-9">
              <h3 className="flex items-center gap-3 text-[17px] font-medium">
                <span aria-hidden className={cn("grid size-7 place-items-center rounded-full", yes ? "bg-sage/15 text-sage" : "bg-white/[0.07] text-foreground/70")}>
                  {yes ? <CheckIcon className="size-4" strokeWidth={2.5} /> : <MinusIcon className="size-4" strokeWidth={2.5} />}
                </span>
                {h}
              </h3>
              <ul className="mt-6 divide-y divide-white/[0.07]">
                {list.map((x) => <li key={x} className="py-3.5 text-[16px] leading-[1.5] text-foreground/85 first:pt-0 last:pb-0">{x}</li>)}
              </ul>
            </Reveal>
          ))}
        </div>
        <ul className="mt-10 flex flex-wrap gap-x-8 gap-y-1">
          {links.map(([label, href]) => <li key={href}><TextLink href={href}>{label}</TextLink></li>)}
        </ul>
      </Container>
    </Band>
  );
}

// ——— The last word ———

/** The last word, in the hero's room: the dark gateway, the mark, two lines, one sentence and the main action. */
export function Closing({ accounts, demo }: { accounts: boolean; demo: boolean }) {
  const t = useT();
  const f = t.front;
  const c = t.land.closing;
  const create = accounts ? "/account/sign-up" : "/operator";
  return (
    <Band label="closing-title" line={false} className={cn(TONE.base, "relative isolate overflow-hidden")}>
      <HeroBackdrop />
      <Container className="py-32 text-center md:py-48">
        <BrandMark className="mx-auto size-10 text-sage" />
        <h2 id="closing-title" className="mk-display mx-auto mt-8 max-w-[18ch] text-[clamp(2.6rem,6vw,4.75rem)]">{f.closing.title.map((l, i) => <span key={l} className="block">{l}{i === 0 ? " " : ""}</span>)}</h2>
        <p className={cn(lead, "mx-auto mt-6 max-w-[44ch]")}>{demo ? c.bodyDemo : c.body}</p>
        <div className="mt-10 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
          {demo ? <DemoButton note={false} /> : <PrimaryLink href={create} size="lg">{f.create}</PrimaryLink>}
          <QuietLink href="/docs" size="lg" className="bg-[#181818]/40 backdrop-blur-sm">{c.docs}</QuietLink>
        </div>
      </Container>
    </Band>
  );
}
