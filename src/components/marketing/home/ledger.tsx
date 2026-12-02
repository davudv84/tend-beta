"use client";

import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { Band, Container } from "../kit";
import { TextLink } from "./sections";

const VERDICTS = [["allow", "bg-sage"], ["ask", "bg-amber"], ["never", "bg-clay"]] as const;

/**
 * The three verdicts as a ledger: one grid, the verdict in a fixed first column with the same dot-and-word treatment as the Activity
 * strip's outcomes, what it does beside it, and the action that has it in the sample workspace. The real rules screen follows in the
 * carousel below, so it is not repeated here.
 */
export function Ledger() {
  const t = useT();
  const l = t.land.ledger;
  return (
    <Band label="ledger-title" line={false} className="bg-[#131313]">
      <Container className="py-24 md:py-36">
        <div className="grid gap-6 lg:grid-cols-12 lg:items-end lg:gap-10">
          <h2 id="ledger-title" className="mk-display max-w-[15ch] text-[clamp(2.25rem,4.6vw,3.75rem)] lg:col-span-7">{l.title}</h2>
          <p className="max-w-[44ch] text-[17px] leading-[1.55] text-foreground/65 md:text-[18px] lg:col-span-5 lg:pb-2">{l.body}</p>
        </div>
        <dl className="mt-14 border-y border-white/[0.08] md:mt-20">
          {VERDICTS.map(([key, dot]) => {
            const [verdict, does, example] = l.rows[key];
            return (
              <div key={key} className="grid gap-x-10 gap-y-2 border-t border-white/[0.08] py-8 first:border-t-0 md:grid-cols-[14rem_minmax(0,1fr)_16rem] md:items-baseline">
                {/* The verdict as the Activity strip above shows an outcome: a dot, then the word. */}
                <dt className="flex items-center gap-3 text-[24px] font-medium tracking-[-0.02em]">
                  <span aria-hidden className={cn("size-2 rounded-full", dot)} />{verdict}
                </dt>
                <dd className="max-w-[46ch] text-[17px] leading-[1.55] text-foreground/75">{does}</dd>
                <dd className="text-[14px] text-foreground/50 md:text-right">{l.example}: <span className="text-foreground/80">{example}</span></dd>
              </div>
            );
          })}
        </dl>
        <div className="mt-10"><TextLink href="/product/rules">{l.link}</TextLink></div>
      </Container>
    </Band>
  );
}
