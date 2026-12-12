// The three real requests the film shows, made by a sandbox agent against a local TEND (fictional data, nothing real runs).
//   node --env-file=<env.agent> film/001-word-for-word/capture/agent-requests.mjs
import { connectTend } from "../../../examples/claude-quickstart/tend-client.mjs";

const gate = connectTend({ approvalTimeoutMs: 15 * 60_000, log: console.log });
const fake = (what) => async () => (console.log(`  (sandbox) ${what}: recorded as ran, nothing real happened`), "ok");

const reqs = [
  { tool: "drop_table", action: "delete", resource: "orders_staging", detail: "Drop table orders_staging" },
  { tool: "shell", action: "Bash", resource: "checkout-service", detail: "git push origin feature/discount-codes" },
  { tool: "lookup_order", action: "read", resource: "order-48213", detail: "Look up order #48213" },
];
for (const r of reqs) {
  const out = await gate.run(r, fake(r.detail));
  console.log(r.detail, "→", out.executed ? "executed" : `not done: ${out.outcome}`);
}
