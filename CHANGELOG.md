# Changelog

## 0.1.1

- Claude Code now shows a progress label at `full` privacy for the built-in tools Bash, Read, Write, Edit, Grep and Glob. Other tools, including MCP tools, show no label.
- Progress labels are shortened to 40 characters on the status line.
- At `full` privacy with the default header, the project name no longer repeats in the details line when the status line already names the workspace.
- An animated idle logo (512 × 512 WebP, 10 fps, about 331 KB) replaces the built-in Orca icon when no agent is active or the agent is unrecognised. The size cap is 716800 bytes, above the 512000-byte target, as a noted compromise.
- Idle card: the details no longer read `AI Agent -` and the state no longer reads `Fleet idle`. When every agent is done, the details show the project name, the state reads `Idle · agent ready` or `Idle · N agents ready`, and the elapsed timer is hidden. The stored timer is not reset.

## 0.1.0 — first release in this repository

- Moved from aditya11201/orca-discord-presence (now archived) to a standalone repository.
  Version numbers restart here; the plugin id `discord-presence` is unchanged.
- Display name is now "Agent Presence for Discord".
- Manifest declares `$schema`, `license` and `homepage`.