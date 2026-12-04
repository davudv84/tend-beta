# Integrations: enforcement mode, verification status, limits

Verification status comes only from `src/lib/verification-report.json` (written by `npm run verify:integrations`, generated
2026-10-30). It is read by the Integrations page, so this table is not the source: re-check there after a new run. "Verified" means all
seven scenarios passed with the real product (allow, deny, approve, reject, revoke, TEND unavailable, audit log); other statuses are
`blocked` (implemented, the real run needs something not available) and `planned`.

## Enforcement mode

- **Cooperative**: TEND decides; the integration has to honour the decision. An agent or host that skips the call, removes the hook, or holds
  the tool's real credentials acts without TEND, and TEND does not see it.
- **Enforced**: TEND itself runs the tool. Only the gateway's 8 built-in tools are enforced this way (`TOOLS` in `src/server/gateway.ts:430`).
  None of the integrations below is the gateway; an agent can call the gateway tools over HTTP (`docs/gateway.md`).

## Table

| Integration | Mode | Status in the report | Known limits |
|---|---|---|---|
| Anthropic SDK (`claude`) | Cooperative (`guardTool` / `gate.run`) | verified | The wrapper must surround every tool |
| OpenAI-compatible adapter (`openaiCompatible`) | Cooperative | verified, against Anthropic's compatible endpoint only | Other servers untested |
| OpenAI Agents SDK (`openai`) | Cooperative | verified, driving claude-haiku-4-5 through Anthropic's compatible endpoint (no OpenAI key was available) | Not run against OpenAI's own models |
| Claude Code (`claudeCode`) | Cooperative (hooks, or the MCP proxy) | verified for the MCP-proxy path (`claude -p --bare`); hooks tested separately by `npm run e2e:claude-hooks`, `e2e:claude-coverage`, `e2e:claude-managed` (`docs/assistant-integrations.md`) | Hooks work only while installed; a repository can switch them off unless the managed install is used; `--bare` untested with hooks; macOS, Linux, WSL only |
| MCP proxy (`mcp`) | Cooperative | verified with Claude Code and the example notes server | Covers only the MCP tools of hosts set up to use it; built-in tools of the host are not covered |
| HTTP API and Python gate (`http`) | Cooperative | verified (Python standard-library client) | The client must act only on a yes |
| Ollama (`ollama`) | Cooperative | verified (qwen2.5 7B, last full run 2026-10-29) | Model must support tool calls |
| LangChain, LangGraph, Mastra, PydanticAI, AutoGen, CrewAI | Cooperative | each verified with claude-haiku-4-5 | A tool not wrapped is not checked |
| OpenAI API, Gemini, Mistral, Groq (`openaiApi`, `gemini`, `mistral`, `groq`) | Cooperative | blocked: never run with the real service | Implemented through the OpenAI-compatible adapter; treat as **unverified** |
| Cursor (`cursor`) | Cooperative (MCP proxy; hooks exist) | blocked: never run with real Cursor | Its docs do not say a write can be blocked before it happens; the proxy covers MCP tools only; `ask` is not enforced there (`docs/assistant-integrations.md`) |
| Cline (`cline`) | Cooperative (MCP proxy) | blocked | MCP tools only; unverified |
| Hermes Agent, OpenClaw (`hermes`, `openclaw`) | Cooperative (MCP proxy) | blocked | Unverified |
| Aider (`aider`) | none | planned | No MCP or tool-call hook to intercept |
| Gateway (8 built-in tools) | **Enforced** | tested by `src/server/gateway.test.ts` and `npm run e2e:gateway` (not part of the report) | Demonstration tools only; protects only credentials the agent does not hold |

Counts: 13 verified and 8 blocked, from the report's `status` fields; Aider is `planned` in `src/lib/integrations-catalog.ts`.

## Limits that apply to every cooperative integration

- The agent describes the call; a modified or malicious agent could describe one call and make another (`docs/security-limitations.md`).
- Rules over shell commands match text, not meaning (`src/lib/agent-presets.test.ts` lists the cases).
- If the integration ignores an error from TEND and runs the tool anyway, nothing stops it.
