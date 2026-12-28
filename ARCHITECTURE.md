# Architecture

## Overview

The extension runs inside Pi and stores nothing. It starts the fil server of each session with the
id of that session, and hands every shell command the agent ran to `fil hook`. Both get the settings of
its configuration file.

```mermaid
flowchart LR
  pi["Pi session"] -->|"events"| extension["fil-pi"]
  extension -->|"declares, with the session id"| server["fil mcp"]
  config["fil.json"] -->|"settings"| extension
  pi -->|"MCP over stdio"| server
  extension -->|"after each shell command"| hook["fil hook"]
  server -->|"reads and writes topics"| db[("fil's database")]
  hook -->|"records pull requests"| db
```

## Components

- **Extension** ([`src/index.ts`](src/index.ts)): listens to Pi's events, and declares the server.
- **Configuration** ([`src/config.ts`](src/config.ts)): turns `fil.json` into the variables of fil.
- **Hook** ([`src/hook.ts`](src/hook.ts)): runs `fil hook` on one command and its output.

## Design decisions

- **The server is declared when the session starts, not when the extension loads.** The id is only
  known then. Pi loads a new instance of the extension for each session it switches to, and stops the
  servers of the previous one, so a server never outlives its session.
- **The id goes in a flag, not in the environment.** `fil mcp` also reads `CLAUDE_CODE_SESSION_ID`,
  which Pi inherits when it is started from Claude Code. The flag wins over it.
- **The settings reach fil as environment variables**, not as flags: `fil hook` rejects the flag of
  the scopes, but ignores their variable. A variable Pi inherits wins over the file, so a single run
  can override it.
- **An invalid configuration file keeps fil off** for the session. Started without its settings, fil
  could write to another database, or put the session in the wrong scope.
- **fil checks the values.** The extension only checks names and types, rather than keep a second
  copy of the backends and log formats fil accepts.
- **fil decides what opens a pull request.** The extension hands over every shell command, as Claude
  Code does, rather than keep a second copy of the rule.
- **The agent waits for the hook**, for ten seconds at most. In print mode Pi exits after the last
  answer, which could stop a hook left in the background.
- **A failing hook warns once per session** and never fails the command. It runs after every command,
  so a missing `fil` would otherwise repeat the same warning.
- **The description of the server sends the model to fil's instructions.** Pi shows the model 250
  characters of them at most, and fil relies on them for when to act and when to ask.

## Limitations

These are the limitations of the extension. What fil itself does not do with Pi sessions is in
[its own](https://github.com/therealm-tech/fil/blob/main/ARCHITECTURE.md#limitations).

- A server named `fil` in Pi's `mcp.json` takes precedence over the one the extension declares.
- The configuration file is the user's: a project cannot have its own.
- Pi merges the error output of a command with its standard output, so fil reads both.
- Commands the user runs with `!` are not reported, only those of the agent.
- An agent that runs in a Pi process of its own is another session: its pull requests are not those of
  the session that started it.
