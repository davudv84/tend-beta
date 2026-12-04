// Experimental surfaces (Sanctuary, reflections, research, check-ins, Labs, the prototype page) belong to the simulated demo. They are
// reachable only while the demo is on (TEND_DEMO, default on); customer and beta deployments run with TEND_DEMO=0 (scripts/beta-config.mjs,
// docs/deployment-checklist.md), where each of them answers 404 from its own layout.tsx (Next skips the proxy for prefetches, so not the proxy).
import { config } from "../server/config.ts";

export const experimentalEnabled = () => config.demo;
