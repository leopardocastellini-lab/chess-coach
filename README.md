# Chess Coach

Learn from your finished chess games. For every position it shows what your opponent threatens, the best move and why, other good moves, and tempting moves that don't work. It works from a PGN file or from a screenshot of a board. Everything runs on your own device; games and screenshots are not sent anywhere.

**On a phone:** https://leopardocastellini-lab.github.io/chess-coach/

## On an iPhone
1. Open the address above in Safari, tap *Share*, then *Add to Home Screen*. It then opens like an app and works without internet.
2. Take a screenshot of the board. In the app, tap **Read a screenshot** and choose it. Or tap *Copy and Delete* on the screenshot, then **Paste a screenshot or game**.
3. Check the board against your screenshot, say whose turn it is and whether the game is over, then tap **Explain this position**.

It reads normal flat boards from chess.com and Lichess. 3D pieces don't work. Squares it isn't sure about are marked in orange.

## On a Windows PC
- **Double-click a `.pgn`** (after choosing Chess Coach once under *Open with*), or open **Chess Coach** from the Start menu and drop a file in.
- Start with **Moments to study**: your most expensive moves. Think first, then read.
- **Play it out** steps through a line on the board. Hover over a move to see its arrow. Drag a piece to try your own move and get a verdict.
- Arrow keys move through the game. Escape goes back to the game.

Games that aren't finished stay locked. Chess.com bans engine help in games against people until they end, daily games included. You can keep such a game for later. Games against bots are fine.

## Install, update, remove
Needs [Node.js](https://nodejs.org) and Edge or Chrome.

    powershell -ExecutionPolicy Bypass -File build.ps1      # makes ChessCoach.exe
    powershell -ExecutionPolicy Bypass -File install.ps1    # run again after any change
    powershell -ExecutionPolicy Bypass -File uninstall.ps1

## How it works
| File | Job |
|---|---|
| `launcher/ChessCoach.cs` | What Windows starts: runs the local server, hands over the file, opens the window |
| `server.js` | Serves the app to this PC only; stops by itself 5 minutes after the last window closes |
| `js/pgn.js` | Reads PGN files, including chess.com's analysis exports |
| `js/engine.js` | Talks to Stockfish |
| `js/rules.js` | Checkable facts: what can be taken, what a line wins |
| `js/analyse.js` | Runs the searches: threat, best moves, traps, whole-game check |
| `js/explain.js` | Turns the results into sentences. Each one must be checked on the board or shown by the engine's line |
| `js/scan-worker.js`, `js/net.js` | Finds the board in a screenshot and reads the pieces |
| `js/check.js` | The screen where you check and fix what was read |
| `js/main.js`, `js/board.js` | The main screen |
| `sw.js`, `tools/stamp.js` | The offline copy on phones, and its version number |

The threat comes from asking the engine: "if you passed, what would they play?"

After any change run `npm run stamp`, then `npm test`. The phone version is served by GitHub Pages from the `gh-pages` branch, which is a copy of `main`: `git push origin main main:gh-pages` updates both. `install.ps1` updates the PC version.

`npm test` checks positions with known answers, one screenshot, and that `sw.js` is up to date. `node tests/show.js game.pgn w` prints what the coach says about a game. `node tests/lint-games.js 30 *.pgn` looks for broken sentences. `node tests/danger.js game.pgn w` checks that pieces in danger are always named.

## Limits
- Explanations are only as good as the rules in `explain.js`. For quiet moves it says it found no simple reason.
- "With best play" lines come from a few seconds of search by the small Stockfish. That is far stronger than a person, but not perfect.

## Credits and licences
[Stockfish.js 19](https://github.com/nmrugg/stockfish.js) (GPL-3.0), [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause), [fenshot 0.1.6](https://github.com/scoriiu/fenshot) for reading boards (MIT, with parts from tensorflow_chessbot, MIT), and the *cburnett* piece set by Colin M.L. Burnett (GPLv2+), from [Lichess](https://github.com/lichess-org/lila). Because it includes Stockfish, the app as a whole is GPL-3.0 (see `LICENSE`). Stockfish's source is at the link above, version 19.0.1.
