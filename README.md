# Kravn Code

One panel for Claude, GPT and local Ollama models, inside VS Code and RSCode. You
change the model; the project's rules, skills, agents, MCP servers and memory stay
the same.

For now it runs only on Macs with Apple Silicon.

## What it does

- **Any model you have.** Finds Claude Code, Codex and Ollama, and signs you in from
  the chat. Details: [`models.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/models.md).
- **One project folder.** `.kravn/` holds the rules, skills, commands, agents and MCP
  servers for every model, and takes in what other tools left in the project.
  Details: [`project-context.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/project-context.md).
- **Shared memory.** What one model learns, the next one knows. Details:
  [`memory.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/memory.md).
- **Conversations that last.** They are saved, can be imported from Claude Code and
  Codex, and talk to each other. Details:
  [`conversations.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/conversations.md).
- **Changes you can undo.** Compare, undo and redo, or work in a separate copy.
  Details: [`changes.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/changes.md).
- **Your permissions, for every model.** Details:
  [`permissions.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/permissions.md).
- **From the code.** Shortcuts, right-click, failing tests, git conflicts and
  notebooks. Details: [`docs/editor.md`](docs/editor.md).
- **Thirteen languages.** Details: [`languages.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/languages.md).

It works on its own. With the desktop app, [`kravn-local`](https://github.com/kravn-ai/kravn-local), the same
conversations are in both, and work goes on with the editor closed.

What comes next: [`ROADMAP.md`](ROADMAP.md).

## Build

You need Rust with the `wasm32-unknown-unknown` target, `wasm-bindgen`, Node and
Python 3.

```sh
(cd ../kravn-core && cargo test --workspace)
scripts/build.sh   # builds ../kravn-core first; leaves dist/kravn-code-darwin-arm64.vsix
```

To test the updates: `node --test test/update.mjs`.

Installed copies update to a version only if its release has `latest.json`, signed with the private
key. The Release workflow signs when the repository has the secrets `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. To sign from a Mac that has the key:

```sh
gh release download v0.1.2 -p '*.vsix' -D dist --clobber
scripts/release.sh   # leaves latest.json in dist/
gh release upload v0.1.2 dist/latest.json
```

Publishing a release also uploads its `.vsix` to the VS Code Marketplace, as `kravn.kravn-code`: that is
the Marketplace workflow, with the organization secret `PAT_AZURE_DEVOPS`. A pre-release isn't uploaded by
itself; to upload it, or to try again: `gh workflow run marketplace.yml -f tag=v0.1.3`. A copy installed from
the Marketplace is updated by the Marketplace.

How it is built inside: [`architecture.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/architecture.md). Rules for
working on it: [`AGENTS.md`](AGENTS.md).

## License

Apache 2.0: [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
