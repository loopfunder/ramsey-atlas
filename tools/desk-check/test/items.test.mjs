// The desk files in this repository must load into the desk server as-is:
// same field names and limits as the server's work_items table, plus a
// well-formed Ramsey spec (with n < R(s, t)) for every item and valid words.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject, matchSlot, isSafePath, ITEM_ID_RE } from '../lib/common.mjs';
import { KNOWN_RAMSEY } from '../lib/ramsey.mjs';
import { buildAllItems } from '../make-items.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ITEM_KEYS = ['item_id', 'title', 'brief', 'acceptance', 'slot_path', 'check_kind', 'points', 'depends_on', 'spec', 'detail'].sort();
const SPEC_KEYS = ['n', 's', 't', 'quality'].sort();
const WORDS_KEYS = ['slug', 'title', 'summary', 'item_one', 'item_many', 'built_one', 'built_many', 'whole_name', 'site_label'].sort();
const WORD_RE = /^[A-Za-z0-9 -]+$/;

const project = loadProject(join(ROOT, 'desk', 'project.json'));
const words = JSON.parse(readFileSync(join(ROOT, 'desk', 'words.json'), 'utf8'));
const itemsDir = join(ROOT, 'desk', 'items');
const items = readdirSync(itemsDir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => ({ file: f, item: JSON.parse(readFileSync(join(itemsDir, f), 'utf8')) }));

test('project.json is valid and protects the checker and generated graph index', () => {
  assert.equal(project.slug, 'ramsey-atlas');
  for (const p of ['tools/**', '.github/**', 'desk/**', 'package.json', 'graphs/index.json', 'LICENSE-GRAPHS']) {
    assert.ok(project.protected.includes(p), p);
  }
});

test('desk/words.json matches required schema and character limits', () => {
  assert.deepEqual(Object.keys(words).sort(), WORDS_KEYS);
  assert.equal(words.slug, 'ramsey-atlas');
  for (const key of ['title', 'item_one', 'item_many', 'built_one', 'built_many', 'whole_name']) {
    assert.match(words[key], WORD_RE, key);
    assert.ok(words[key].length >= 1 && words[key].length <= 30, key);
  }
  assert.match(words.site_label, WORD_RE);
  assert.ok(words.site_label.length >= 1 && words.site_label.length <= 40);
  assert.ok(typeof words.summary === 'string' && words.summary.length > 20 && words.summary.length <= 400);
});

test('there are all 33 item files (r001 to r033) matching make-items.mjs', () => {
  assert.equal(items.length, 33);
  const expected = buildAllItems();
  assert.equal(expected.length, 33);
  for (let n = 1; n <= 33; n++) {
    const id = `r${String(n).padStart(3, '0')}`;
    const entry = items.find((i) => i.file === `${id}.json`);
    assert.ok(entry, `missing ${id}.json`);
    assert.deepEqual(entry.item, expected[n - 1], `drift in ${id}.json`);
  }
});

