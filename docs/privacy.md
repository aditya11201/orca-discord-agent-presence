# Privacy and permissions

[Back to README](../README.md)

The default is `minimal`. The plugin is a trusted worker that publishes a Discord activity through local IPC. The host's declared capabilities describe supported host API calls, not a guarantee of filesystem or network isolation.

## Published information

| Field | Minimal | Full | Off |
| --- | --- | --- | --- |
| Agent identity and counts | Yes | Yes | No |
| Rotating activity labels | Yes | Yes | No |
| Elapsed timestamp | Yes | Yes | No |
| Configured artwork / hover text | Conditional | Conditional | No |
| Automatically resolved workspace names | No | Conditional | No |
| Automatically resolved branch | No | Header token or fallback | No |
| OMP intent | No | Conditional | No |
| OpenCode / OpenCode 2 tool title | No | Conditional (development) | No |
| Claude Code tool label | No | Conditional | No |
| Bot name | No | Conditional (development) | No |
| Custom header / tooltip | Conditional | Conditional | No |

The full-privacy workspace name may fall back to the branch if a worktree path is unavailable. A selected bot can replace the normal details field with its name and identify the bot in the artwork tooltip. Progress labels can replace the busy-workspace suffix. User-entered strings are not automatically masked, even in minimal mode.

Progress labels are stripped of control characters. The status line shows at most 40 characters. This is not secret detection or semantic redaction. Do not put sensitive identifiers in custom strings; use minimal privacy when task or environment names should not be shared. The raw prompt, reasoning, assistant message, tool input and tool output are not deliberately copied into the payload. Provider-supplied labels can nevertheless include sensitive text.

## Local access

- Orca events and workspace context provide fleet status and focus.
- The worker reads Orca's local status database (or legacy JSON) to resolve identities.
- OMP progress uses a bounded tail read of the linked JSONL transcript, extracting the intent of a fresh tool marker.
- The plugin reads running tool titles from OpenCode's local SQLite session store, using the session linked by Orca.
- Claude Code progress uses a bounded tail read of the linked JSONL transcript. It reads only record types, timestamps, the sidechain flag, and the `id` and `name` of `tool_use` blocks and the `tool_use_id` of `tool_result` blocks. It maps the built-in tools Bash, Read, Write, Edit, Grep and Glob to fixed labels. Every other tool name, including MCP tools, is dropped. Tool names and ids are never published. Known limit: a tool that waits for the user's approval can still show "Running command" while the agent status is `working`, because the status does not tell it apart from a running tool.
- The plugin calls the Orca CLI to resolve terminal and structured chat identifiers, bot names and chat associations.
- The plugin stores fleet state, settings and elapsed time locally. Metadata reads can occur even when publishing is disabled or privacy is off.

Only selected activity fields are sent to Discord via IPC. External HTTPS image URLs may be fetched, proxied or cached by Discord; they are not local file uploads. A public Discord application ID is not an OAuth client secret, and no client secret is required.

## Requested capabilities

| Capability | Why |
| --- | --- |
| `workspace:read` | Focused workspace name and branch, for `full` privacy |
| `agent:read` | Agent status change events |
| `storage:own` | Fleet state survives worker restarts |
| `settings:own` | The plugin's own `enabled` / `privacy` / `clientId` / `header` / artwork keys |
| `notifications:show` | Command feedback |

`secrets:own` and `terminal:send` are deliberately **not** requested.

The absence of a declared capability is not a general sandbox guarantee. Review and approve only trusted code.

## Implementation evidence

- [Payload construction and privacy gates](../src/lib/presence-model.mts)
- [Local identity and progress readers](../src/lib/agent-identity.mts)
- [Structured chat and bot resolution](../src/lib/orca-sessions.mts)
- [Worker settings and CLI access](../src/main.mts)
- [Privacy and bot tests](../test/presence.test.mjs)
- [Identity and progress tests](../test/agent-identity.test.mjs)
