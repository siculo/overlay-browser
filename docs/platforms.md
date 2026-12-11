# Platform Support

Overlay Browser runs on Windows, Linux (X11) and macOS. Everything that depends on the operating system lives in `platform/`, one module per OS behind a common interface described in `platform/index.js`. `main.js` contains no OS-specific code and only uses this interface.

## Common Interface

- `features`: what the module supports (`keyboardHook`, `focusRestore`, `edgeSnap`, `appDetect`).
- `opacity`: how translucency is obtained (`native`/`css`/`none`; see [Window, shortcut and tray](features.md#window-shortcut-and-tray)).
- `defaultShortcut`: Win/Super+F10, Cmd+Shift+Space on macOS.
- `bookmarkStores`: the browsers' data folders for the bookmark import; folders the system does not let the app read are reported as denied. On Windows, Firefox from the Microsoft Store (MSIX) sees `%APPDATA%` virtualized: its `about:support` shows `AppData\Roaming\Mozilla\Firefox`, but the data is in `%LOCALAPPDATA%\Packages\Mozilla.Firefox_<publisher id>\LocalCache\Roaming\Mozilla\Firefox`, given with a `*` for the publisher id. On Linux, the Snap and Flatpak installs have their own folders. These stores carry `install` (`Microsoft Store`, `Snap`, `Flatpak`) for the log. The profile groups of Firefox's profile manager write their `path` with `\` on Windows, `/` elsewhere: both are accepted. None on macOS, which would need Full Disk Access: there bookmarks are imported from an exported HTML file only (see [Bookmarks](features.md#bookmarks-import-and-export)).
- `memoryUsage`: the memory of each process (private bytes on Windows, PSS from `/proc` on Linux, physical footprint on macOS, working set otherwise), shown on the Settings page.
- `trayImage`: the notification area icon, `assets/icon-16.png` (simplified drawing) at scale 1 and `assets/icon.png` (32 px) at scale 2 (Windows, macOS menu bar), the 32 px one alone on Linux.

## Modules

- `win32.js`: focus, edge snapping and foreground app detection (executable, application name from its version information: `ProductName`, or `FileDescription` for Windows' own programs; window title) via Win32 API (`koffi`).
- `linux.js`: X11 only (forces `ozone-platform=x11`); focus via `_NET_ACTIVE_WINDOW` through libX11 (`koffi`); foreground app from the window properties (`WM_CLASS`, `_NET_WM_PID`) and `/proc` (Wine/Proton `.exe`, Steam AppID), application name from its desktop entry (`desktop-entries.js`: the `.desktop` files of the XDG folders, matched on `StartupWMClass`, Steam AppID, entry id or `Exec` program; `Name` in the system language); opacity via CSS on a transparent window; no edge snapping.
- `darwin.js`: the window is a non-activating panel (`windowOptions: { type: 'panel' }`): it takes the keyboard without activating the app and shows over fullscreen apps; always-on-top level just below the menus (`topLevel`: `pop-up-menu` -1, elsewhere `screen-saver`; used for the overlay and its popups), so the menu bar's menus open over it; no Dock icon (`LSUIElement`), Edit-only app menu; no keyboard hook (globalShortcut suffices, uiohook would need the Accessibility permission); foreground app from `NSWorkspace.frontmostApplication` via the Objective-C runtime (`koffi`), app name as title; memory from `proc_pid_rusage`.
- `generic.js`: Electron only; base of the other modules and fallback for systems without a module.
- `hosted.js`: applications run by a runtime (Java: `java`/`javaw`, whose name would be "OpenJDK Platform" for all of them), told apart by their command line (read only for the runtimes: `NtQueryInformationProcess` on Windows, `/proc` on Linux; on macOS by the app name only): known ones (`KNOWN`: Minecraft Java Edition → `{ exe: 'minecraft', name: 'Minecraft' }`), else the main class or `-jar` file as key and the window title as name.
