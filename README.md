# Kravn Code

One panel for Claude, GPT and local Ollama models, inside VS Code and RSCode. You
change the model; the project's rules, skills, agents, MCP servers and memory stay
the same.

It runs on macOS, Linux and Windows, on Intel/AMD (x64) and ARM (arm64) computers.

## What it does

- **Any model you have.** Finds Claude Code, Codex, Google Antigravity and Ollama,
  signs you in from the chat and shows what you have used of each paid plan. Details: [`models.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/models.md).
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
Python 3. On Linux, also `musl-tools`; on Windows, the C++ tools of Visual Studio and Git Bash, which
runs the scripts.

```sh
(cd ../kravn-core && cargo test --workspace)
scripts/build.sh   # builds ../kravn-core first; leaves dist/kravn-code-<platform>.vsix for this computer
```

`PLATFORM` builds for another system: `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, `win32-x64` or
`win32-arm64`. A Mac can build both Mac packages and, with `cargo-xwin` and LLVM, the Windows ones:

```sh
PLATFORM=darwin-x64 scripts/build.sh
```

To test, with a simulated model and without touching your data:

```sh
node --test test/update.mjs test/core.mjs                       # updates, and how the core starts
node test/package.mjs dist/kravn-code-darwin-arm64.vsix         # a finished package
node test/editor.mjs dist/kravn-code-darwin-arm64.vsix "/Applications/Visual Studio Code.app"
```

CI builds each package on its own system and runs these tests. To try a branch of `kravn-core`:
`gh workflow run ci.yml --ref <branch> -f core_ref=<branch>`. Without `core_ref` it takes the branch with
the same name, if there is one, or `main`.

## Publish a version

GitHub builds the Linux and Windows packages. The Mac ones, the signature and the release are made on a
Mac that has the certificate and the key of the updates.

1. Set the version in `extension/package.json` and its section in `CHANGELOG.md`, and push the tag. The
   Release workflow leaves the four packages in one artifact.
2. On the Mac, with the repositories in that same version:

   ```sh
   rm -f dist/*.vsix
   gh run download <run> -n release -D dist     # its number: gh run list -w release.yml
   for p in darwin-arm64 darwin-x64; do PLATFORM=$p scripts/build.sh; done
   scripts/release.sh                           # signs; leaves latest.json and SHA256SUMS in dist/
   gh release create v0.1.4 --verify-tag --title v0.1.4 --generate-notes \
     dist/*.vsix dist/latest.json dist/SHA256SUMS
   ```

3. Publishing the release uploads its packages to the VS Code Marketplace and to Open VSX.

`scripts/release.sh` stops if one of the six packages is missing. To publish fewer, name them:
`scripts/release.sh darwin-arm64 linux-x64`. On the other systems, Kravn stays in the version it has.

Installed copies update to a version only if its release has `latest.json`, signed with the private key. A
copy installed from the Marketplace is updated by the Marketplace.

The Marketplace workflow uses the organization secrets `PAT_AZURE_DEVOPS` and, for Open VSX, `OPEN_VSX_TOKEN`;
without this one it skips that store. A pre-release isn't uploaded by
itself; to upload it, or to try again: `gh workflow run marketplace.yml -f tag=v0.1.4`.

How it is built inside: [`architecture.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/architecture.md). Rules for
working on it: [`AGENTS.md`](AGENTS.md).

## License

Apache 2.0: [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE).
