# From the code

| Shortcut | What it does |
|---|---|
| `Ctrl+Alt+K` | Open Kravn |
| `Ctrl+Alt+N` | New tab |
| `Ctrl+Alt+L` | Add the file or the selection |
| `Ctrl+Alt+P` | Ask about the selection |
| `Ctrl+Alt+R` | Review all the changes in the conversation |

There are also options in the right-click menu, in the light bulb of errors and `TODO`
comments, in failing tests and in git conflicts. In a notebook, each cell has a button to
add it to Kravn.

In the panel, `Alt+↑` and `Alt+↓` move between your messages, and the eye switches
between steps joined in one line, the default, and one line per step.

## Settings

All of them start with `kravn-code.`:

| Setting | What it does |
|---|---|
| `language` | Kravn's language: the editor's, or one of the thirteen |
| `sendWith` | Send with Enter, or with Ctrl/Cmd+Enter |
| `autosave` | Save the project's files when you send a message |
| `notifications` | Tell you when a conversation you aren't viewing needs you |
| `suggestions` | Suggest the next message |
| `timestamps` | Show the time of your messages |
| `archiveAfterDays` | Archive conversations you don't use |
| `usePythonEnvironment` | Use the project's Python environment in commands |

## Updates

The editor updates a copy installed from its marketplace. One installed from a `.vsix` file updates
itself: it checks a few seconds after it starts and every 6 hours, once for all the open windows. A
new version is downloaded in the background and installed only if its signature is Kravn's and names
that same version.

Then each window offers **Reload window**, and the status bar keeps **Reload to update** until
you do. It never reloads by itself. After the update, one window says so and links to what's new.

- **By hand:** the command **Kravn Code: Check for updates** always answers.
- **To be asked first:** set the environment variable `KRAVN_AUTO_UPDATE` to `0`, `false`, `off`
  or `no`, or the editor's `extensions.autoUpdate` to `false`. Nothing is downloaded until you
  accept.
- **If a check in the background fails**, it shows nothing and tries again later.
