# Chess Coach

Learn from your finished chess games. For every position it shows what your opponent threatens, the best move and why, other good moves, and tempting moves that don't work. It works from your chess.com games, a PGN file or a screenshot of a board, and you can play the computer with the coach beside you. Everything runs on your own device; games and screenshots are not sent anywhere. It asks the internet for two things only: your list of finished games, from chess.com, by your name there; and, if you switch it on, an explanation from Claude.

**On a phone:** https://leopardocastellini-lab.github.io/chess-coach/

## Your chess.com games
Type your chess.com name once on the start screen. Every time you open the app it looks for new finished games; **See all** goes back month by month. It uses chess.com's public data, so there is no password. That data holds finished games only. It leaves out games against chess.com's bots: open those from a PGN file or a screenshot.

## Playing the computer
Eight levels, from one that keeps leaving pieces undefended to one that almost never goes wrong. With **Help me** on:
- After your move, the coach checks it. If it costs you something it can name, it stops you before the computer answers, and you can take it back. Moves you take back go into Practice.
- After the computer's move, it says when something is threatened, when you can win something, or when there is a checkmate, and lets you look for it. Hints come in two steps: which piece, then the move and why.
- The game is kept when you close the app. At the end, **Study this game** opens it like any other finished game.

## Explanations by Claude (optional)
Off until you set it up on the start screen, with your own API key from the [Claude Console](https://platform.claude.com/). A button in the coach then asks Claude to explain how everything in a position fits together. It costs about 2 cents each, paid to Anthropic, or 1 with the cheaper model. Finished explanations are kept, and there is a monthly limit in the app.
- **It works from facts only.** Claude gets a sheet with what the engine and the board already prove: every piece with its attackers and defenders, the threat, the good and bad moves and their lines. Afterwards, the pieces, moves, attacks and checkmates it names are compared with the board. An answer that doesn't fit is asked for once more, then dropped. The wording around the facts isn't checked.
- **What is sent:** the position and the findings. No names, no screenshots.
- **The key** stays in the browser of that device and goes only to Anthropic. Anyone who gets into the device could read it, so keep little credit on the account, with auto-reload off.
- **Without a key,** you can copy the same sheet and paste it into the Claude app.

## Learning from it
- **Checkmates:** when you can force checkmate in six moves or fewer, you can play it out on the board while the computer defends.
- **Guess first:** at your costly moves, and in positions from a screenshot, it first asks what they threaten and what you would play. Wrong answers get a reason and another try. The switch at the top of the coach turns this off.
- **Practice, your own mistakes:** costly moves are saved by themselves and come back as puzzles after 1, 3, 7, 21 and 60 days. A wrong answer brings one back the next day.
- **Practice, skills:** six short lessons in the order coaches teach them (piece safety, threats, checkmates, tactics, openings, endgames), each with about 300 puzzles at your level. A missed puzzle returns after two days.

Practice is kept in the browser of each device, so the PC and the phone don't share it. On an iPhone, add the app to the Home Screen: Safari can clear the data of websites you haven't opened for a while.

## On an iPhone
1. Open the address above in Safari, tap *Share*, then *Add to Home Screen*. It then opens like an app and works without internet.
2. Take a screenshot of the board. In the app, tap **Read a screenshot** and choose it. Or tap *Copy and Delete* on the screenshot, then **Paste a screenshot or game**.
3. If it read everything and can tell whose turn it is, the explanation opens straight away, with **Fix the position** at hand. Otherwise it asks you to check the board first.

To have it use your last screenshot by itself, tap **Set it up once** on the start screen. It walks you through a small shortcut in Apple's Shortcuts app, which opens the app with the picture after `#shot=`. That part of an address is never sent to a server.

It reads normal flat boards from chess.com and Lichess. 3D pieces don't work. Squares it isn't sure about are marked in orange.

## On a Windows PC
- **Double-click a `.pgn`** (after choosing Chess Coach once under *Open with*), or open **Chess Coach** from the Start menu and drop a file in.
- Start with **Moments to study**: your most expensive moves. Think first, then read.
- **Play it out** steps through a line on the board. Hover over a move to see its arrow. Drag a piece to try your own move and get a verdict.
- Arrow keys move through the game. Escape goes back to the game.

The app takes every game to be finished or against a bot, and doesn't ask. Chess.com bans engine help in games still being played against people, daily games included, so don't use it for those.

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
| `js/main.js`, `js/board.js`, `js/blocks.js` | The main screen, the board, and the blocks the text is made of |
| `js/chesscom.js`, `js/imports.js` | Gets your finished games from chess.com, and shows them |
| `js/opponent.js`, `js/play.js` | The computer's eight levels, and the game with the coach |
| `js/ai.js`, `js/ai-call.js`, `js/ai-screen.js` | The fact sheet for Claude and the check of its answer; the request and its cost; the settings |
| `js/practice.js`, `js/deck.js`, `js/skills.js` | Practice screens; when things come back and puzzle levels; lessons and sorting mistakes by skill |
| `data/puzzles.json`, `tools/puzzles.py` | The puzzles, and how they were picked |
| `sw.js`, `tools/stamp.js` | The offline copy on phones, and its version number |

The threat comes from asking the engine: "if you passed, what would they play?"

After any change run `npm run stamp`, then `npm test`. The phone version is served by GitHub Pages from the `gh-pages` branch, which is a copy of `main`: `git push origin main main:gh-pages` updates both. `install.ps1` updates the PC version.

The computer's weakness is made in `opponent.js`: Stockfish's own easiest setting is far too strong for a beginner. `node tests/levels.js 12 1 4` lets levels 1 to 4 play each other and shows that each beats the one below.

`npm test` checks positions with known answers, one screenshot, and that `sw.js` is up to date. `node tests/show.js game.pgn w` prints what the coach says about a game. `node tests/lint-games.js 30 *.pgn` looks for broken sentences. `node tests/danger.js game.pgn w` checks that pieces in danger are always named.

## Limits
- Explanations are only as good as the rules in `explain.js`. For quiet moves it says it found no simple reason.
- "With best play" lines come from a few seconds of search by the small Stockfish. That is far stronger than a person, but not perfect.

## Credits and licences
[Stockfish.js 19](https://github.com/nmrugg/stockfish.js) (GPL-3.0), [chess.js](https://github.com/jhlywa/chess.js) (BSD-2-Clause), [fenshot 0.1.6](https://github.com/scoriiu/fenshot) for reading boards (MIT, with parts from tensorflow_chessbot, MIT), puzzles from the [Lichess database](https://database.lichess.org/#puzzles) (CC0), and the *cburnett* piece set by Colin M.L. Burnett (GPLv2+), from [Lichess](https://github.com/lichess-org/lila). The optional explanations use [Anthropic's TypeScript library](https://github.com/anthropics/anthropic-sdk-typescript) 1.25.0 (Apache-2.0), packed into `vendor/anthropic/anthropic.js`. Because it includes Stockfish, the app as a whole is GPL-3.0 (see `LICENSE`). Stockfish's source is at the link above, version 19.0.1.
