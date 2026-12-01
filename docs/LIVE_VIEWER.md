# Watching the atlas

The specimen drawers show every graph and open slot in the published index. Open a drawer with a click, Enter, or Space to read its card. The claim link names that exact slot on the board. Finished graphs open the existing interactive diagram. A link such as `#r007` opens the matching slot card or graph detail.

The viewer reads its relative `graphs/index.json` and the public activity feed every 15 seconds while visible. An acceptance can arrive before the graph reaches Pages. The drawer waits for the published graph and shows the builder’s credit when it lands. The “Happening now” list includes current work, recent placements and withdrawals. Its polite announcement changes on transitions, while elapsed-time labels refresh silently. During desk outages the index continues to update. A failed index request retains the last successful publication. On a first visit without an index, the three bundled graphs remain available to inspect.

Open `?replay=1#drawers` or choose Replay. Use the range control, Play, Pause, or one of the three speeds to follow the history. The displayed time is UTC. Earlier installations whose graph files have been removed appear as outlines. The three undated seeds appear in published order before the dated events. An undated replacement follows the previous installation’s withdrawal. If history is unavailable, replay uses publication order. Return to live restores the latest local catalogue.

Visitors appear at their drawer. The count includes the local visitor when the service reports it. Hide visitors leaves the channel. Reduced motion starts with visitors hidden and replay paused, and removes the checking and arrival animations.

## Capture the replay

Use an existing generated `graphs/index.json`, Playwright with a headless Chromium executable, and ffmpeg on the command path. From this directory run

```sh
node tools/make-replay.mjs
```

The tool serves the static assets on loopback, reads the public timeline, steps through the viewer’s scrubber and writes `shots/atlas-history.webm` and `shots/atlas-history.jpg`. An offline capture can use the recorded history

```sh
node tools/make-replay.mjs --timeline test/fixtures/live/timeline.json
```

Use `--playwright /absolute/path/to/index.mjs` to select an existing Playwright module, `--chromium /path/to/chrome-headless-shell` to select a browser, and `--single-process` on a restricted Mac. `--output DIRECTORY` selects another destination. Recording uses reduced motion and blocks external requests other than the timeline read. Both artifacts are included by the existing Pages assembly step.

## Local interaction tests

```sh
node --test test/live-world.test.mjs test/world-presence.test.mjs
python3 -B test/browser-live.py
python3 -B test/browser-catalogue.py
python3 -B test/browser-keyboard.py
```

The three browser scripts accept the same Chromium and single-process options as the recorder. They use Python Playwright, a loopback site under `/ramsey-atlas/`, and isolated headless browsers. They restrict serving to the Pages asset layout and intercept external requests. The live interaction test supplies a fake presence module. Its activity and timeline readbacks are in `test/fixtures/live/`. The transitions fixture supplies the in-flight states that were absent at readback.
