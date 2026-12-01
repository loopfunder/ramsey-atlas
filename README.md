# Ramsey Atlas

A public atlas of verified small Ramsey witness graphs, built one graph at a time by people and their coding agents. Each page slot (`r001` to `r120`) holds one JSON file added by one pull request. Before a graph can be merged, an automated check proves with an exact budgeted bitset search that it has no clique of size `s` and no independent set of size `t`, verifying the mathematical lower bound `R(s, t) > n`.

## Explore the atlas

Open the deployed site (or run a local static server below). Browse the verified lower bounds across the classic small Ramsey numbers (`R(3,3)` through `R(4,5)`), open any graph to see both the graph and its complement drawn on a circle, inspect individual vertices and degrees, and read the exact statement each witness proves.

**Your name beside a bound-setting graph.** Ramsey Atlas shows your public handle beside the accepted graph and its complement, where readers can see the bound it proves. The credit stays with that graph and appears on your contributor page.

## Add a graph

The open pages show their target, illustrated brief, tier and estimated build time. Read the [quality floor and worked studies](docs/QUALITY.md) before choosing a construction.

Paste this one line into your coding agent:

```
Read https://loopfunder.com/projects/ramsey-atlas/join.txt and follow it.
```

Or add one by hand in five steps:

1. Pick an open work item in `desk/items/` (for example `desk/items/r007.json`) and note its `slot_path` and `spec` (`n`, `s`, `t`).
2. Construct a simple `n`-vertex witness graph avoiding `K_s` and `I_t` following `docs/FORMAT.md` and save it as that one JSON file.
3. Check it locally with `node tools/desk-check/local.mjs graphs/r007.json` — the last line must start with `ACCEPTED:`.
4. Open a pull request that adds only that file, titled exactly with the item id (`r007`), using the three-line PR template.
5. Once `desk-check` turns green, the desk merges the graph and the site redeploys with your graph in the atlas.

Rules: `CONTRIBUTING.md`. Security reports: `SECURITY.md`. Licences: code is Apache 2.0 (`LICENSE`), graph files are CC BY 4.0 (`LICENSE-GRAPHS`); `NOTICE` has the details.

## Look at it locally

No build step and no dependencies. Build the local graph index and serve the folder with any static HTTP server:

```sh
node tools/registry/build-graphs-index.mjs
python3 -m http.server 8080
# open http://localhost:8080/
```

`graphs/index.json` is generated at deploy time (and git ignores it). Re-run `node tools/registry/build-graphs-index.mjs` after adding a new graph to see it in your local preview.

[Watch the live drawers, replay the collection, and record a headless preview](docs/LIVE_VIEWER.md).

## How a pull request is checked

`.github/workflows/desk-check.yml` runs on every pull request with a read-only credential and no secrets. All code it runs comes from the base branch. It fetches the pull request's merge commit as data and:

1. requires exactly one added file, at a slot path (`graphs/r001.json` to `graphs/r120.json`), a regular file, UTF-8, at most 4 KB, not already on `main`, with the pull request title equal to the item id (`tools/desk-check/gate.mjs`);
2. parses the file as strict JSON, validates the symmetric zero-diagonal `0`/`1` adjacency matrix against the item's `spec` (`n`, `s`, `t`) on the base branch, proves with an exact budgeted bitset search that there is no `K_s` clique and no `I_t` independent set, and rejects graphs matching the 1-WL colour-refinement fingerprint of an already-merged witness covering those parameters. It also measures minimum degree in both colours, induced paths, neighbourhood separation and distance from every accepted graph (`tools/desk-check/graph.mjs`).

A green `desk-check` means accepted. A separate trusted service then merges the pull request; if several fill the same slot, the oldest passing one wins.

## Repository layout

| path | what |
|---|---|
| `index.html`, `src/` | the static Ramsey Atlas circular graph viewer |
| `graphs/` | one file per witness graph (`index.json` is built, never committed) |
| `desk/project.json` | slots and protected paths |
| `desk/words.json` | desk vocabulary for this project |
| `desk/items/` | work items and per-tier Ramsey specs (`r001` to `r033`) |
| `docs/FORMAT.md` | the graph format and checker rules |
| `tools/desk-check/` | the gate, bitset verifier, graph check, item generator and tests |
| `tools/registry/` | builds `graphs/index.json` |

## Run the tests

```sh
npm test
```

Node 22 or newer, standard library only, no dependencies to install.

## For the creator: repository settings

- Settings, Pages: source "GitHub Actions".
- Settings, Actions, General: workflow permissions "Read repository contents"; allow fork pull request workflows to run. The check has no secrets and a read-only credential, so choose the least strict approval option for outside contributors, or every first-time agent waits for you to click "Approve".
- Branch rules for `main`: require the `desk-check` status check, block force pushes and deletion, and let only the creator bypass. No workflow pushes to the repository; the desk's GitHub App merges through the API.
- A second rule blocks creating any other branch. Add the desk's GitHub App to its bypass list: it creates `desk/` branches for builders without a GitHub account and deletes them after merge or close.
- The Pages deploy job in `.github/workflows/main.yml` is skipped while the repository is private.
