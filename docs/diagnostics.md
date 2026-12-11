# Diagnostic Log and Privacy

## What the log may contain

Diagnostic log `userData/overlay.log`: only what happens in the app, never the keys pressed nor anything about the browsing:

- no addresses or page titles;
- sites by position in their list, lists by application;
- address settings as set/empty;
- for the cookie deletion, the tab and the count, never the domain.

A change of what the app stores or sends over the network goes in `store/privacy.md` too.

## Errors

Errors and crashes are always logged (`logError`), preceded once per session by the `session` line: start time, version, platform, and the current settings.

Also always logged, since they must never happen: `overlay page: failed to load (<reason>)` (the overlay stays empty), `overlay page: navigation blocked` and `overlay page: new window blocked` (the overlay's window asked to show something else), `ipc: <channel> refused, not from the overlay page` (an IPC message not sent by the overlay's page), `site page: webview refused (...)` (a webview not added by the overlay's page or not on an http(s) address), `<site page|popup>: navigation to a local address blocked`. Without the address.

## Detailed log

With the detailed log (`settings.verboseLog`; Settings, Diagnostics section, with buttons to show the file, `log:show`, and to empty it, `log:clear`, after a confirmation), also what happens (`log`):

- startup, shortcut source (hook/globalShortcut), shows and hides with the foreground state, blur, foreground app;
- the user's actions (`ui:` lines, from the page through `logAction`, `log:action`): tabs, sites and lists added/removed/reordered, Pin, predefined lists, settings, shortcut, bookmark import (add dialog opened/confirmed/cancelled, sources found, source or file read with its number of bookmarks) and export;
- the browsers' data folders found without bookmarks to read (`bookmarks: <browser> [(<install>)] data folder found, <reason>`: `no profiles.ini`, `no profile in profiles.ini`, `no profile with places.sqlite`, `no profile with Bookmarks`, `only encrypted bookmarks`), so that a browser missing from the import explains itself; and what could not be read in a folder whose other profiles are listed (`bookmarks: <browser> [(<install>)]: profile group cannot be read`); the browser, its kind of installation and the reason only, never the folder nor the profile names;
- the permissions (`permission: <name> denied`, with the permission's name only) and the links to other applications (`external link: opened`/`cancelled`/`denied`), never the site nor the link;
- the site popups (`popup opened by a site page`, `popup closed`, `popup denied: too many open`), without the address;
- the downloads (`download: saved`, `cancelled`, `cancelled in the save dialog`, `denied (overlay hidden or confirmation already open)`, `failed (<state>)`), never the site nor the file's name; errors: `download: ERROR in the confirmation`, `download: ERROR saving the file (<code>)`;
- the memory (`memory:` lines, `logMemory`, `log:memory`: total as on the Settings page, processes, open site pages) when a page is first loaded and after pages are closed for inactivity.
