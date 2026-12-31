# Kravn Code

One panel for Claude, GPT, Gemini and local Ollama models. You change the model; the
project's rules, skills, agents, MCP servers and memory stay the same.

## What each model needs

- **Local:** Ollama with a downloaded model. Nothing leaves your computer.
- **Claude:** Claude Code installed.
- **GPT:** Codex installed.
- **Gemini:** Google Antigravity's terminal program, `agy`, installed.

If you need to sign in, the button appears in the chat. Kravn never sees your
password.

The `$` button shows what you have used of each paid plan and when it renews.

## To start

1. Open Kravn with `Ctrl+Alt+K` and choose a model next to `+`.
2. Type `/init` to write `AGENTS.md`, the rules every model will follow.
3. Type `/` to see the commands and `@` to name a file.

Each request ends with the list of files it changed: you can compare them, undo them
and redo them. `/import` brings your Claude Code and Codex sessions.

The project's files live in `.kravn/`. Your conversations stay on your computer, in the
`chats` folder of:

- **macOS:** `~/Library/Application Support/Kravn Code`
- **Linux:** `~/.local/share/kravn-code`
- **Windows:** `%LOCALAPPDATA%\Kravn Code`

The panel, the commands and the settings follow the editor's language. To choose
another one for the panel, change `kravn-code.language`.