for (const { file, item } of items) {
  test(`item ${file} matches the desk server's fields, limits and published Ramsey spec`, () => {
    assert.deepEqual(Object.keys(item).sort(), ITEM_KEYS);
    assert.match(item.item_id, ITEM_ID_RE);
    assert.equal(`${item.item_id}.json`, file);
    assert.ok(typeof item.title === 'string' && item.title.length >= 1 && item.title.length <= 120);
    assert.ok(typeof item.brief === 'string' && item.brief.length >= 1 && item.brief.length <= 12000);
    assert.ok(typeof item.acceptance === 'string' && item.acceptance.length >= 1 && item.acceptance.length <= 8000);
    assert.equal(isSafePath(item.slot_path), null);
    assert.ok(!item.slot_path.includes('\\'));
    const slot = matchSlot(project, item.slot_path);
    assert.ok(slot, `slot_path ${item.slot_path} is not inside a slot`);
    assert.equal(slot.itemId, item.item_id, 'the item id must be the one derived from its slot path');
    assert.ok(['auto', 'creator'].includes(item.check_kind));
    assert.ok(Number.isInteger(item.points) && item.points >= 1 && item.points <= 200);
    assert.ok(Array.isArray(item.depends_on));
    for (const dep of item.depends_on) {
      assert.ok(items.some((o) => o.item.item_id === dep), `unknown dependency ${dep}`);
      assert.notEqual(dep, item.item_id);
    }

    const { detail } = item;
    assert.deepEqual(Object.keys(detail).sort(), ['effort', 'needs', 'preview', 'summary', 'tier']);
    assert.ok(['starter', 'standard', 'showcase'].includes(detail.tier));
    assert.ok(typeof detail.summary === 'string' && detail.summary.length >= 20 && detail.summary.length <= 600);
    assert.equal(detail.preview, `thumbs/slot-${item.item_id}.svg`);
    assert.deepEqual(Object.keys(detail.effort).sort(), ['minutes', 'model', 'why']);
    assert.ok(Number.isInteger(detail.effort.minutes) && detail.effort.minutes >= 1 && detail.effort.minutes <= 600);
    assert.ok(['light', 'standard', 'heavy'].includes(detail.effort.model));
    assert.ok(detail.effort.why.length > 0 && detail.effort.why.length <= 200);
    assert.ok(Array.isArray(detail.needs) && detail.needs.length >= 1 && detail.needs.length <= 8);
    for (const need of detail.needs) {
      assert.ok(typeof need === 'string' && need.length > 0 && need.length <= 120);
      assert.ok(item.brief.includes(need) && item.acceptance.includes(need));
    }
    assert.deepEqual(Object.keys(item.spec.quality).sort(), ['maxComponents', 'minDegree', 'minDistance', 'minPaths', 'minSeparation']);
    for (const limit of Object.values(item.spec.quality)) assert.ok(Number.isInteger(limit) && limit > 0);

    // Validate item.spec against published small Ramsey numbers
    assert.ok(item.spec && typeof item.spec === 'object' && !Array.isArray(item.spec));
    assert.deepEqual(Object.keys(item.spec).sort(), SPEC_KEYS);
    const { n, s, t } = item.spec;
    const floors = {
      starter: [1, 2, n === 5 ? 5 : n + 1, 1, 4],
      standard: [3, 3, 32, 1, 4],
      showcase: [6, 4, 96, 2, 6],
    };
    const { maxComponents, minDegree, minPaths, minSeparation, minDistance } = item.spec.quality;
    assert.equal(maxComponents, 1);
    assert.deepEqual([item.points, minDegree, minPaths, minSeparation, minDistance], floors[detail.tier]);
    assert.ok(Number.isInteger(n) && Number.isInteger(s) && Number.isInteger(t));
    const bound = KNOWN_RAMSEY[`${s},${t}`];
    assert.ok(bound !== undefined, `${file}: (${s}, ${t}) must be in published Ramsey table`);
    assert.ok(n >= Math.max(s, t) && n < bound, `${file}: n=${n} must satisfy max(s,t) <= n < R(${s},${t})=${bound}`);
  });
}

test('open items r004 to r033 form three tiers of ten (1, 3, 6 points) with monotonic difficulty', () => {
  const byId = new Map(items.map((i) => [i.item.item_id, i.item]));
  const tiers = [
    [4, 13, 1, /^A warm-up:/],
    [14, 23, 3, /^Closer to the bound:/],
    [24, 33, 6, /^At the Ramsey edge:/],
  ];
  for (const [start, end, points, titleRe] of tiers) {
    for (let num = start; num <= end; num++) {
      const id = `r${String(num).padStart(3, '0')}`;
      const item = byId.get(id);
      assert.ok(item, `missing ${id}`);
      assert.equal(item.points, points, id);
      assert.match(item.title, titleRe, id);
      assert.equal(item.check_kind, 'auto', id);
      assert.deepEqual(item.depends_on, [], id);
      assert.equal(item.slot_path, `graphs/${id}.json`, id);
      assert.ok(item.brief.includes(`node tools/desk-check/local.mjs graphs/${id}.json`), `${id}: brief includes exact check command`);
      assert.ok(item.brief.includes('docs/FORMAT.md'), `${id}: brief points to docs/FORMAT.md`);
      assert.ok(item.acceptance.includes('ACCEPTED'), `${id}: acceptance mentions ACCEPTED`);
    }
  }
  // Within every (s, t) family across open items, higher n must never be worth fewer points.
  const open = items.filter((i) => Number(i.item.item_id.slice(1)) >= 4).map((i) => i.item);
  for (const a of open) {
    for (const b of open) {
      if (a.spec.s === b.spec.s && a.spec.t === b.spec.t && a.spec.n < b.spec.n) {
        assert.ok(a.points <= b.points, `${a.item_id} (n=${a.spec.n}, ${a.points}pts) vs ${b.item_id} (n=${b.spec.n}, ${b.points}pts)`);
      }
    }
  }
});

test('slot paths and (n, s, t) specs are unique across all 33 items', () => {
  const paths = items.map((i) => i.item.slot_path);
  assert.equal(new Set(paths).size, paths.length);
  const triples = items.map((i) => `${i.item.spec.n},${i.item.spec.s},${i.item.spec.t}`);
  assert.equal(new Set(triples).size, triples.length);
});
