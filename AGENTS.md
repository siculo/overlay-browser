# Overlay Browser

Electron app for Windows, Linux (X11) and macOS: an overlay browser, always on top, shown/hidden with a global shortcut (`platform.defaultShortcut`: Win/Super+F10, Cmd+Shift+Space on macOS) or from the notification area icon. Meant for browsing sites (wikis, calculators) while playing.

Contents: [Development guidelines](#development-guidelines) · [Repository layout](#repository-layout) · [Branches and releases](#branches-and-releases) · [Architecture](#architecture) · [Platform support](#platform-support) · [Features and implementation details](#features-and-implementation-details) · [Privacy and diagnostic log](#privacy-and-diagnostic-log) · [Tests](#tests) · [Build and distribution](#build-and-distribution).

## Development guidelines

- Before working, check which branch is checked out and whether the change is a fix (release branch) or a feature (`main`/feature branch); ask if unclear. See [Branches and releases](#branches-and-releases).
- A change of behavior comes with its test (see [Tests](#tests)).
- `main.js` contains no OS-specific code: everything that depends on the OS goes through `platform/` (see [Platform support](#platform-support)).
- Pure logic is kept out of `main.js` and `index.html` so that it can be unit tested (see [Pure Logic Modules](docs/architecture.md#pure-logic-modules)). New modules must be added to `build.files` in `package.json`.
- Preferences format: raise `PREFS_VERSION`, with a conversion in `loadPrefs`, when `prefs.json` changes in a way older versions cannot read (see [Preferences File](docs/architecture.md#preferences-file)).
- UI texts go in `locales/*.json`, in every language (see [Localization](docs/architecture.md#localization)).
- The diagnostic log never contains the keys pressed nor anything about the browsing (see [Privacy and diagnostic log](#privacy-and-diagnostic-log)).
- A change of what the app stores or sends over the network goes in `store/privacy.md` too.
- Keep this file up to date when the behavior or the structure changes.

## Repository layout

| Path | Content |
| --- | --- |
| `main.js` | Main process: window, preferences, tray, shortcut, popups, updates, context menu, Client Hints, diagnostic log, IPC handlers. |
| `index.html` | The overlay page (renderer): Home, site lists, tabs with one `<webview>` per site, Browse tab, Settings. |
| `preload.js` | IPC bridge between the page and the main process (`window.overlay`). |
| `chrome-hints.js` | Session preload (`registerPreloadScript`) of the site pages: Chrome's `navigator.userAgentData` and `window.chrome` (see [Google login](#google-login-user-agent-and-client-hints)). |
| `platform/` | One module per OS behind a common interface (see [Platform support](#platform-support)). |
| `bookmarks.js` | Bookmark import (read-only) and export (see [Bookmarks](#bookmarks-import-and-export)). |
| `urls.js`, `settings.js`, `versions.js`, `accelerator.js`, `context-menu.js` | [Pure logic modules](docs/architecture.md#pure-logic-modules), unit tested. |
| `locales/*.json` | UI texts, one file per language. |
| `lists/` | Predefined lists shipped with the app (see [Predefined lists](#predefined-lists)). |
| `assets/` | Tray icons (`icon-16.png`, `icon.png`), logo (`logo.png`). |
| `build/` | Package icons (`icon.ico`, `icon.png`, `icon-mac.png`) and AppX tiles (`build/appx/`). |
| `store/` | Microsoft Store submission (see [Microsoft Store](#microsoft-store)). |
| `test/` | Unit and UI tests (see [Tests](#tests)). |
| `docs/architecture.md` | The architecture: components, processes and IPC, data model, preferences, pure logic modules, localization, interactions. |
| `.github/workflows/` | `test.yml` (tests at every push), release workflow (on `v*` tags), `store.yml` (manual AppX build). |

## Branches and releases

- `release/<major.minor>` (now `release/1.0`): fixes and small polish for the version being released. Release tags (`v1.0.0-beta.2`, `v1.0.0`, `v1.0.1`…) are created here; the release workflow runs on any `v*` tag, whatever the branch.
- `main`: development of the next version (now 1.1; bookmark import/export, unloading of unused pages and the Browse tab, first planned for 1.1, were moved into 1.0 during its beta). New features go on `feature/<name>` branches from `main`, merged back into `main`.
- A fix for the released version is always made on the release branch, then the release branch is merged into `main` (`git merge release/1.0`); never merge `main` into a release branch or cherry-pick features into it. Only exception: while a version is still in beta (no stable tag yet), if the user decides that the features on `main` go into it, the release branch is moved forward to `main` (`git checkout release/1.0 && git merge --ff-only main`), only when the release branch has no commits missing from `main` (merge it into `main` first); then a new beta is tagged.
- When the next version is ready for beta, create `release/<next>` from `main`.

## Architecture

Described in [`docs/architecture.md`](docs/architecture.md): components and dependencies, processes and IPC channels, data model and preferences file, pure logic modules, localization, main interactions.

## Platform support

`platform/` has one module per OS behind a common interface, described in `platform/index.js`. `main.js` only uses this interface.

- Each module declares its `features` (`keyboardHook`, `focusRestore`, `edgeSnap`, `appDetect`) and how translucency is obtained (`opacity`: `native`/`css`/`none`).
- `defaultShortcut`: Win/Super+F10, Cmd+Shift+Space on macOS.
- `bookmarkStores`: the browsers' data folders for the bookmark import; folders the system does not let the app read are reported as denied. None on macOS, which would need Full Disk Access: there bookmarks are imported from an exported HTML file only.
- `memoryUsage`: the memory of each process (private bytes on Windows, PSS from `/proc` on Linux, physical footprint on macOS, working set otherwise), shown on the Settings page.
- `trayImage`: the notification area icon, `assets/icon-16.png` (simplified drawing) at scale 1 and `assets/icon.png` (32 px) at scale 2 (Windows, macOS menu bar), the 32 px one alone on Linux.

Modules:

- `win32.js`: focus, edge snapping and foreground app detection (executable, application name from its version information: `ProductName`, or `FileDescription` for Windows' own programs; window title) via Win32 API (`koffi`).
- `linux.js`: X11 only (forces `ozone-platform=x11`); focus via `_NET_ACTIVE_WINDOW` through libX11 (`koffi`); foreground app from the window properties (`WM_CLASS`, `_NET_WM_PID`) and `/proc` (Wine/Proton `.exe`, Steam AppID), application name from its desktop entry (`desktop-entries.js`: the `.desktop` files of the XDG folders, matched on `StartupWMClass`, Steam AppID, entry id or `Exec` program; `Name` in the system language); opacity via CSS on a transparent window; no edge snapping.
- `darwin.js`: the window is a non-activating panel (`windowOptions: { type: 'panel' }`): it takes the keyboard without activating the app and shows over fullscreen apps; always-on-top level just below the menus (`topLevel`: `pop-up-menu` -1, elsewhere `screen-saver`; used for the overlay and its popups), so the menu bar's menus open over it; no Dock icon (`LSUIElement`), Edit-only app menu; no keyboard hook (globalShortcut suffices, uiohook would need the Accessibility permission); foreground app from `NSWorkspace.frontmostApplication` via the Objective-C runtime (`koffi`), app name as title; memory from `proc_pid_rusage`.
- `generic.js`: Electron only; base of the other modules and fallback for systems without a module.
- `hosted.js`: applications run by a runtime (Java: `java`/`javaw`, whose name would be "OpenJDK Platform" for all of them), told apart by their command line (read only for the runtimes: `NtQueryInformationProcess` on Windows, `/proc` on Linux; on macOS by the app name only): known ones (`KNOWN`: Minecraft Java Edition → `{ exe: 'minecraft', name: 'Minecraft' }`), else the main class or `-jar` file as key and the window title as name.

## Features and implementation details

### Window, shortcut and tray

- Shortcut: globalShortcut + `uiohook-napi` keyboard hook, required in game (no hook on macOS, see above). The log records which source fired (hook/globalShortcut).
- Tray menu: Show/Hide, Home, Settings, the "hide when it loses focus" option as a checkbox (`settings.hideOnBlur`, the same as on the Settings page, which is told of the change, `settings:changed`), Quit.
- Opacity (`settings.opacity`): applied by the page via CSS when `state.platform.opacity === 'css'`, natively by `main.js` otherwise, hidden when `'none'`.

### Site lists

- `prefs.lists`: one per application, matched on the normalized executable (`{ exe }`; `{ title }` if unknown; `null` = general list, used when nothing is detected, always present and not removable), created only when the first site is added.
- Named after the application (`foregroundApp().name`, else the window title); lists named after a window title are renamed once the app name is known, except predefined ones (`renameContextList`).
- The current list is the one chosen by hand (`prefs.pinnedList`) or else the one of the app the overlay was opened over (`foregroundApp()`, sent by `main.js` at every show).
- A list always opens on its last tab (`activeTab`: a site id, `':home'`, `':settings'` or `':browse'`), its page reopened if it was closed (`showCurrentList`); except when it is chosen or restored by hand from the Home ("Use", `pinned-restore`): then the Home stays shown.

### Home

- At its top (`#home-info`): the logo (`assets/logo.png`: the icon's symbols without the tile) and the app name, below them the version (`app.getVersion()` sent by `main.js`) and the newer version if any (`#app-update`), at the right end the About button (`#about-btn`).
- Then all site lists: current one first, others collapsible; edit sites, use a list, remove a list. Site rows reordered by dragging (`makeSortable`).
- At the end, the Bookmarks section: "Import bookmarks…" and "Export bookmarks…" (see [Bookmarks](#bookmarks-import-and-export)); predefined lists offered there when enabled.
- About dialog (`#about-dialog`, `openAboutDialog`): logo, name, version and newer version, description, versions of Electron/Chromium/Node and the system (`state.about`, `aboutInfo`); links to the project, to report a problem, to this version's release notes and to the license, opened by `main.js` in the system browser by name (`about:open`, `ABOUT_LINKS` under `REPO_URL`; not in test mode, only logged); copyright; "Copy information" (`about:copy`: `aboutText`, versions and system in English for a bug report, copied by `main.js`).

### Site tabs

- Tabs of the current list: one `<webview>` per site, created when its tab is first opened. Tabs reordered by dragging (`makeSortable`).
- The site's name follows the title of its page while the page is on the site's address, ignoring query and fragment (`samePage`), e.g. a renamed Google document.
- Favicon: shown with the same rule (`page-favicon-updated`, `setSiteIcon`), downloaded by `main.js` (`site:icon`, `fetchIcon`: the overlay page is cross-site for the site, so `Cross-Origin-Resource-Policy` or hotlink protection would block an `<img>` there) and kept in the prefs as a data: URL (`site.icon`, its address in `site.iconSrc`), reset when the address changes, taken over by Pin.
- The address field is editable: an address on the host of the tab's page (`sameHost`: ignoring http/https and `www.`) opens in the tab; one on another host (or a search) opens in the Browse tab after a confirmation, the site's tab keeping its page (`openInSiteTab`).
- "Pin" is also available, but disabled on the tab's own address (see [Browse tab](#browse-tab-free-browsing)).

### Browse tab (free browsing)

- `BROWSE`, right after the Home, one for all lists, always present.
- Address field, also for searches (`addressOrSearch`: an address when it has a scheme or starts with a host, otherwise a search with `settings.searchEngine`, one of `SEARCH_ENGINES` (names validated in `main.js`, addresses in the page) or `'custom'` with `settings.searchCustom`, an address with `%s`).
- Start page `settings.browseStart` (field with an "×" that empties it); empty = none: the empty page then shows as an example ("Try for example: …") the name of the current list's application, not for the general list, as a link that searches it with the chosen engine (`renderBrowseSuggest`); the "back to the start page" button then closes the page and shows the empty one again.
- "Pin" turns the page, with its history, into a new tab of the current list (after the site's tab, at the end from the Browse tab), `pinPage`. When its page is the address of one of the current list's tabs (`pageMatch`: ignoring http/https, `www.`, the final `/` and the fragment; also after in-page navigations), that tab is highlighted and Pin is disabled.
- The pages it opens in a new tab stay in it.

### Page menu ("…")

- Button right of the address (sites' tabs and Browse, `#nav-more`) with a menu of operations on the active page (`#nav-menu`, closed by a click elsewhere, Esc, a tab change, the overlay hiding).
- Delete the cookies of its domain, after a confirmation (`cookieDomain`: the host without `www.`; `main.js` `cookies:clear` removes from the shared default session the cookies of that domain, its subdomains and its parent domains, then the page reloads; the log has the tab and the count, never the domain).

### Site popups and new tabs

- Site pages are `<webview allowpopups>`.
- What a browser opens in a tab (`target=_blank` links, `window.open` without window features, Ctrl/middle click: `disposition` `foreground-tab`/`background-tab`) is denied and sent to the page (`site:open`), which shows it in the current list's tab of the same site (same host; the opener's tab first) or asks whether to add it as a new site (`openSiteUrl`).
- Explicit windows (`window.open` with features: logins such as "Continue with Google", which need `window.opener`) open as child windows of the overlay, always on top.
- For the hide on blur the overlay and its popups count as one window (focus moving between them is not a blur, `overlayFocused`); the popups are hidden and shown again with the overlay (`hiddenPopups`); when one closes the overlay takes the focus back.
- While the system file dialog for bookmarks is open the overlay does not hide on blur (`fileDialogOpen`).

### Context menu

`context-menu` event in `main.js`, items from `contextMenuItems` (`context-menu.js`), acting on the clicked page, enabled from `editFlags`, labels `edit.*` in the locales:

- In the text fields (`isEditable`; overlay page, site pages and their popups): Undo, Redo, Cut, Copy, Paste, Select All.
- On text that cannot be edited: Copy and Select All only, anywhere in the site pages and their popups; in the overlay page only on a read-only text field (`formControlType`) or a selection.
- On a link of the site pages, first Open link in new tab (http(s) only; `site:openNew`: the page asks whether to add it as a new tab of the current list, after the tab it comes from, and does nothing if refused; a tab already on that address is shown instead, `openLinkInNewTab`) and Copy link.
- On an image (`mediaType`, `hasImageContents`): Copy image (`copyImageAt`), after the link items.

### Unloading of unused pages and memory

- Pages not in use, i.e. all but the active tab of the visible overlay (`win:visible` sent by `main.js`), are each closed after some minutes without use, whatever their list: 5–60, `settings.unloadAfter` (`sweepPages`).
- Or by hand from the Settings page, memory section: first the app's own processes (interface, main process, GPU, other processes); then, set apart, the processes of the pages grouped by list, each group with its total and a "Close" for all its pages, closed at first, opened and closed by clicking its row like the lists on the Home (`memoryExpanded`); Browse and processes shared by pages of different lists as single rows; each part sorted by memory. "Close" on each page's row (pages sharing a process are closed together) and "Close all pages" (`closePages`).
- A closed page loads again from the last address visited (`lastUrls`, kept in memory only).

### Settings page

Besides the settings mentioned elsewhere (shortcut, hide on blur, unload delay, search engine, Browse start page, update checks, detailed log):

- Window opacity (`settings.opacity`, see [Window, shortcut and tray](#window-shortcut-and-tray)).
- Accent color (`settings.accent`): a name from the predefined palette; names validated in `main.js` (`ACCENTS`), colors in the page (`ACCENT_COLORS`, CSS variables `--accent`/`--accent-text`); the fixed tabs (Home, Browse and Settings) have their text in the accent color.
- Fixed tabs with icon and name or icon only (`settings.fixedTabs`: `'labels'`/`'icons'`, class `fixed-icons` on body).
- Memory section (see above) and Diagnostics section (see [Privacy and diagnostic log](#privacy-and-diagnostic-log)).

### Bookmarks import and export

`bookmarks.js`, read-only on the browsers' data.

- Sources: one per browser profile, from the folders given by `platform.bookmarkStores()`:
  - Chromium browsers: `Bookmarks` JSON + profile names from `Local State`; Opera also with its Speed Dials and other `custom_root` folders.
  - Firefox and derivatives: `profiles.ini` + `places.sqlite`, read from a temporary copy with its `-wal` through `node:sqlite`, so it works with Firefox open.
  - Or an HTML file in the Netscape format chosen with the system dialog (`bookmarks:file`; the overlay does not hide on blur while it is open, `fileDialogOpen`).
- Returns a tree of folders (`root`: bar/menu/other/mobile) and http(s) bookmarks.
- The browser source read last is remembered across restarts (`prefs.bookmarkSource`: its bookmarks file, since the sources' ids are positions in the list) and shown first when the dialog opens.
- In test mode the browsers' folders come from `bookmark-stores.json` in the test's data folder.
- Import, from the add dialog (`openAddDialog`):
  - from the "+" in the bar, with the Address and Bookmarks tabs, into the current list;
  - from "Import bookmarks…" in the Bookmarks section at the end of the Home (`home`), bookmarks only, into a list chosen in the dialog (the current one at first);
  - tree with checkboxes, search, addresses already in the list not selectable, selection by address (`addSites` skips duplicates).
- Export (`openExportDialog`, "Export bookmarks…" in the same section): the same tree component (`treePicker`) with one folder per list and its sites, all selected at first, plus an "all bookmarks" checkbox; saved by `main.js` (`bookmarks:export`, system save dialog) as a Netscape HTML file with one folder per list (`toHtml`).

### Predefined lists

- `lists/`: predefined lists shipped with the app (`index.json` maps executables to files, see `lists/README.md`).
- Disabled for now: `PRESETS_ENABLED` false in `main.js`, so `findPreset` finds none, none is loaded or offered, and the migration of the old single list keeps their sites. The UI tests can turn them on with `launch({ presets: true })` (`OVERLAY_TEST_PRESETS`); their two tests are skipped meanwhile.
- When enabled: loaded automatically the first time the overlay is opened over an app that has no list yet (`prefs.presetsApplied`), then only offered on the Home if that list is removed.

### Update checks

- The GitHub releases (`RELEASES_API`) are checked 10 s after startup and then every 6 hours (`checkForUpdate`, `settings.checkUpdates`, Settings, Behavior section).
- Not in the Store version (`process.windowsStore`: option hidden); not in test mode.
- Prereleases count only when the running version is a prerelease (`newestRelease`).
- The newer version is sent to the page (`update:available`), which shows it next to the app version at the top of the Home (`#app-update`, a link to the release page) and as a strip below the navigation bar (`#update`) with a button opening the release page in the system browser (`update:open`) and a close button (`update:dismiss`, `prefs.updateDismissed`: the strip is not shown again for that version, the Home still shows it).

### Google login: user agent and Client Hints

- User agent without the `Electron/` and app tokens (`app.userAgentFallback`), otherwise Google refuses the login.
- The site pages and their popups also get the Client Hints of Chrome, which Google checks as well:
  - `Sec-CH-UA*` headers with the "Google Chrome" brand on every https request (Electron sends none; `setupClientHints`);
  - in the http(s) pages, `navigator.userAgentData` with that brand and `window.chrome` with `app`/`csi`/`loadTimes` (`chrome-hints.js`, session preload run in the page's world).

## Privacy and diagnostic log

- Diagnostic log `userData/overlay.log`: only what happens in the app, never the keys pressed nor anything about the browsing (no addresses or page titles: sites by position in their list, lists by application, address settings as set/empty).
- Errors and crashes always (`logError`), preceded once per session by the `session` line: start time, version, platform, and the current settings.
- With the detailed log (`settings.verboseLog`; Settings, Diagnostics section, with buttons to show the file and to empty it, `log:clear`, after a confirmation), also what happens (`log`):
  - startup, shortcut source (hook/globalShortcut), shows and hides with the foreground state, blur, foreground app;
  - the user's actions (`ui:` lines, from the page through `logAction`, `log:action`): tabs, sites and lists added/removed/reordered, Pin, predefined lists, settings, shortcut, bookmark import (add dialog opened/confirmed/cancelled, sources found, source or file read with its number of bookmarks) and export;
  - the memory (`memory:` lines, `logMemory`, `log:memory`: total as on the Settings page, processes, open site pages) when a page is first loaded and after pages are closed for inactivity.
- A change of what the app stores or sends over the network goes in `store/privacy.md` too.

## Tests

See `test/README.md`. Run with `npm test`.

- Unit tests with `node:test` (`test/unit/`): the pure logic modules, `bookmarks.js`, `platform/hosted.js`, `platform/desktop-entries.js`, locales and predefined lists.
- UI tests with Playwright on the real app (`test/e2e/`, `helpers.js`). A JavaScript error in the overlay page fails any UI test.
- Test mode of `main.js` (`OVERLAY_TEST_DIR`: data folder of the test): no keyboard hook nor update checks, About links only logged; `global.overlayTest` to show/hide, set the foreground app, read the hook's state and send messages to the page.
- Run on Windows, Linux (xvfb) and macOS by `.github/workflows/test.yml` at every push.
- A change of behavior comes with its test.

## Build and distribution

### Packages

- `npm run dist`: electron-builder, packages for the current OS, unsigned, into `dist/`.
- `dist:win`: NSIS installer + portable.
- `dist:store`: unsigned AppX for the Microsoft Store, signed by the Store on submission; tiles in `build/appx/`; built by the manual `store.yml` workflow.
- `dist:linux`: AppImage, built on Linux.
- `dist:mac`: DMG arm64 + x64, ad-hoc signed, built on macOS; icon `build/icon-mac.png`, 512 px.
- Icons generated from the drawing at each size: `build/icon.ico` (Windows, 16–256 px), `build/icon.png`, `build/icon-mac.png`, `build/appx/`.

### Microsoft Store

`store/`: submission material, outside the packages (see `store/README.md`):

- listing texts per language of the package (`listing/<lang>.md`, one section per Partner Center field);
- privacy policy (`privacy.md`, its GitHub URL goes in the submission);
- screenshots (`screenshots/<lang>/`, generated by `screenshots.js` with the test helpers: demo lists, real sites, 1366×768; to be generated on Windows).

The Store version (`process.windowsStore`) has no update checks and its `userData` is redirected under `%LOCALAPPDATA%\Packages\…`.
