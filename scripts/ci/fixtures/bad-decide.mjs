// A decide() that answers badly: GUARD-72 injects this to check that runCli denies an answer without a valid decision.
export function decide(input) { return input.tool_input.command === "string" ? "allow" : { decision: "maybe" }; }
