# WTREC bot

The bot watches selected WebTiles lobby players and saves server-side WTREC
archives. `ASCIIPhilia` and configured eligible donors are always selected;
other players retain the configured random/tournament selection rules.

The [DCSS 0.35 tournament](https://crawl.develz.org/wordpress/0-35-trunk-update-and-tournament-announcement)
enables 100% selection for all gameplay sessions from **2026-12-04 20:00 UTC**
(inclusive) until **2026-12-20 20:00 UTC** (exclusive), matching the CNC banner.
In Korea this is **December 5, 05:00 through December 21, 05:00 KST**.
Players already in the lobby are picked up when the period starts, without a
restart or reconnect. After it ends, new recordings return to donor/random
selection; recordings already underway finish normally. `CNCPublicChat` remains
excluded because it is a chat session. The built-in tournament period also
applies when `config.specialRecordingPeriods` supplies other custom periods.

## Connection recovery

Both lobby and recording connections have a connection deadline and an incoming
message watchdog. Server application pings count as activity, so an idle game is
still healthy. A connection that receives nothing for 90 seconds is forcibly
closed, even if TCP still reports it as established. The lobby reconnects after
10 seconds. Failed recordings are retried against the current lobby without
waiting for the player to leave and rejoin, and active recordings are deduplicated.

Login, the first game client message, individual resource downloads, and total
resource preparation also have deadlines. Resource failures release the player
for retry instead of leaving an unresolved preparation promise. On a recording
disconnect, any captured messages with a complete resource bundle are saved as
a WTREC archive with `interrupted: true`, before starting the next segment.
This preserves captured data; it cannot recover frames missed while disconnected.

Optional `config.json` settings (milliseconds):

| Setting | Default |
| --- | ---: |
| `socketConnectTimeoutMs` | 20000 |
| `socketIdleTimeoutMs` | 90000 |
| `socketLoginTimeoutMs` | 30000 |
| `recordingStartTimeoutMs` | 30000 |
| `resourceFetchTimeoutMs` | 15000 |
| `resourcePreparationTimeoutMs` | 120000 |
| `reconnectDelayMs` | 10000 |
| `recordingRetryDelayMs` | 10000 |
| `queueIntervalMs` | 1000 |

Non-positive or non-finite values fall back to the defaults. Keep the receive
timeout above the server's normal heartbeat interval. Logs distinguish lobby
login/synchronization, connection timeouts, recording preparation failures,
completed recordings, and saved partial recordings. Donation refresh logs alone
do not establish recording health.

## Tests

Run `npm install` and `npm test` with Node.js 22 or newer. Tests use local HTTP and
WebSocket servers and temporary recordings; no live account or production data
is needed. They cover stalled handshakes, receive inactivity, live heartbeats,
handler failures, donor recording/save, lobby reconnect deduplication, partial
save/retry, failed or hung resource requests, and stalled login/watch startup.

Set `recordAll: true` on a dedicated recorder to attempt every gameplay lobby entry.
It watches one session per player when the server lists multiple versions. Recording
starts on lobby changes, with a periodic reconciliation for retries. Resource bundles
are shared between concurrent sessions. SIGTERM flushes active segments as interrupted
recordings. A completed session is not watched again while its lobby IDs stay unchanged.
For a rolling handover, set `handoverDirectory` to a private directory. Create an
empty file named after each player the previous worker is finishing (lowercase).
Remove the file after the previous recording is saved to release that player.
Set `selectionStateFile` to a private writable path to preserve per-game sampling
decisions across graceful worker replacements. Quiet games are checked using
WebSocket ping/pong before the receive timeout expires.

CNC's optional `webserver-patches/wtrec-game-input.patch` adds authenticated
session selection and command metadata for the two recorder accounts. Install
it in the site's WebTiles patch directory. The relay handles single gameplay
commands and game cell clicks in command and targeting modes. Login, chat,
prompts, and pasted text are excluded. v2 is omitted from spectator counts.
Set `requireRecorderProtocol: true` on v2 so it waits for the updated server
before watching. No historical inputs can be recovered from spectator-only archives.

### Lobby random-play catalog

On the archive host, run `python3 random-recordings.py V1_DATA V2_DATA V1_DATA/random-recordings.json`
every ten minutes. Each data directory contains a `wtrec/` subdirectory. The script publishes
both archives' recordings of at least 10 MiB in descending size order and atomically replaces
the public JSON file after a successful scan. The lobby fetches this catalog once per selection.
