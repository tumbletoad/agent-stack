// Align equal lines with bounded lookahead so a large rewrite cannot stall the editor.
export function* diff(left, right) {
  const lines = text => text.replace(/\r\n?/g, '\n').split('\n');
  const x = lines(left), y = lines(right);
  let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (x[i] === y[j]) {
      const start = i;
      while (i < x.length && x[i] === y[j]) { i++; j++; }
      const text = x.slice(start, i).join('\n') + '\n';
      yield { left: text, right: text, changed: false };
      continue;
    }
    const start = i, other = j;
    while ((i < x.length || j < y.length) && x[i] !== y[j]) {
      let d = 1;
      while (d <= 200 && x[i + d] !== y[j] && y[j + d] !== x[i]) d++;
      if (d <= 200 && j < y.length && x[i + d] === y[j]) i += d;
      else if (d <= 200 && i < x.length && y[j + d] === x[i]) j += d;
      else { if (i < x.length) i++; if (j < y.length) j++; }
    }
    const n = Math.max(i - start, j - other);
    const block = list => list.join('\n') + '\n'.repeat(n - list.length + (list.length ? 1 : 0));
    yield { left: block(x.slice(start, i)), right: block(y.slice(other, j)), changed: true };
  }
}
