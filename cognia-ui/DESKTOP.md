# Cognia Desktop

The renderer is shared between the web app and Electron. Desktop mode is selected
by Vite's `desktop` mode, so normal web development and deployment are unchanged.

## Desktop sign-in

After a successful sign-in, Electron exchanges the paired access and refresh
tokens for a revocable device session. The main process encrypts the device
credential with Electron safeStorage and stores the ciphertext in the user
profile, separately for each API base URL. Deploy the matching backend over
HTTPS and keep Redis persistence enabled. Device grants have no time limit.
Signing out removes this device's credential. Account-wide session revocation
also invalidates device grants.

Linux requires Secret Service or KWallet. When system encryption is unavailable,
the app warns the user and keeps the session in memory only. To test persistence
with a temporary profile and simulated API, run `node tests/desktop-login.cjs`
after the desktop build.

## Feishu and DingTalk MCP

Open Discover → Plugins in the desktop client. Administrators must enable
`mcp_list` and `mcp_call`. Neither integration needs a Console client secret.

- **Feishu (飞书)** opens the [official OAuth flow](https://open.feishu.cn/document/mcp_open_tools/end-user-use-remote-mcp-server).
  Choose the tools to authorize in the browser. Your organization can restrict them.
- **DingTalk (钉钉)** uses a personal Streamable HTTP URL. Choose a service in
  [DingTalk AI Hub](https://aihub.dingtalk.com/), copy its MCP Server URL
  and paste it into the protected address field. Use **+** to connect additional
  services under distinct names. The URL includes a key. Keep it out of chats,
  logs and source control. Reconnect after rotating the key in DingTalk.

Start a new research task to use the connected tools. Credentials are encrypted
on this device or kept in memory for the current session if encryption is unavailable.

## Commands

```bash
# Web
pnpm dev
pnpm build

# Electron in development (starts Vite and Electron together)
pnpm dev:desktop

# Build renderer + main + preload
pnpm build:desktop

# Build installers for the current platform/arch
pnpm dist:desktop

# Build an unpacked app for quick local verification
pnpm dist:desktop:dir
```

## API origin

Use `--api-url` when packaging or set `COGNIA_DESKTOP_API_URL` in the environment. Include
the whole HTTP(S) API prefix, without credentials, query parameters or fragments.

```bash
COGNIA_DESKTOP_API_URL=https://example.org/cognia/api/v1 pnpm build:desktop
pnpm dist:desktop --api-url https://example.org/cognia/api/v1 --linux --x64 --publish never
```

The CLI option takes precedence over the environment variable. Builds default
to `http://localhost:8080/api/v1`. Changing the API requires a rebuild.
[Mobile pairing](../cognia-mobile/README.md) advertises the selected LAN address
for loopback APIs and keeps the full HTTPS prefix for remote deployments.
The renderer and main process share the same URL. The main process adjusts CORS
headers only for requests from the app's main frame to that API. Authentication
uses bearer tokens. Server image paths starting with `/api/v1/` use the configured
prefix, while bundled assets load from the app. The desktop override does not
change the web build.

## Chat modes

Custom workspace chats always use research mode (研究). Default chats also offer
retrieval (检索). Each saved default chat reuses a private subfolder of
`~/.cognia/workspace/` across turns and restarts, scoped to the server and account.
Saved research chats restore generated file cards and inline images from this
device. Open the same conversation with the same account and API address.
The desktop app keeps a local index of verified outputs. It does not upload
these files to chat history. Moving a file can leave its card marked missing.
After a default desktop build, run `node tests/output-restart.cjs` to verify a
cold start with an isolated profile. Set `COGNIA_TEST_ASAR` to the absolute path
of a packaged `app.asar` to check the packaged renderer and Electron bridge.

Temporary chats reuse an OS temp folder until app exit. Local Markdown skills are loaded from
`~/.cognia/skills/*.md` and `~/.cognia/skills/*/SKILL.md`. Type `/` to select a skill and `/workspace` to set a directory
or restrict local tools. See [Agent and skill usage](../docs/agent-skills.md)
for approval prompts, steering and the limits of command execution.

## Model and effort picker

Open the model name in the composer to adjust reasoning effort. The lightning
button selects the lowest available level. Reset restores the model default.
Select the name inside the panel to search and switch models. Levels follow
the order configured in Console. Models without thinking skip the slider.

## AI Elements smoke test

With the default API URL and a graphical session, run `pnpm build:desktop`
and then `pnpm exec electron tests/ai-elements.cjs`. The test uses a temporary
home directory, intercepts HTTP requests and exercises the compiled preload and
renderer. It covers attachments, workspace mode, local skills, confirmation,
tool details, source navigation and file downloads.

## Window materials

macOS uses inset traffic lights and sidebar vibrancy. Linux and Windows use the
native window controls overlay. Windows 11 22H2 and later use Mica Alt. Windows
10 (1803+) and early Windows 11 use a fixed Windows PowerShell helper for the
native Acrylic or Mica APIs, with a solid fallback if composition is unavailable.

### Previewing other platforms

In `pnpm dev:desktop`, or as an administrator with debug tracing enabled in
Console, use the window icon beside notifications. Choose macOS, Windows or
Linux. Switch styles in place or select **跟随系统** in the same menu to restore
native controls. The macOS sidebar uses the system's sidebar vibrancy. Verify
translucency on macOS since other platforms only preview the window layout.

## Bundled Office tools

The Windows, macOS and Linux releases ship their own LibreOffice, Python and
UNO bridge in `resources/office-runtime` (under `Contents/Resources` on macOS).
End users do not need a separate Office or Python installation. Build on the
target OS with Node 24. The electron-builder hook downloads a pinned official
archive, verifies SHA-256, extracts it without a system installation, and
includes the runtime and upstream notices outside ASAR before signing.

For projects that allow commands, `run_command` resolves `python`, `python3`,
`soffice` and `libreoffice` to this runtime before requesting approval. Command
arguments are passed directly. Office conversions use a separate temporary
profile. The Console runtime prompt is included when the local runtime and
command permission are both available. The same command policy
applies in default and custom workspaces. Commands run as the system user.
The working directory does not provide OS sandboxing. Dedicated `office_create`,
`office_edit`, `office_read` and `office_convert` tools work independently of
command execution. They support Writer, Calc and Impress, conversion within each
document family and PDF export.

For development and testing, run these commands from `cognia-ui`.

```bash
pnpm office:prepare
node tests/agent.test.mjs
node tests/office.test.mjs
pnpm dev:desktop
```

The packager runs preparation automatically. For offline builds, set
`COGNIA_OFFICE_ARCHIVE` to the matching official local archive before the first
build. Archives are cached in `.office-runtime` and checked on reuse. Linux
needs tar and dpkg-deb, Windows uses msiexec, and macOS uses hdiutil and ditto.
Update all six hashes in `scripts/office-runtime.cjs` when changing the version.
Set `COGNIA_TEST_BUNDLED_OFFICE=1` for a native build that exercises the staged
runtime before producing installers. The test creates and edits temporary
DOCX, XLSX and PPTX files, checks the original bytes and verifies recalculation.

## Routing

The router uses `createWebHistory()` in the browser and
`createWebHashHistory()` inside Electron. The fallback also checks for the
`file:` protocol, so deep links and refreshes keep working in packaged builds.

## Packaging

`electron-builder` targets:

| Platform | Packages |
| --- | --- |
| Windows | NSIS `.exe` (x64, arm64) |
| macOS | `.dmg`, `.zip` (x64, arm64) |
| Linux | AppImage, deb, rpm (x64, arm64) |

The main process and preload are built into `dist-electron/`; renderer output is
in `dist/`. Packaged output goes to `release/` and is intentionally ignored by
git.

Linux rpm packaging requires `rpmbuild`. The GitHub Actions workflow installs
the `rpm` package on the Ubuntu runner before invoking electron-builder.

## GitHub Actions

Run [Cognia Beta 0.1.0](../.github/workflows/desktop-release.yml) manually.
Set `api_url` for a remote installation. Clear `publish` to build artifacts
without creating a release. See the [release guide](../docs/beta-release.md)
for platforms, signing and pre-release details.
