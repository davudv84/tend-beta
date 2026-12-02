import { cn } from "@/lib/utils";
import { darkSet, place, type Crop, type ScreenName } from "./screens";

/**
 * The stages of "What you control": each card is one real part of TEND's app, composed from its own screenshots (a sample workspace),
 * never drawn by hand. Every card uses a different arrangement of the same few ingredients: a crop of a real screen, laid in front of or
 * behind another crop of a real screen, with one soft shadow under whatever floats. Sizes are in container units (cqw: the stage's own
 * width), so a composition scales with its card; a phone gets bigger, closer crops so the text stays about the app's own size.
 */
export type ShowcaseKey = "agents" | "rules" | "approvals" | "activity" | "checks";

type Layer = {
  shot: ScreenName;
  /** The part of the screenshot shown: x, y and width in % of it. */
  crop: Crop;
  /** Width / height of the frame the crop fills. */
  aspect: number;
  /** Where the frame sits and how wide it is: a phone first, from the `sm` breakpoint up a desktop card. */
  at: string;
  /** The screenshot's width on screen, for the browser to pick a file. */
  sizes: string;
  /** Floating over another layer: a deeper shadow and a ring. A layer that is not floating bleeds off the stage's edge. */
  float?: boolean;
  /** Receding behind a front layer. */
  back?: boolean;
  /** The one layer that carries the card's alt text; the others repeat the same screen and are decorative. */
  main?: boolean;
};

const SHADOW = "shadow-[0_28px_56px_-20px_rgb(0_0_0/0.95),0_8px_20px_-8px_rgb(0_0_0/0.7)]";

export const SHOWCASE: Record<ShowcaseKey, Layer[]> = {
  // Who can act: the agents list, running off the card's right and bottom edges.
  agents: [
    { shot: "agents", crop: [19.4, 14, 46], aspect: 1, at: "left-[7cqw] top-[10cqw] w-[210cqw] sm:left-[8cqw] sm:top-[10cqw] sm:w-[118cqw]", sizes: "1100px", main: true },
  ],
  // What it may do: the rest of a policy behind, the rule that cannot be capped in front, offset on a diagonal.
  rules: [
    { shot: "policies-edit", crop: [2, 52, 52], aspect: 1.33, at: "left-[6cqw] top-[48cqw] w-[150cqw] sm:left-[8cqw] sm:top-[32cqw] sm:w-[84cqw]", sizes: "720px", back: true },
    { shot: "spend-locked", crop: [0, 0, 47], aspect: 3.7, at: "left-[8cqw] top-[9cqw] w-[104cqw] sm:left-[10cqw] sm:top-[9cqw] sm:w-[76cqw]", sizes: "720px", float: true, main: true },
  ],
  // What waits for you: a held request, and what happens when you allow it, stacked.
  approvals: [
    { shot: "step-ask", crop: [0, 0, 100], aspect: 1.48, at: "left-[6cqw] top-[7cqw] w-[128cqw] sm:left-[10cqw] sm:top-[7cqw] sm:w-[80cqw]", sizes: "560px", main: true },
    { shot: "step-decide", crop: [0, 0, 100], aspect: 704 / 138, at: "left-[8cqw] top-[100cqw] w-[96cqw] sm:left-[12cqw] sm:top-[63.5cqw] sm:w-[76cqw]", sizes: "560px", float: true },
  ],
  // What actually happened: the log filtered to what was blocked, and the row of the request that ran once.
  activity: [
    { shot: "activity-blocked", crop: [25.3, 34.6, 50], aspect: 1.1, at: "left-[7cqw] top-[9cqw] w-[236cqw] sm:left-[8cqw] sm:top-[9cqw] sm:w-[132cqw]", sizes: "1100px", back: true, main: true },
    { shot: "step-ran", crop: [9.5, 0, 58], aspect: 4.48, at: "left-[7cqw] top-[92cqw] w-[112cqw] sm:left-[9cqw] sm:top-[56cqw] sm:w-[82cqw]", sizes: "620px", float: true },
  ],
  // What TEND can confirm: the checks page with its own plain statement, and two checks read closely.
  checks: [
    { shot: "checks", crop: [19.5, 17, 46], aspect: 1, at: "left-[7cqw] top-[9cqw] w-[210cqw] sm:left-[8cqw] sm:top-[9cqw] sm:w-[118cqw]", sizes: "1100px", back: true, main: true },
    { shot: "checks", crop: [21.2, 55.5, 34], aspect: 2.2, at: "left-[7cqw] top-[76cqw] w-[104cqw] sm:left-[8cqw] sm:top-[60cqw] sm:w-[84cqw]", sizes: "620px", float: true },
  ],
};

function Frame({ layer, alt }: { layer: Layer; alt?: string }) {
  const set = darkSet(layer.shot);
  const [l, t, w, h] = place(layer.shot, layer.crop, layer.aspect).img;
  return (
    <div
      className={cn(
        "absolute overflow-hidden rounded-xl bg-[#141414] ring-1 ring-white/[0.1]",
        layer.float && SHADOW,
        layer.at,
      )}
      style={{ aspectRatio: layer.aspect }}
    >
      <picture className="contents">
        <source type="image/avif" srcSet={set.avif} sizes={layer.sizes} />
        <img src={set.src} srcSet={set.webp} sizes={layer.sizes} alt={alt ?? ""} loading="lazy" decoding="async" draggable={false} className="absolute max-w-none select-none" style={{ left: l, top: t, width: w, height: h }} />
      </picture>
    </div>
  );
}

/** One card's stage: a dark, quiet surface with its layers. */
export function Stage({ name, alt }: { name: ShowcaseKey; alt: string }) {
  return (
    <div className="@container relative aspect-[4/5] overflow-hidden rounded-[22px] border border-white/[0.09] bg-[#151515] shadow-[0_40px_80px_-48px_rgb(0_0_0/0.9)] sm:aspect-[14/11]">
      {/* A little light from above, so the surface reads as a surface and the layers sit on it. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgb(255_255_255/0.035),transparent_40%)]" />
      {SHOWCASE[name].filter((l) => !l.float).map((layer, i) => <Frame key={`b${i}`} layer={layer} alt={layer.main ? alt : undefined} />)}
      {/* What runs off the right and bottom edges fades into the surface rather than being cut through a word. */}
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-[26cqw] sm:w-[18cqw] bg-gradient-to-l from-[#151515] to-transparent" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[16cqw] bg-gradient-to-t from-[#151515] to-transparent" />
      {SHOWCASE[name].filter((l) => l.float).map((layer, i) => <Frame key={`f${i}`} layer={layer} alt={layer.main ? alt : undefined} />)}
    </div>
  );
}
