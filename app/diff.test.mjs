import assert from 'node:assert/strict';
import { test } from 'node:test';
import { corresponding, diff, scrollPosition } from './diff.js';

test('line counts ignore platform endings but include empty lines and a final newline', () => {
  assert.deepEqual(diff('one\r\ntwo\r', 'one\ntwo\n'), { added: 0, removed: 0, chunks: [] });
  assert.equal(diff('\n', '').added, 1);
  assert.equal(diff('', 'a\n\n').removed, 2);
  assert.deepEqual(diff('a\n', 'a').chunks, [{ left: 0, right: 0, added: 1, removed: 1 }]);
});

test('bands and scroll positions follow the same matches on both sides', () => {
  const { chunks, added, removed } = diff('a\nx\ny\nb\nc\nd\ne\n', 'a\nb\nc\nz\nw\ne\n');
  assert.equal(added, 3);
  assert.equal(removed, 2);
  assert.deepEqual(chunks, [
    { left: 1, right: 1, added: 2, removed: 0 },
    { left: 5, right: 3, added: 1, removed: 2 },
  ]);
  assert.equal(corresponding(chunks, 0), 0);
  assert.equal(corresponding(chunks, 4.5), 2.5);
  assert.equal(corresponding(chunks, 1, true), 3);
  assert.equal(corresponding(chunks, 4, true), 5.5);
  assert.equal(corresponding(chunks, 6), 5);
});

test('a large insertion keeps matches after it and the same counts in reverse', () => {
  const block = 'new\n'.repeat(2000);
  const old = 'first\nlast\n', updated = 'first\n' + block + 'last\n';
  assert.deepEqual(diff(updated, old).chunks, [{ left: 1, right: 1, added: 2000, removed: 0 }]);
  assert.equal(diff(old, updated).removed, 2000);
  assert.equal(corresponding(diff(updated, old).chunks, 2001), 1);
});

test('repeated lines and distant edits keep a matching middle', () => {
  const middle = 'a\nb\n'.repeat(900);
  const result = diff('new\n' + middle + 'a\nx', middle + 'b\ny');
  assert.equal(result.added, 3);
  assert.equal(result.removed, 2);
  assert.equal(corresponding(result.chunks, 1000), 999);
});

test('scrolling preserves the position within wrapped lines across insertions and reflow', () => {
  function rows(...heights) {
    let top = 10;
    return heights.map(offsetHeight => {
      const offsetTop = top;
      top += offsetHeight;
      return { offsetTop, offsetHeight };
    });
  }
  const { chunks } = diff('a\nadded\nb\nc', 'a\nb\nc');
  const left = rows(40, 80, 120, 20), right = rows(40, 60, 20);
  assert.equal(scrollPosition(chunks, left, right, 100), 50);
  assert.equal(scrollPosition(chunks, left, right, 190), 80);
  assert.equal(scrollPosition(chunks, right, left, 80, true), 190);
  assert.equal(scrollPosition(chunks, rows(20, 40, 60, 20), right, 100), 80);
});
