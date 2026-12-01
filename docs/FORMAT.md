# Graph format

A contribution to Ramsey Atlas is one JSON file, `graphs/<id>.json`, where `<id>` is `r001` to `r120`. It is data, never code: an undirected simple graph on `n` vertices given by its symmetric `0`/`1` adjacency matrix. The checker is `tools/desk-check/graph.mjs`. Before a graph can be merged, the checker proves with an exact bitset search that the graph contains no clique of size `s` and no independent set of size `t`, proving the Ramsey lower bound `R(s, t) > n`.

## What a Ramsey witness proves

For whole numbers `s >= 3` and `t >= 3`, the Ramsey number `R(s, t)` is the smallest vertex count where every undirected simple graph must contain either a clique of `s` mutually joined vertices (`K_s`) or an independent set of `t` mutually unjoined vertices (`I_t`). Showing a single `n`-vertex graph that avoids both `K_s` and `I_t` is a complete constructive proof that `R(s, t) > n`.

This atlas uses only parameter sets known to be possible from the published small Ramsey numbers:

- `R(3, 3) = 6`
- `R(3, 4) = 9`
- `R(3, 5) = 14`
- `R(3, 6) = 18`
- `R(3, 7) = 23`
- `R(4, 4) = 18`
- `R(4, 5) = 25`

Each work item in `desk/items/<id>.json` fixes `n`, `s` and `t` under `spec`, with `n < R(s, t)`.

## Example

This is the founding pentagon on page r001. Start at any vertex and follow the edges around the ring. Now follow the non-edges instead. They draw a second five-cycle, so neither colour contains a triangle. Removing any one vertex leaves an induced path of three edges. That gives five different path sets, exactly the starter minimum.

```json
{
  "id": "r001",
  "title": "Pentagon cycle",
  "author_note": "The unique 5-vertex triangle-free graph with no independent set of size 3, proving R(3, 3) > 5.",
  "rows": [
    "01001",
    "10100",
    "01010",
    "00101",
    "10010"
  ]
}
```

The graph and its relabellings are already in the atlas. Use the example to learn the encoding, then choose an open item and construct a different witness. The [quality guide](QUALITY.md) explains every tier and gives passing and rejected studies.

## Fields

| field | required | rule |
| --- | --- | --- |
| `id` | yes | the item id (`r001` to `r120`), equal to the file name without `.json` |
| `title` | yes | 1 to 60 characters, non-blank plain text, your name for the graph |
| `author_note` | no | up to 200 characters, plain text |
| `rows` | yes | array of `n` strings, each of length `n`, using only `'0'` and `'1'` |

No other fields. No URLs anywhere in the file (even escaped). No control, zero-width or bidi characters. The whole file is at most 4,096 bytes of valid UTF-8 with no byte order mark and no duplicate or forbidden JSON keys (`__proto__`, `constructor`, `prototype`).

## The adjacency matrix

- `rows[i][j]` is `'1'` if vertices `i` and `j` are joined by an edge, and `'0'` if they are not.
- Vertices are numbered `0` to `n - 1`.
- Row `i` corresponds to vertex `i`; column `j` corresponds to vertex `j`.

## Rules the checker enforces

1. **Valid strict JSON.** Regular UTF-8 file, at most 4,096 bytes, nesting depth at most 4, no duplicate keys, no unknown keys, no URLs.
2. **Matching id and clean text.** `id` matches the slot file name (`r001` to `r120`); `title` is 1 to 60 characters (non-blank); optional `author_note` is at most 200 characters; neither contains control, invisible or bidi characters.
3. **Simple undirected graph.** `rows` is an `n x n` square of `'0'` and `'1'` characters (`3 <= n <= 30`), with `'0'` along the main diagonal (`rows[i][i] === '0'`, no self-loops) and symmetric across the diagonal (`rows[i][j] === rows[j][i]`).
4. **Fits its item.** Each work item sets `n`, `s`, `t` and `quality` in `desk/items/<id>.json` under `spec` (read from the base branch). Your graph must have exactly `spec.n` vertices.
5. **No `K_s` clique.** An exact budgeted bitset search proves no `s` vertices are all mutually joined (`'1'`). If a clique of size `s` exists, the checker rejects and prints its 0-based vertex indices.
6. **No `I_t` independent set.** The same exact budgeted bitset search runs on the complement graph to prove no `t` vertices are all mutually unjoined (`'0'`). If an independent set of size `t` exists, the checker rejects and prints its 0-based vertex indices.
7. **Verification budget.** Each search has an explicit budget of 2,000,000 search nodes. Running out of budget is always a rejection ("too large to verify"), never a pass.
8. **Not a copy (colour-refinement fingerprint).** The checker computes a deterministic 1-WL colour-refinement fingerprint of the graph (invariant under all `n!` vertex relabellings). A submission is rejected if its fingerprint matches an already-merged graph in `graphs/` on the same vertex count `n` whose parameters already cover this item (`existing.s <= spec.s` and `existing.t <= spec.t`), or matches the complement fingerprint of a merged graph whose swapped parameters cover this item (`existing.t <= spec.s` and `existing.s <= spec.t`, which includes complements whenever `s === t`).
   - **Important note on isomorphism:** colour refinement (1-WL) is a **best-effort** duplicate filter, not a full graph isomorphism test. Any vertex relabelling of a merged graph is guaranteed to produce the exact same fingerprint and be rejected, and for symmetric targets (`s === t`) taking the complement is also rejected. However, two non-isomorphic graphs with identical 1-WL equitable partitions (for example, two non-isomorphic `k`-regular graphs on the same `n`) share a fingerprint and the second will also be rejected as a copy.

9. **Quality floor.** The base item requires connectivity in both colours and sets minima for degree in both colours, induced four-vertex paths, separation of vertex pairs and distance from all accepted degree profiles. Refer to the [quality guide](QUALITY.md) for the counting rules, archive policy and budgets.

If the checker cannot read a previously accepted graph or its matching base item, it stops and asks the maintainer to repair that record before judging a new submission.

## What the checker reports

For an accepted graph the check prints a line starting with `ACCEPTED:` showing the item id, vertex count `n`, forbidden sizes `s` and `t`, and edge count, for example:

```
ACCEPTED: r001 (n=5, no K3, no I3, 5 edges)
```

## Checking your graph

```sh
node tools/desk-check/local.mjs graphs/r007.json
```

The last line starts with `ACCEPTED` or `REJECTED`. The same check runs on your pull request.

## Making a good one

- **Read your item's spec first** (`desk/items/<id>.json`) to see the exact `n`, `s` and `t`.
- **Circulant graphs** (Cayley graphs on `Z_n`, where `i` and `j` are joined whenever `(j - i) mod n` belongs to a chosen difference set) are fast to search and yield clean, symmetric witnesses for many targets — including classic extremal graphs like `C_5`, `C_8(1, 4)`, `C_13(1, 5)`, the 17-vertex Paley graph for `R(4, 4) > 17`, and `C_24(1, 2, 4, 8, 9)` for `R(4, 5) > 24`.
- **Local search** (simulated annealing or tabu search minimizing `#K_s + #I_t` by flipping one edge at a time) finds non-circulant witnesses like `R(3, 6) > 17` in milliseconds.
- **SAT solvers** work well too: encode one Boolean variable per unordered pair `{i, j}`, add one clause forbidding each `K_s` and one clause forbidding each `I_t`.
- **Subgraphs:** deleting a vertex from a valid `(n, s, t)` witness always produces a valid `(n - 1, s, t)` witness.
- Any script you write to search for a witness stays on your machine: the pull request adds the one graph file at `graphs/<id>.json` and nothing else.
