# Architecture

## Overview

The extension runs inside Pi, and only stores the model last selected in each scope. It starts the
fil server of each session with the id of that session, and tells `fil hook` about the session, then
about every shell command the agent ran. Both get the settings of its configuration file. A new
session gets the model of its scope.

```mermaid
flowchart LR
  pi["Pi session"] -->|"events"| extension["fil-pi"]
  extension -->|"declares, with the session id"| server["fil mcp"]
  config["fil.json"] -->|"settings"| extension
  extension <-->|"last model of each scope"| state["fil-state.json"]
  pi -->|"MCP over stdio"| server
  extension -->|"at start, and after each shell command"| hook["fil hook"]
  server -->|"reads and writes topics"| db[("fil's database")]
  hook -->|"records pull requests"| db
  hook -->|"labels the terminal"| core["herdr-core"]
```

## Components

- **Extension** ([`src/index.ts`](src/index.ts)): listens to Pi's events, and declares the server.
- **Configuration** ([`src/config.ts`](src/config.ts)): turns `fil.json` into the variables of fil.
- **Scopes** ([`src/scopes.ts`](src/scopes.ts)): finds the scope of a directory, by the rule of fil.
- **State** ([`src/state.ts`](src/state.ts)): keeps the model last selected in each scope.
- **Hook** ([`src/hook.ts`](src/hook.ts)): runs `fil hook` on the start of a session, or on
  one command and its output.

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
- **The hook learns of each session that starts.** herdr-core does not know which session a terminal
  runs, so fil records it there. Pi emits the same event when the user clears, resumes, forks or
  reloads a conversation, which keeps the record right.
- **Only a Pi with its interface reports its start.** In print, JSON or RPC mode, Pi is often a command
  of another session, and would take its place in the terminal. It gives the terminal no status
  either, without which fil does not list a session.
- **A session starts once the hook is done**, or after ten seconds. During a turn, fil ignores the
  report, so a prompt given on the command line must not run first. The server comes after it, or it
  could take the terminal's previous session for its own.
- **The start is reported whatever the backend.** fil ignores it when it has no use for it, in a few
  milliseconds, so the extension does not have to know which backends need it.
- **The last models have a file of their own.** The configuration file is the user's, who may keep it
  under version control: the extension never writes to it.
- **Only a new session gets the model of its scope.** Pi also announces `pi --continue` as a startup,
  so the messages of the session tell them apart. No event tells that a model comes from the command
  line, so the extension looks for the flag there.
- **The extension finds the scope itself**, because fil has no command that tells it. It repeats the
  rule of fil: the closest directory wins, once symbolic links are resolved.
- **fil decides what opens a pull request.** The extension hands over every shell command, as Claude
  Code does, rather than keep a second copy of the rule.
- **The agent waits for the hook after a command**, for ten seconds at most. In print mode Pi exits
  after the last answer, which could stop a hook left in the background.
- **A failing hook warns once per session after a command**, and never fails the command. It runs
  after every one, so a missing `fil` would otherwise repeat the same warning. At the start of a session, a
  failure has a warning of its own, and the server is declared all the same.
- **The description of the server sends the model to fil's instructions.** Pi shows the model 250
  characters of them at most, and fil relies on them for when to act and when to ask.

## Limitations

These are the limitations of the extension. What fil itself does not do with Pi sessions is in
[its own](https://github.com/therealm-tech/fil/blob/main/ARCHITECTURE.md#limitations).

- A server named `fil` in Pi's `mcp.json` takes precedence over the one the extension declares.
- The configuration file is the user's: a project cannot have its own.
- The model of a scope depends on the directory alone: a session outside the directories of the scope
  does not get it, even when its topic belongs there.
- Pi merges the error output of a command with its standard output, so fil reads both.
- Commands the user runs with `!` are not reported, only those of the agent.
- An agent that runs in a Pi process of its own is another session: its pull requests are not those of
  the session that started it.
