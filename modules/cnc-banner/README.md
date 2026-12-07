# CNCBanner

CNCBanner provides the Korean and English lobby banner for the CNC Dungeon Crawl Stone Soup WebTiles server. It brings server information, live games, recordings and player archives into the lobby. [Open the CNC lobby](https://crawl.nemelex.cards/).

## Watching and replaying games

- **Sarangbang (사랑방)** opens a game with the most spectators. While enabled, it starts a countdown to watch another game when you return to the lobby.
- **Play WTRec** opens a recording by URL. Submit an empty URL to play a random archived recording, or right-click the link to choose a local `.wtrec` file.
- **Live games** shows the running player count and includes games from the CNC test server. Select a player marked `(test)` to watch on the test server in a new tab.
- **CHZZK streams** lists live DCSS broadcasts with the channel, stream title, viewer count and time on air. Select a stream to watch it on CHZZK.

## Server and player information

- **Latency.** Click the millisecond reading beside the headline to measure again. Right-click it to toggle a live graph with the average, minimum and maximum latency.
- **Player records.** After signing in, click your name to open CNC Profiles or right-click it for the player menu. The adjacent archive links open your morgues, terminal recordings and RC files.
- **Tournaments.** The banner shows event links, local start and end times, countdowns and recent tournament notices. It also links to the CNC anniversary results.
- **Donations.** See progress toward the monthly goal, the monthly and all-time top five donors, the latest donation and the full donation history.
- **Server links.** Open the player archive, web terminal, mobile client or DWEM Module Manager (`Ctrl+F12`). The banner also includes SSH connection details, server status, rules, bug reporting, Discord support and links to SoundSupport and the translation module.

## Appearance

The banner uses the browser language. Use `?forceLang=ko` or `?forceLang=en` to override it. December adds a Christmas theme with falling snow, and April 1 has a Xobeh banner.

The headline opens the active theme’s 3D altar viewer. Nemelex uses the cards headline. Xom picks one of 15 bilingual Crazy Yiuf lines per page load and colours it with the Guardian palette. Maintainers select the theme in [themes/active.js](themes/active.js).
