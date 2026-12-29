# Roadmap

## Next

- **Desktop app:** the first version is in [`kravn-local`](https://github.com/kravn-ai/kravn-local). Left: daily use with real
  accounts, scheduled tasks, a plugins screen, a library with what the conversations made,
  and connecting Outlook and Jira.
- **Browser:** the first version is in [`kravn-extension`](https://github.com/kravn-ai/kravn-extension).
  Left: try it with Claude and GPT, and `@browser`:
  [`browser.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/browser.md).

## To discuss with the owner

Left for when the rest is finished:

- Conversations that run in the cloud.
- Remote control from another device.
- Voice.

## Later

- **Antigravity** as a provider, with its paid plan. It is not known yet whether Opus
  shows up there: the current account only offers Gemini models.
- See, edit and delete the memory from the panel.
- Let models use the personal skills of other tools on their own. There can be
  hundreds, so it needs a way to choose.
- Linux, Windows and Intel Macs. The package and several paths are Mac only.
- Notarize the app with Apple, to install it on other Macs without warnings.
- Publishing, after the legal review in
  [`security-model.md`](https://github.com/kravn-ai/kravn-core/blob/main/docs/security-model.md#before-selling-or-listing-it-in-a-store).

## Known problems

- With two sessions open in one project, Kravn can say that the other one changed a file it
  didn't touch: while a command runs, it takes every file that changes on disk as that
  session's.

## To verify in real use

- A complete sign-in. The Claude and ChatGPT buttons open the official page; the
  Ollama one has not been tried.
- Continuing an imported Codex session with a model.
- Automatic mode, failing tests and git conflicts.
- The translations: a model wrote them and no native speaker has reviewed them.

## Housekeeping

- Decide whether code comments move to English, as in DBine.
