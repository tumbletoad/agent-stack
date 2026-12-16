// Keep line terminators so adding a final newline changes the last line.
const lines = text => text.replace(/\r\n?/g, '\n').match(/[^\n]*\n|[^\n]+$/g) ?? [];

export function diff(left, right) {
  const x = lines(left), y = lines(right);
  let i = 0, j = 0, end = x.length, other = y.length;
  while (i < end && x[i] === y[j]) { i++; j++; }
  while (end > i && other > j && x[end - 1] === y[other - 1]) { end--; other--; }

  // Myers' shortest edit path. Each diagonal keeps only the furthest
  // match and its changes. Skip equal runs without building a line matrix.
  let path = { x: i, y: j };
  let frontier = [path];
  search: for (let d = 1; i < end || j < other; d++) {
    // Limit work on wholesale rewrites. The remaining middle is one change.
    if (d > 512 || i === end || j === other) {
      path = { x: end, y: other, previous: { x: i, y: j }, added: end - i, removed: other - j };
      break;
    }
    const next = [];
    for (let k = 0; k <= d; k++) {
      const down = frontier[k], across = frontier[k - 1];
      const add = !down || across && across.x >= down.x;
      const previous = add ? across : down;
      let a = previous.x + (add ? 1 : 0), b = previous.y + (add ? 0 : 1);
      const added = a - previous.x, removed = b - previous.y;
      while (a < end && b < other && x[a] === y[b]) { a++; b++; }
      path = { x: a, y: b, previous, added, removed };
      next.push(path);
      if (a === end && b === other) break search;
    }
    frontier = next;
  }

  const chunks = [];
  let added = 0, removed = 0;
  for (; path.previous; path = path.previous) {
    const { x: left, y: right } = path.previous;
    const last = chunks.at(-1);
    if (last && last.left === left + path.added && last.right === right + path.removed) {
      last.left = left;
      last.right = right;
      last.added += path.added;
      last.removed += path.removed;
    } else chunks.push({ left, right, added: path.added, removed: path.removed });
    added += path.added;
    removed += path.removed;
  }
  return { added, removed, chunks: chunks.reverse() };
}

// Anchor the other pane at the corresponding line, interpolating inside a rewrite.
export function corresponding(chunks, line, reverse = false) {
  let offset = 0;
  for (const { left, right, added, removed } of chunks) {
    const [from, to, n, m] = reverse ? [right, left, removed, added] : [left, right, added, removed];
    if (line < from) break;
    if (line < from + n) return to + (line - from) * m / n;
    offset = to + m - from - n;
  }
  return line + offset;
}

// Find the wrapped line at the viewport center without measuring the whole file.
export function scrollPosition(chunks, from, to, y, reverse = false) {
  let low = 0, high = from.length;
  while (low + 1 < high) {
    const i = (low + high) >> 1;
    if (from[i].offsetTop <= y) low = i;
    else high = i;
  }
  const line = low + (y - from[low].offsetTop) / from[low].offsetHeight;
  const target = corresponding(chunks, line, reverse);
  const i = Math.floor(target);
  if (i >= to.length) return to.at(-1).offsetTop + to.at(-1).offsetHeight;
  return to[i].offsetTop + (target - i) * to[i].offsetHeight;
}
