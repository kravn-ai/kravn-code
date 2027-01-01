# Changelog

What each version of Kravn Code brings.

## [Unreleased]

## [0.1.5] - 2027-01-01

### Fixed

- After an update, every conversation uses the new version, also in a window you haven't reloaded yet. Until now it
  kept the previous one, with the errors already fixed.

## [0.1.4] - 2026-12-31

### New

- Google Antigravity works like Claude Code and Codex: choose its models in the same conversation,
  with your permissions, rules, skills, agents and MCP servers. It needs its terminal program, `agy`.
- The new `$` button, next to the agents, shows what you have used of each paid plan and when it renews:
  Claude, ChatGPT, Antigravity and Ollama's cloud.
- Kravn Code runs on Windows and Linux, and on Macs with an Intel processor. The Marketplace gives
  each computer its own package.
- On Windows, your `Bash(…)` and `PowerShell(…)` permission rules apply to GPT and local models,
  with the other names of each command (`rm`, `del`, `Remove-Item`) and with any way of writing a path.

### Fixed

- A conversation no longer stays "working" forever when Claude's agents need a permission: the card
  stays until you answer it, and Stop works.
- A `Read(…)` permission rule applies only to its path. It applied to every file with GPT and local models.

### Known limits

- Antigravity's sessions can't be imported yet, and the project's hooks for the end of an answer, of an
  agent and for a summary don't run with it.
- Using the programs of the computer is only available on Mac, with the desktop app.
- Word documents attached to a model without tools are read on Mac only. On Linux and Windows, PDF
  files need `pdftotext`.
- On Linux, the commands of GPT and local models run isolated with `bubblewrap`. Ubuntu 24.04 blocks it until
  you install its AppArmor profile; Kravn Code says so in the conversation when it happens.

## [0.1.3] - 2026-12-30

### New

- Kravn Code can be installed from the VS Code Marketplace, which also keeps that copy up to date.

### Changed

- The extension is now published as `kravn.kravn-code`. If you have the previous one
  (`addlayer.kravn-code`), uninstall it.

### Fixed

- Signing in or renewing no longer stays waiting when the browser doesn't open: Kravn asks again by
  itself and, if no page appears, it says so and lets you retry.
- Signing in goes on if the window changes process while you finish in the browser.

## [0.1.2] - 2026-12-29

### New

- Kravn Code updates itself: it finds a new version, downloads it in the background, checks its
  signature and installs it. You choose when to reload the window. **Kravn Code: Check for
  updates** in the command palette checks right away. To be asked before each download, set
  `KRAVN_AUTO_UPDATE=0` or turn off the editor's `extensions.autoUpdate`.

## [0.1.0] - 2026-12-29

First version.

### New

- Large requests move forward on several fronts: Claude and GPT open agents for the parts that do
  not depend on each other, and any model can hand a part to another open session of the project.
- Each agent has its own line in the chat, with its steps, until it finishes.
- A button next to the model shows how many agents are working. It opens a list with what each one is
  doing, and the other open sessions of the project, working or idle. A click takes you there.
- A model you download or remove with Ollama outside Kravn appears in or leaves the list by itself, in
  seconds. So does Ollama when you start it or quit it.
- If agents are cut because the program closed, the model is told on your next message and the chat
  shows which ones. Before, it could go on saying that they were still working.
- A conversation you reopen can be seen by the other sessions, and they can write to it, before you
  type anything in it.
- What you attach stays in the message: screenshots, which open larger with a click, and files. They
  are saved with the conversation and show on every screen. They can be sent without any text.
- The chat always follows the answer until you scroll up to read. The task list no longer covers
  the end of the answer, and folds to one line when the work ends.
- One panel for Claude, GPT and local Ollama models, with several tabs at once.
- The same conversation can be open in the editor, the desktop app and the browser at the
  same time. A background agent keeps them together, and a permission waits for you even if
  you close the window.
- You can change to a model of another provider without leaving the conversation: the new
  one gets what was said so far.
- Workflows with any model: a script splits a big job among several agents, which can use
  models from different providers. One permission before it starts, and a card with the
  progress and a Stop button. Skills made for Claude Code's workflows, such as its security
  scan, run with GPT and local models too.
- The first time, Kravn picks a model from a provider you are signed in to, in the order of
  the list.
- While it works, the chat shows for how long, and says so if one step is taking a while.
- Consecutive steps take one line in the chat, such as "6 commands · 3 more steps". Open it
  to see each command, what it is for and its output, as in a terminal.
- Changing the permission mode applies at once, also to the response in progress.
- **Use the computer**, in the `+` menu: Kravn uses the programs of your Mac, such as Word or
  the Terminal. It asks for each program, confirms what is hard to undo, and a notice with
  **Stop** stays on screen. It needs the desktop app open. "No permissions" skips the
  questions, but not what is forbidden.
- Ask Kravn to open a page and the browser comes forward with it, also if it was closed.
- The browser extension asks for each site inside the conversation, not in a window.
- In the browser, what you ask is about the site you are on: "look at this project" on GitHub
  reads the repository. Where there is no project, models no longer see a terminal.
- `.kravn/` with rules, skills, commands, agents, MCP servers and memory for every
  model, and automatic copy of what the project has from other tools.
- Agents that use a model from any provider, with automatic download from Ollama.
- The desktop app has Chat, with projects that carry their own instructions and files, and
  Code. Its list lets you search everything, pin, rename, move, archive and delete.
- Where the terminal is forbidden, every model still gets the text of what you attach,
  PDF and Word included.
- The tab of a conversation shows a small spinning ring while it is working. It stops when
  it finishes or waits for your answer.
- An image you paste or drop in the chat shows as a thumbnail. Click it to see it larger.
- Conversations that are saved, searched, grouped, duplicated and archived.
- `/import` brings Claude Code and Codex sessions; `/compact` works with every model.
- Open sessions of a project see and message each other.
- Compare, undo and redo changes, or work in a separate copy.
- The permissions and hooks in `.claude/settings.json` apply to every model.
- Each request ends with a line that says whether it was completed, stopped or failed, and
  how long it took.
- Side questions, suggested next message, questions with options and task progress.
- Shortcuts, right-click, quick fixes, failing tests, git conflicts and notebook cells.
- Sign-in from the chat for Claude, ChatGPT and Ollama's cloud models.
- Thirteen languages.
