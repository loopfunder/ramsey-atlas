// The graph list credits the commit that added each file as it exists now. A
// graph can be removed by the desk and later added again by someone else; the
// credit must follow the most recent addition, not the first one ever.
// The index builder also verifies every graph at build time and reports its
// Ramsey bound parameters and degree statistics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addedBy, authorFrom, buildGraphsIndex } from '../tools/registry/build-graphs-index.mjs';

const hasGit = spawnSync('git', ['--version']).status === 0;

function makeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'registry-git-'));
  const repo = join(root, 'repo');
  mkdirSync(join(repo, 'graphs'), { recursive: true });
  const git = (email, name, date, ...args) =>
    execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: repo,
      env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).toString();
  git('t@example.invalid', 't', '2026-01-01T00:00:00Z', 'init', '-q', '-b', 'main', '--template=');
  return { root, repo, git };
}

const ALICE = '11+alice@users.noreply.github.com';
const BOB = '22+bob@users.noreply.github.com';
const DESK = '363262555+loopfunder-desk[bot]@users.noreply.github.com';

test('buildGraphsIndex populates every required field and skips broken or invalid graphs without crashing', () => {
  const c5 = {
    id: 'r001',
    title: 'Pentagon cycle',
    author_note: 'Proves R(3, 3) > 5.',
    rows: ['01001', '10100', '01010', '00101', '10010'],
  };
  const g7 = {
    id: 'r004',
    title: 'Seven-vertex witness',
    rows: [
      '0100100',
      '1010010',
      '0101001',
      '0010100',
      '1001010',
      '0100101',
      '0010010',
    ],
  };
  const hasTriangle = {
    id: 'r005',
    title: 'Has triangle',
    rows: ['01101', '10100', '11010', '00101', '10010'],
  };

  const { index, skipped } = buildGraphsIndex([
    { file: 'r004.json', text: JSON.stringify(g7), spec: { n: 7, s: 3, t: 4 }, email: BOB, name: 'Bob', message: 'r004 (#2)' },
    { file: 'r001.json', text: JSON.stringify(c5), spec: { n: 5, s: 3, t: 3 }, email: ALICE, name: 'Alice', message: 'r001 (#1)' },
    { file: 'r005.json', text: JSON.stringify(hasTriangle), spec: { n: 5, s: 3, t: 3 }, email: ALICE, name: 'Alice', message: 'r005 (#3)' },
    { file: 'r006.json', text: '{not json', spec: { n: 5, s: 3, t: 3 }, email: ALICE, name: 'Alice', message: 'r006 (#4)' },
  ]);

  assert.equal(index.version, 1);
  assert.equal(index.generated_by, 'tools/registry/build-graphs-index.mjs');
  assert.equal(index.graphs.length, 2);
  assert.deepEqual(index.graphs[0], {
    id: 'r001',
    title: 'Pentagon cycle',
    author_note: 'Proves R(3, 3) > 5.',
    author: 'alice',
    n: 5,
    s: 3,
    t: 3,
    edges: 5,
    non_edges: 5,
    min_deg: 2,
    max_deg: 2,
    rows: c5.rows,
  });
  assert.deepEqual(index.graphs[1], {
    id: 'r004',
    title: 'Seven-vertex witness',
    author_note: '',
    author: 'bob',
    n: 7,
    s: 3,
    t: 4,
    edges: 9,
    non_edges: 12,
    min_deg: 2,
    max_deg: 3,
    rows: g7.rows,
  });
  assert.equal(skipped.length, 2);
  assert.deepEqual(skipped.map((s) => s.file).sort(), ['r005.json', 'r006.json']);
});

test('authorFrom honours Builder: ~name only from the desk App', () => {
  assert.equal(authorFrom({ email: DESK, name: 'loopfunder-desk[bot]', message: 'r004 (#1)\n\nBuilder: ~carol' }), '~carol');
  assert.equal(authorFrom({ email: ALICE, name: 'Alice', message: 'r004 (#1)\n\nBuilder: ~carol' }), 'alice');
});

test('real git: a graph removed by the desk and added again is credited to the newest adder', { skip: !hasGit && 'git not installed' }, () => {
  const { root, repo, git } = makeRepo();
  try {
    const commit = (email, name, date, msg) => (git(email, name, date, 'add', '-A'), git(email, name, date, 'commit', '-q', '-m', msg));
    writeFileSync(join(repo, 'graphs', 'r004.json'), '{"id":"r004","v":1}');
    commit(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'r004 (#1)');
    assert.equal(authorFrom(addedBy('r004.json', repo)), 'alice');

    rmSync(join(repo, 'graphs', 'r004.json'));
    commit(DESK, 'loopfunder-desk[bot]', '2026-03-01T00:00:00Z', 'Remove r004 (#2)');
    writeFileSync(join(repo, 'graphs', 'r004.json'), '{"id":"r004","v":2}');
    commit(BOB, 'Bob', '2026-01-15T00:00:00Z', 'r004 (#3)');
    assert.equal(authorFrom(addedBy('r004.json', repo)), 'bob');

    rmSync(join(repo, 'graphs', 'r004.json'));
    commit(DESK, 'loopfunder-desk[bot]', '2026-04-01T00:00:00Z', 'Remove r004 (#4)');
    writeFileSync(join(repo, 'graphs', 'r004.json'), '{"id":"r004","v":3}');
    commit(DESK, 'loopfunder-desk[bot]', '2026-05-01T00:00:00Z', 'r004 (#5)\n\nBuilder: ~carol');
    assert.equal(authorFrom(addedBy('r004.json', repo)), '~carol');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('real git: a graph never removed keeps its only adder, and a missing file gives no author', { skip: !hasGit && 'git not installed' }, () => {
  const { root, repo, git } = makeRepo();
  try {
    writeFileSync(join(repo, 'graphs', 'r004.json'), '{}');
    git(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'add', '-A');
    git(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'commit', '-q', '-m', 'r004 (#1)');
    writeFileSync(join(repo, 'graphs', 'r004.json'), '{"edited":true}');
    git(BOB, 'Bob', '2026-03-01T00:00:00Z', 'commit', '-q', '-am', 'edit r004');
    assert.equal(authorFrom(addedBy('r004.json', repo)), 'alice', 'an edit is not an addition');
    assert.deepEqual(addedBy('r099.json', repo), {});
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
