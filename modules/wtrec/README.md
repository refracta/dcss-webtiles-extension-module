# WTRec (WebTiles Recording)

WTRec is a DWEM module that records DCSS WebTiles sessions in the browser and lets you list, download, and delete them from local IndexedDB.

## Usage
- RC option: `record_wtrec = true`
  - Collects messages from the moment you Play/Watch, and automatically saves the session when you return to the lobby.
  - Session names are saved as `username__YYYY-MM-DD_HH.mm.ss`.

- How to play wtrec file?
  - Right-click **Play WTRec** in the CNC lobby to open a local recording. Left-click to enter a recording URL of any size, or leave the URL blank to play a random recording of at least 10 MB from either archive.
  - The [random-play catalog](https://wtrec-json.nemelex.cards/random-recordings.json) lists eligible recordings from both archives by size.
  - Browse the [original JSON index](https://wtrec-json.nemelex.cards/wtrec/) or the [v2 JSON index](https://wtrec-v2-json.nemelex.cards/wtrec/) for player directories and recording filenames.

## Commands
- `/wtrec`: Show a quick summary of WTRec commands.
- `/wtrec status`: Show current recording state, message count, resource fetch status, and storage usage.
- `/wtrec list`: List saved sessions with indices. Shows message count and size (MB) per session, and total IndexedDB quota/used/free.
- `/wtrec download [all|name|index]`: Download the selected session(s) as a zip. The zip includes `wtrec.json` and, when available, resources (scripts/styles/images).
- `/wtrec delete [all|name|index]`: Delete the selected session(s).

Arguments
- `name`: Session name like `username__YYYY-MM-DD_HH.mm.ss`
- `index`: The index shown by `/wtrec list` (0-based)
- If omitted, the target defaults to `all`.

## Storage and quota
- Storage: Browser IndexedDB (`dwem-wtrec` / object store `sessions`).
- `/wtrec list` shows total quota, used, and free space at the end.

Recordings containing server-relayed game commands show the last player input in the
replay controls, including after seeking. Archives from wtrec-v2.nemelex.cards can
also be opened with the CNC lobby's `wtrec_url` parameter.
