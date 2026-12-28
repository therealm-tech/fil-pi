# Architecture

## Overview

The extension runs inside Pi and stores nothing. It starts the fil server of each session with the
id of that session, and hands every shell command the agent ran to `fil hook`.

```mermaid
flowchart LR
  pi["Pi session"] -->|"events"| extension["fil-pi"]
  extension -->|"declares, with the session id"| server["fil mcp"]
  pi -->|"MCP over stdio"| server
  extension -->|"after each shell command"| hook["fil hook"]
  server -->|"reads and writes topics"| db[("fil's database")]
  hook -->|"records pull requests"| db
```

## Components

- **Extension** ([`src/index.ts`](src/index.ts)): listens to Pi's events, and declares the server.
- **Hook** ([`src/hook.ts`](src/hook.ts)): runs `fil hook` on one command and its output.

## Design decisions

- **The server is declared when the session starts, not when the extension loads.** The id is only
  known then. Pi loads a new instance of the extension for each session it switches to, and stops the
  servers of the previous one, so a server never outlives its session.
- **The id goes in a flag, not in the environment.** `fil mcp` also reads `CLAUDE_CODE_SESSION_ID`,
  which Pi inherits when it is started from Claude Code. The flag wins over it.
- **fil decides what opens a pull request.** The extension hands over every shell command, as Claude
  Code does, rather than keep a second copy of the rule.
- **The agent waits for the hook**, for ten seconds at most. In print mode Pi exits after the last
  answer, which could stop a hook left in the background.
- **A failing hook warns once per session** and never fails the command. It runs after every command,
  so a missing `fil` would otherwise repeat the same warning.
- **The description of the server sends the model to fil's instructions.** Pi shows the model 250
  characters of them at most, and fil relies on them for when to act and when to ask.

## Limitations

- `session_start` opens a Claude Code session, even when a Pi session asks. fil only opens Pi to
  reopen a session.
- A message for a Pi session waits until its input box is empty.
- fil finds a session on screen through herdr. Without herdr's own Pi integration, a Pi session reads
  as closed there: parking its topic leaves it open, and messages do not reach it.
- A server named `fil` in Pi's `mcp.json` takes precedence over the one the extension declares.
- Pi merges the error output of a command with its standard output, so fil reads both.
- Commands the user runs with `!` are not reported, only those of the agent.
- An agent that runs in a Pi process of its own is another session: its pull requests are not those of
  the session that started it.
