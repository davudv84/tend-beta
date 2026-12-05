# Integrations: enforcement mode, verification status, limits

Verification status comes only from `src/lib/verification-report.json` (written by `npm run verify:integrations`, generated
2026-10-30). It is read by the Integrations page, so this table is not the source: re-check there after a new run. "Verified" means all
seven scenarios passed with the real product (allow, deny, approve, reject, revoke, TEND unavailable, audit log); other statuses are
`blocked` (implemented, the real run needs something not available) and `planned`.

## Enforcement mode

- **Cooperative**: TEND decides; the integration has to honour the decision. An agent or host that skips the call, removes the hook, or holds
  the tool's real credentials acts without TEND, and TEND does not see it.
- **Enforced**: TEND itself runs the tool. Only the gateway's 8 built-in tools are enforced this way (`TOOLS` in `src/server/gateway.ts`).
  None of the integrations below is the gateway; an agent can call the gateway tools over HTTP (`docs/gateway.md`).

## Table

| Integration | Mode | Status in the report | Known limits |
|---|---|---|---|
| Anthropic SDK (`claude`) | Cooperative (`guardTool` / `gate.run`) | verified | The wrapper must surround every tool |
| OpenAI-compatible adapter (`openaiCompatible`) | Cooperative | verified, against Anthropic's compatible endpoint only | Other servers untested |
| OpenAI Agents SDK (`openai`) | Cooperative | verified, driving claude-haiku-4-5 through Anthropic's compatible endpoint (no OpenAI key was available) | Not run against OpenAI's own models |
| Claude Code (`claudeCode`) | Cooperative (hooks, or the MCP proxy) | verified for the MCP-proxy path (`claude -p --bare`); hooks tested separately by `npm run e2e:claude-hooks`, `e2e:claude-coverage`, `e2e:claude-managed` (manual, not in CI, last run 2026-10-31; `docs/assistant-integrations.md`) | Hooks work only while installed; a repository can switch them off unless the managed install is used; `--bare` untested with hooks; macOS, Linux, WSL only; SF-08: the hooks redact secrets by pattern only (`tend-hooks.mjs:64-75`) |
| MCP proxy (`mcp`) | Cooperative | verified with Claude Code and the example notes server | Single MCP tool calls need TEND's yes; covers only hosts set up to use it; built-in tools of the host are not covered. Known gap (SF-02, fix not merged): `examples/mcp-proxy/tend-mcp-proxy.mjs:73-74` forwards non-JSON lines, JSON-RPC batches and id-less `tools/call` messages unchecked. See "MCP proxy limits" below for the reworked proxy. |
| HTTP API and Python gate (`http`) | Cooperative | verified (Python standard-library client) | The client must act only on a yes. SF-07: `examples/python/tend_gate.py:71-75` `urlopen` follows redirects and keeps the Bearer header |
| Ollama (`ollama`) | Cooperative | verified (qwen2.5 7B, last full run 2026-10-29) | Model must support tool calls |
| LangChain, LangGraph, Mastra, PydanticAI, AutoGen, CrewAI | Cooperative | each verified with claude-haiku-4-5 | A tool not wrapped is not checked |
| OpenAI API, Gemini, Mistral, Groq (`openaiApi`, `gemini`, `mistral`, `groq`) | Cooperative | blocked: never run with the real service | Implemented through the OpenAI-compatible adapter; treat as **unverified** |
| Cursor (`cursor`) | Cooperative (MCP proxy; hooks exist) | blocked: never run with real Cursor | Its docs do not say a write can be blocked before it happens; the proxy covers MCP tools only, single calls (SF-02, see the MCP proxy row); `ask` is not enforced there (`docs/assistant-integrations.md`) |
| Cline (`cline`) | Cooperative (MCP proxy) | blocked | MCP tools only; unverified. Known gap (SF-02, fix not merged): `examples/mcp-proxy/tend-mcp-proxy.mjs:73-74` forwards non-JSON lines, JSON-RPC batches and id-less `tools/call` messages unchecked. |
| Hermes Agent, OpenClaw (`hermes`, `openclaw`) | Cooperative (MCP proxy) | blocked | Unverified. Known gap (SF-02, fix not merged): `examples/mcp-proxy/tend-mcp-proxy.mjs:73-74` forwards non-JSON lines, JSON-RPC batches and id-less `tools/call` messages unchecked. |
| Aider (`aider`) | none | planned | No MCP or tool-call hook to intercept |
| Gateway (8 built-in tools) | **Enforced** | tested by `src/server/gateway.test.ts` and `npm run e2e:gateway` (not part of the report) | Demonstration tools only; protects only credentials the agent does not hold |

Counts: 13 verified and 8 blocked, from the report's `status` fields (report dated 2026-10-30); the `mcp` result reuses the `claudeCode` run (`scripts/verify/drivers.mjs:155`), so there are 12 independent runs; Aider is `planned` in `src/lib/integrations-catalog.ts`.

## Limits that apply to every cooperative integration

- The agent describes the call; a modified or malicious agent could describe one call and make another (`docs/security-limitations.md`).
- Rules over shell commands match text, not meaning (`src/lib/agent-presets.test.ts` lists the cases).
- If the integration ignores an error from TEND and runs the tool anyway, nothing stops it.

## MCP proxy limits (after the SF-02 fix is integrated)

**Not true of this build.** These describe the reworked proxy, which is not in this release candidate. Until the integration-hardening fix (SF-02) is integrated, the proxy at `examples/mcp-proxy/tend-mcp-proxy.mjs` forwards non-JSON lines, JSON-RPC batches and id-less `tools/call` messages unchecked (the SF-02 gap in the table), and it does not refuse `task` calls or drop `_meta` keys.

- Only `tools/call` is gated. `resources/read` and other methods that are not tool calls pass through unchecked. This is a known design limit.
- A `tools/call` with the `task` parameter (MCP task-augmented calls, newer spec) is refused. A host that always sends it cannot use tools through the proxy. This fails closed.
- `_meta` keys other than `progressToken` are dropped, so a server that relies on vendor `_meta` keys will not receive them.
- Batches, look-alike method names and non-integer or unsafe ids are refused.
