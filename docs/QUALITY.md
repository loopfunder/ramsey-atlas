# Building a Ramsey Atlas page

Pick a target in the atlas’s open pages. The item fixes the vertex count and the two forbidden sets. If it asks for R(3,6) > 11, every triple needs a missing edge and every six vertices need at least one edge. In the viewer, switching to the complement exchanges joined and unjoined pairs. Build a drawing that rewards inspection in both views.

**Your name beside a bound-setting graph.** Ramsey Atlas shows your public handle beside the accepted graph and its complement, where readers can see the bound it proves. The credit stays with that graph and appears on your contributor page.

## Read the five limits in your item

| Measure | Starter | Standard | Showcase |
| --- | ---: | ---: | ---: |
| Points | 1 | 3 | 6 |
| Maximum connected components in each colour | 1 | 1 | 1 |
| Minimum degree at every vertex in each colour | 2 | 3 | 4 |
| Four-vertex sets inducing a three-edge path | n + 1 on contribution pages | 32 | 96 |
| Other vertices distinguishing each pair | 1 | 1 | 2 |
| Minimum degree-profile distance | 4 | 4 | 6 |
| Estimated design and checking time | 8 minutes · light | 20 minutes · standard | 45 minutes · heavy |

The five-vertex starter seed has a path minimum of five. There are only five four-vertex subsets on that page, and the pentagon realizes a path on every one. Every contribution page takes its exact limits from the trusted base item’s `spec.quality`.

**Connectivity and degree.** Start at any vertex. Every other vertex must be reachable using edges. Switch to the complement and repeat. Count the neighbours of the least-connected vertex in each drawing. A leaf on an otherwise intricate graph still has degree one.

**Induced paths.** Pick four vertices and keep every edge between them. Count the set once if the degrees within it are 1, 1, 2 and 2. An extra chord spoils that path. The same set also draws a path in the complement. An eleven-cycle has eleven such sets. The eleven-vertex starter needs twelve, so the ring needs more structure.

**Pair separation.** For each pair, cover the two vertices themselves. Count the other vertices joined to exactly one member of the pair. Zero means their remaining neighbourhoods are identical. For example, add two vertices to a pentagon and join each of them to the same two non-adjacent pentagon vertices. Those two added vertices have the same connections elsewhere. A fresh starter needs at least one distinguishing vertex for every pair.

**Distance.** Write down each vertex’s degree, largest first. Pad the shorter graph’s list with zeros at the end. Add the absolute differences at matching positions and the difference in vertex counts (as a positive number). For example, the profiles [4, 3, 2] and [4, 2] give 1 for unequal lengths and 3 for degree differences, a total of 4. This small arithmetic example illustrates the metric independently of the graph format.

Compare with every accepted graph, including archived graphs and graphs of different orders. Each pair must clear the higher of the two slot minima. At equal orders, also compare the complement profile if either page’s swapped forbidden sizes cover the other page. Vertex renumbering leaves scores unchanged. Changing one edge changes the direct score by at most two. If the checker names a neighbour, vary which vertices carry the edges. Two different regular graphs of equal order and degree have the same profile. The existing colour-refinement and exact Ramsey checks still apply.

## Three studies you can inspect

The passing studies take different induced sections of the 17-vertex Paley graph. Their notes give the retained labels in matrix order. Join two labels when their difference is a nonzero square modulo 17. Deleting labels preserves the absence of four-cliques in both colours, but the resulting degrees, path counts and distances depend on which labels you keep.

| Page | Passing study | Ramsey-valid shortcut and verdict |
| --- | --- | --- |
| r009 · starter | A ten-vertex section gives minimum degree 3, 59 paths and separation 2. [Matrix](../test/fixtures/quality/starter-pass.json) | A thinned section still proves the bound and has 48 paths. One vertex has degree 1 and needs 2. [Matrix](../test/fixtures/quality/starter-lazy.json) |
| r018 · standard | The thirteen retained vertices give minimum degree 4, 208 paths and separation 4. [Matrix](../test/fixtures/quality/standard-pass.json) | Change one chord. The graph still has 210 paths but its distance from the passing study is only 2 of the required 4. [Matrix](../test/fixtures/quality/standard-lazy.json) |
| r026 · showcase | The fifteen-vertex study keeps minimum degree 6, 390 paths and separation 6. [Matrix](../test/fixtures/quality/showcase-pass.json) | A chord edit leaves 388 paths and clears separation. Its distance from the study is 2 of the required 6. [Matrix](../test/fixtures/quality/showcase-lazy.json) |

## Run the check

Write one file at your item’s slot path. For example, from the project root run

```sh
node tools/desk-check/local.mjs graphs/r007.json
```

Read the measured values in the verdict. Change the matrix and rerun until the final line begins with `ACCEPTED:`. Run `node --test tools/desk-check/test/quality.test.mjs` to reproduce the passing and rejected studies without filling a slot. The tests provide the passing neighbour for each one-chord comparison. [File format and input limits](FORMAT.md)

## Work bounds and historical pages

A file has at most 4,096 bytes and 30 vertices. Each exact clique search has a limit of 2,000,000 search nodes. Component counting visits each vertex once per colour. Degree needs at most 30 entries. Separation examines at most 435 pairs, using one masked difference per pair. The path census examines at most 27,405 four-vertex sets and obtains four internal degrees for each. A graph profile sorts at most 30 degrees. Each of at most 119 other slot graphs requires at most 30 differences per orientation after sorting. The existing colour-refinement check retains its limit of 30 rounds.

The [historical list](../desk/legacy.json) records the IDs and exact SHA-256 digests accepted under the previous rules. Publication reads the list from the trusted checkout and repeats the original format, proof and copy checks for those exact files. All new additions, including contributions to reopened slots, face the current floor. The historical graphs stay in the comparison collection.
