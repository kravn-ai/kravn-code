# Kravn Code: guide for agents

Kravn Code is an extension for VS Code and RSCode: one chat panel to work on a
project with Claude, GPT or local Ollama models. The core and the panel are shared
with the desktop app and the browser, and live in `../kravn-core`. Here there is only
what the editor requires, in JavaScript.

## Structure

- `../kravn-core`: the agent, the models, the panel, the languages and most of the
  documentation. How it fits together: `../kravn-core/docs/architecture.md`.
- `extension/`: what the editor loads: windows, commands, notices and the
  first-steps guide.
- `scripts/`: the build.
- `docs/`: what only concerns the editor.
- `.plan/`: working plans and the original design, in Spanish and not in git. If
  one of them disagrees with `docs/`, `docs/` wins.

## Main rule: the project stays, the model changes

Rules, skills, agents, MCP servers and memory belong to the project and work
with every model. A new feature has to work with **all** of them: Claude, GPT
and local models with tools. There are only two exceptions:

- **The model or its program can't do it.** For example, a chat-only model has
  no tools.
- **There is no permitted way to offer it.** See "Limits".

The panel says so when a feature is not available for the chosen model.

## Limits

These are not trade-offs. Breaking one is a bug:

- Never read, copy or store Claude, Codex or Antigravity credentials. Sign-in
  is always done by each company's official program.
- Never copy code from the Anthropic or OpenAI extensions, or decompile Claude
  Code. Use the public documentation and what can be observed from outside.
- Never pretend to be another client to unlock models.
- Never write to a project's `CLAUDE.md`, `.claude` or `.codex`.
- MCP configurations can hold keys: never print them, and pass them through a
  private temporary file, not on the command line.
- Skipping permissions happens only when the user picks "No permissions".

More in `../kravn-core/docs/security-model.md`.

## Conventions

- Documentation, agent instructions and the changelog in English. UI texts are
  written in Spanish (Argentina), the source of the thirteen languages.
- Code comments are in Spanish so far.
- Folder and file names in English.
- Model names carry no version: `claude/opus`, `openai/terra`.
- UI texts use plain words. Accent color `#C9892C` and the raven logo.
- Brand: "AddLayer".

## Every text in every language

Every new text ships in all thirteen languages in the same batch of work.
`python3 ../kravn-core/scripts/i18n/check.py` must pass; the build runs it first. How to add
texts and languages: `../kravn-core/docs/languages.md`.

## Shared files

Before changing these, tell the other open sessions and wait for their answer:

In `../kravn-core`:

- `Cargo.toml`, `Cargo.lock`, `crates/kravn-protocol/src/lib.rs`
- `crates/kravn-core/src/hub.rs`, `crates/kravn-core/src/agent.rs`,
  `crates/kravn-panel/src/lib.rs`, `locales/*`, `scripts/*`

Here:

- `extension/package.json`, `extension/main.js`
- `scripts/*`, `CHANGELOG.md`

Never use `git checkout -- <path>`, `git reset --hard`, `git clean` or `git
stash` while another session works on the same folder.

## Testing with care

- Test sign-in with empty accounts (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`), never
  with the user's.
- Open test editor windows with their own `--user-data-dir` and
  `--extensions-dir`, and close them normally. Never use `pkill`: it also closes
  the user's windows.
- Delete only the conversations your own tests created.

## Commands

- Tests: `cargo test --workspace` in `../kravn-core`, and `../kravn-local/test/editor.py`
- Languages: `python3 ../kravn-core/scripts/i18n/check.py`
- Build: `scripts/build.sh`, which builds the core first and leaves `dist/kravn-code-darwin-arm64.vsix`
- Install: `/Applications/RSCode.app/Contents/Resources/app/bin/code
  --install-extension dist/kravn-code-darwin-arm64.vsix --force`, then quit the
  editor with Cmd+Q and open it again.
