# Overlay Browser Architecture

## Components and Dependencies

`main.js` manages the window, system tray, preferences, and operating system integration. `index.html` manages Home, Settings, lists, and tabs. The `preload.js` bridge exposes the `window.overlay` API to the renderer.

```svgbob
                             Operating system
                       global shortcut or tray
                                        |
                                        v
                             +---------------------+
                             | main.js             |
                             | Main process        |
                             +----------+----------+
                                        |
      +------------------+--------------+--------------+----------------+
      |                  |              |              |                |
      v                  v              v              v                v
+------------+   +------------+  +--------------+  +----------+ +-----------------+
| prefs.json |   | platform   |  | bookmarks.js |  | Pure     | | chrome-hints.js |
| Prefs      |   | index.js   |  | Bookmarks    |  | logic    | | Guest preload   |
+------------+   +-------+----+  +--------------+  +----------+ +-----------------+
                         |
                         v
             +----------------------------+
             | win32 / linux / darwin     |
             | generic: base and fallback |
             +----------------------------+

+------------+   Electron IPC   +--------------+   window.overlay   +--------------+
| main.js    |<---------------->| preload.js   |<------------------>| index.html   |
+------------+                  +--------------+                    +------+-------+
                                                                           |
                                                                           | creates and
                                                                           | controls
                                                                           v
+------------+    tab or popup requests                             +--------------+
| main.js    |<-----------------------------------------------------| Webview      |
+------------+                                                      +--------------+
```

- `index.html` loads `urls.js` and `accelerator.js`. `main.js` uses `settings.js`, `versions.js`, `accelerator.js`, and `context-menu.js`.
- `platform/index.js` selects the adapter. The adapters build on `generic.js`, call native APIs through `koffi`, and use `hosted.js` to identify applications such as Minecraft Java Edition. The Linux adapter also uses `desktop-entries.js`.
- `main.js` gets browser profile paths from the adapter and passes them to `bookmarks.js`, which reads bookmarks and handles HTML import and export.
- Electron loads `index.html` and its bridge in the overlay’s `BrowserWindow`. `chrome-hints.js` is a separate session preload that exposes Client Hints to web pages.

References · [Window and startup](../main.js#L1244) · [IPC bridge](../preload.js) · [Platform adapters](../platform/index.js) · [Bookmarks](../bookmarks.js)

## Classes and Data Model

The application uses JavaScript modules, functions, and objects. `BrowserWindow` and `Tray` are Electron classes. Lists and sites are stored as objects in `prefs.json`. Webviews are created on first access and kept in memory.

```svgbob
+--------------------------+
| Prefs                    |
| settings, pinnedList     |
+------------+-------------+
             | lists
             v
+--------------------------+      match       +-------------------------+
| List                     |<-----------------| Detected application    |
| id, name, match          |                  | executable or title     |
| activeTab                |                  +-------------------------+
+------------+-------------+
             | sites: zero or more
             v
+--------------------------+                  +-------------------------+
| Site                     |                  | Browse                  |
| id, url, title           |                  | shared across lists     |
| icon, iconSrc (optional) |                  +------------+------------+
+------------+-------------+                               |
             | webviews[id]                                | webviews[BROWSE]
             | zero or one                                 | zero o una
             v                                             v
+--------------------------+                  +-------------------------+
| Site webview             |                  | Browse webview          |
+--------------------------+                  +-------------------------+
```

`match` associates a list with an application’s executable or window title. The general list has `match: null`. `activeTab` records the last active tab for each list. When an idle webview closes, the renderer keeps its last visited URL in memory.

References · [List data](../index.html#L593) · [Webview creation](../index.html#L725) · [Unloading idle webviews](../index.html#L861)

## Interactions

### Showing the Overlay

```svgbob
+---------+         +---------------+            +----------------+   +------------+     +--------------+
| User    |         | main.js       |            | OS adapter     |   | preload.js |     | index.html   |
+----+----+         +-------+-------+            +--------+-------+   +------+-----+     +-------+------+
     |                      |                             |                  |                   |
     | Shortcut or tray     |                             |                  |                   |
     +--------------------->|                             |                  |                   |
     |                      |                             |                  |                   |
     |                      | beforeShow                  |                  |                   |
     |                      +---------------------------->|                  |                   |
     |                      |                             |                  |                   |
     |                      | shows the BrowserWindow     |                  |                   |
     |                      | afterShow                   |                  |                   |
     |                      +---------------------------->|                  |                   |
     |                      |                             |                  |                   |
     |                      | win:visible                 |                  |                   |
     |                      +----------------------------------------------->|                   |
     |                      |                             |                  |                   |
     |                      |                             |                  | visibility        |
     |                      |                             |                  +------------------>|
     |                      |                             |                  |                   |
     |                      | foregroundApp               |                  |                   |
     |                      +---------------------------->|                  |                   |
     |                      |                             |                  |                   |
     |                      | detected app                |                  |                   |
     |                      |<----------------------------+                  |                   |
     |                      |                             |                  |                   |
     |                      | app:foreground              |                  |                   |
     |                      +----------------------------------------------->|                   |
     |                      |                             |                  |                   |
     |                      |                             |                  | detected app      |
     |                      |                             |                  +------------------>|
     |                      |                             |                  |                   |
     |                      |                             |                  |                   | selects the list
     |                      |                             |                  |                   | restores the tab
```

On platforms that support foreground detection, `beforeShow` remembers the window that had focus. The renderer gives priority to the manually pinned list. When it switches lists, it restores the last active tab for the selected list.

### Saving Lists and Opening Pages

- **Saving a list.** `index.html` calls `window.overlay.saveLists()`. `preload.js` sends `lists:save`, and `main.js` updates `prefs.json`.
- **Opening a page in a tab.** The webview asks Electron to open a page. `main.js` sends `site:open` through the bridge, and `index.html` decides where to open it.
- **Opening a popup.** For an explicit window request, such as a login popup, Electron creates a child `BrowserWindow` of the overlay. `main.js` coordinates its visibility and focus.

References · [Showing the overlay](../main.js#L397) · [List selection](../index.html#L1763) · [Saving lists](../main.js#L1086) · [Tabs and popups](../main.js#L723)
