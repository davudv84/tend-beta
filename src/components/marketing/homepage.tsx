"use client";

import { InboxHero } from "./home/inbox";
import { Ledger } from "./home/ledger";
import { Closing, Control, Works } from "./home/sections";
import { SiteFrame } from "./site-frame";
import type { HomeImages } from "./types";

/**
 * The public homepage, built as TEND's approvals queue at work: the visitor answers sample requests in the app's own request card and
 * watches the log write itself; then the three verdicts as a ledger; what you control; what it works with; and the last word.
 * Every word comes from the dictionary, so the language switch changes it in place. The site's look is scoped under `.mk`
 * (globals.css); an app screen inside it gets the app's dark tokens under `.mk .ui-next[data-theme="dark"]`.
 */
/** `demo`: the read-only demo account is set up, so the hero and the closing lead with "Try the live demo". */
export function Homepage({ accounts, demo, images, fontClass }: { accounts: boolean; demo: boolean; images: HomeImages; fontClass: string }) {
  return (
    <SiteFrame accounts={accounts} images={images} fontClass={fontClass}>
      <InboxHero accounts={accounts} demo={demo} />
      <Ledger />
      <Control />
      <Works />
      <Closing accounts={accounts} demo={demo} />
    </SiteFrame>
  );
}
