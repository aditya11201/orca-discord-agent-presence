# Architecture

[Back to README](../README.md)

The trusted worker subscribes to agent/workspace events, maintains a local state model, resolves agent identity and focused workspace, constructs a privacy-filtered activity and publishes it through Discord IPC.

```mermaid
flowchart TD
    A[Orca events and workspace context] --> B[Worker and state model]
    C[Local identity and progress metadata] --> B
    D[Orca CLI: terminals, chats, bots] --> B
    B --> E[Privacy and activity builder]
    E --> F[Local Discord IPC]
    B --> G[Plugin storage]
```

CLI chat and bot integration is described in [privacy](privacy.md).

## Agent identity and progress

Orca's agent status events do not include the agent identity. The plugin reads
the host's internal `<userData>/agent-hooks/last-status.db` and joins its rows
to panes already known to the plugin. Older Orca installations can use
`last-status.json` instead. The plugin refreshes identities on status events
and on the 15-second focus poll.

These files are host implementation details, not a public API. The read is
defensive: absent, unreadable, oversized or reshaped all degrade to "no identity
known", which keeps the idle logo and costs nothing else. If your `<userData>` is
somewhere unusual, set `agentStateDir`. Agent ids and provider progress labels
are extracted; `payload.prompt`, `lastAssistantMessage`, tool arguments, and
tool output are never copied into the presence.

Progress readers run per agent, inside the same fail-soft read. OMP and Claude Code
read a bounded tail of the linked JSONL transcript. OpenCode reads its SQLite
session store. A reader that fails returns no label and never throws. Claude Code
records are read only for their type, timestamp, sidechain flag and tool
`id`/`name`/`tool_use_id` fields. Labels come from a fixed allowlist of built-in tools.
Every label passes through the same sanitizer before it reaches the presence model.
The presence model shows a label only at `full` privacy for a working pane.
The reader still limits a label to 64 characters through `sanitizeProgress`. `buildActivity` then cuts the label on the card to 40 characters, ending in `...` when it is longer.

The worker can also resolve chat identities using `agent list --json`, `bot list --json`, and `bot chats --bot NAME --json`. It associates chats with bot names by session ID and only automatically publishes bot names at full privacy. Terminal handles are matched through `terminal list --json` to stable worktree IDs. Unavailable or ambiguous matches fall back without borrowing another workspace's agent identity. See [src/lib/orca-sessions.mts](../src/lib/orca-sessions.mts).

## Worker lifecycle and IPC

The worker persists fleet state and the elapsed timestamp. State older than six hours is pruned. The timer can survive Orca restarts and is not an exact app-session clock. The card shows the timer only while at least one agent is working, blocked or waiting. The stored value is never reset when agents go idle. Historically Orca reaped workers after five idle minutes; the host lifecycle must be revalidated on newer versions.

The current worker refreshes focus approximately every 15 seconds. The normal scheduling path uses a 1.5-second debounce and a four-second minimum interval between publishes; Reconnect explicitly attempts a publish. Identical payloads are skipped. Reconnect delays are 15, 30 and 60 seconds while the worker remains alive.

The local IPC client uses Node net sockets and a Discord handshake. See [socket discovery](../src/lib/socket-path.mts) and [IPC implementation](../src/lib/discord-ipc.mts).

## Repository layout

| Path | Responsibility |
| --- | --- |
| `orca-plugin.json` | Manifest and declared capabilities |
| `orca-compatibility.json` | Historical upstream baseline |
| `src/main.mts` | Lifecycle, event handling, commands, settings |
| `src/lib/presence-model.mts` | Pure state model and activity payload |
| `src/lib/agent-identity.mts` | Local agent identity and progress readers |
| `src/lib/orca-sessions.mts` | CLI-based terminal/chat/bot metadata |
| `src/lib/orca-api.mts` | Hand-maintained host API types |
| `src/lib/discord-ipc.mts` | Discord IPC client |
| `src/lib/socket-path.mts` | Platform socket discovery |
| `dist/` | Committed compiled entry and libraries |
| `test/` | Automated tests |
| `scripts/` | Upstream contract check and live smoke script |

Additional development references: [code notes](code-notes.md), [comment audit](comment-audit.md), and [visual flow](visual/orca-to-discord-flow.html). Historical notes may describe earlier implementations; source and tests take precedence.
