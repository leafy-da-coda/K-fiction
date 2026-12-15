/* K-fics co-editing: three-way text merge + small diff helpers. Plain ES5 so the Kobo browser can run it.
 *
 *   KficsMerge.merge3(base, mine, theirs) -> { segments, clean, text }
 *     base   = the text you both started from, mine = your version, theirs = the other person's version.
 *     Edits to different paragraphs (lines) merge automatically. Two edits inside the same paragraph are
 *     merged word by word when they touch different words. Anything left is a real conflict.
 *     segments = [{ text }, { conflict: { base, mine, theirs } }, ...]   (arrays of lines)
 *   KficsMerge.build(segments, choices) -> text   choices[i] = "mine" | "theirs" | "both" for the i-th conflict
 *   KficsMerge.range(a, b)  -> { start, removed, inserted }   smallest edit turning a into b
 *   KficsMerge.mapIndex(pos, range) -> where an index in `a` lands in `b` (caret/selection preservation)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.KficsMerge = factory();
}(this, function () {
  "use strict";
  var SMALL_CELLS = 250000;   /* below this, a plain LCS table is simplest */
  var MAX_EDITS = 2500;       /* above this many differing lines, stop matching and treat the region as rewritten */

  /* Myers' O(ND) diff: pairs [indexInA, indexInB] of lines that stay the same, or null if the texts differ too much. */
  function myers(a, b) {
    var n = a.length, m = b.length, max = Math.min(n + m, MAX_EDITS), off = max + 1, v = [], trace = [], d, k, x, y, i, out, prevK, prevX, prevY, t;
    for (i = 0; i < 2 * max + 3; i++) v.push(0);
    for (d = 0; d <= max; d++) {
      trace.push(v.slice());
      for (k = -d; k <= d; k += 2) {
        if (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) x = v[off + k + 1]; else x = v[off + k - 1] + 1;
        y = x - k;
        while (x < n && y < m && a[x] === b[y]) { x++; y++; }
        v[off + k] = x;
        if (x >= n && y >= m) {
          out = []; x = n; y = m;
          for (t = trace.length - 1; t >= 0; t--) {
            v = trace[t]; k = x - y;
            if (k === -t || (k !== t && v[off + k - 1] < v[off + k + 1])) prevK = k + 1; else prevK = k - 1;
            prevX = v[off + prevK]; prevY = prevX - prevK;
            while (x > prevX && y > prevY) { out.push([x - 1, y - 1]); x--; y--; }
            x = prevX; y = prevY;
          }
          out.reverse();
          return out;
        }
      }
    }
    return null;
  }

  /* Indexes of `a` that line up with indexes of `b`: [[ai, bi], ...] in increasing order. */
  function matches(a, b) {
    var out = [], n = a.length, m = b.length, lo = 0, hiA = n, hiB = m, i, j, rows, cols, table, row, mid, ma, mb;
    while (lo < n && lo < m && a[lo] === b[lo]) { out.push([lo, lo]); lo++; }
    while (hiA > lo && hiB > lo && a[hiA - 1] === b[hiB - 1]) { hiA--; hiB--; }
    rows = hiA - lo; cols = hiB - lo;
    if (rows > 0 && cols > 0) {
      if (rows * cols <= SMALL_CELLS) {
        table = [];
        for (i = 0; i <= rows; i++) { row = []; for (j = 0; j <= cols; j++) row.push(0); table.push(row); }
        for (i = rows - 1; i >= 0; i--) for (j = cols - 1; j >= 0; j--) {
          table[i][j] = a[lo + i] === b[lo + j] ? table[i + 1][j + 1] + 1 : (table[i + 1][j] >= table[i][j + 1] ? table[i + 1][j] : table[i][j + 1]);
        }
        i = 0; j = 0;
        while (i < rows && j < cols) {
          if (a[lo + i] === b[lo + j]) { out.push([lo + i, lo + j]); i++; j++; }
          else if (table[i + 1][j] >= table[i][j + 1]) i++;
          else j++;
        }
      } else {
        ma = a.slice(lo, hiA); mb = b.slice(lo, hiB);
        mid = myers(ma, mb);
        if (mid) for (i = 0; i < mid.length; i++) out.push([lo + mid[i][0], lo + mid[i][1]]);
      }
    }
    for (i = 0; i < n - hiA; i++) out.push([hiA + i, hiB + i]);
    return out;
  }

  function same(x, y) { return x.length === y.length && x.join("\u0000") === y.join("\u0000"); }

  /* The stretches where `side` differs from `base`: { bs, be } is the base range replaced by side[ss, se). */
  function hunks(base, side) {
    var pairs = matches(base, side), out = [], pb = 0, ps = 0, i, nb, ns;
    for (i = 0; i <= pairs.length; i++) {
      nb = i < pairs.length ? pairs[i][0] : base.length; ns = i < pairs.length ? pairs[i][1] : side.length;
      if (nb > pb || ns > ps) out.push({ bs: pb, be: nb, ss: ps, se: ns });
      pb = nb + 1; ps = ns + 1;
    }
    return out;
  }

  /* The lines `side` has for base[gs, ge): the base, with this side's own hunks applied. */
  function versionOf(base, side, group, gs, ge) {
    var out = [], cur = gs, i, h;
    for (i = 0; i < group.length; i++) { h = group[i]; out = out.concat(base.slice(cur, h.bs), side.slice(h.ss, h.se)); cur = h.be; }
    return out.concat(base.slice(cur, ge));
  }

  /* Three-way merge of line arrays. Edits only conflict when they touch the same lines (or insert at the same spot). */
  function diff3(base, mine, theirs) {
    var ha = hunks(base, mine), ht = hunks(base, theirs), ia = 0, it = 0, chunks = [], ok = [], cursor = 0;
    var first, gs, ge, gA, gT, lastInsertAt, h, took, mv, tv;
    function flush() { if (ok.length) { chunks.push({ ok: ok }); ok = []; } }
    while (ia < ha.length || it < ht.length) {
      if (it >= ht.length || (ia < ha.length && ha[ia].bs <= ht[it].bs)) { first = ha[ia++]; gA = [first]; gT = []; }
      else { first = ht[it++]; gT = [first]; gA = []; }
      gs = first.bs; ge = first.be; lastInsertAt = first.bs === first.be ? first.bs : -1;
      do {
        took = false;
        if (ia < ha.length) {
          h = ha[ia];
          if (h.bs < ge || (h.bs === ge && h.be === h.bs && lastInsertAt === ge)) { gA.push(h); ia++; ge = Math.max(ge, h.be); lastInsertAt = h.bs === h.be ? h.bs : -1; took = true; }
        }
        if (it < ht.length) {
          h = ht[it];
          if (h.bs < ge || (h.bs === ge && h.be === h.bs && lastInsertAt === ge)) { gT.push(h); it++; ge = Math.max(ge, h.be); lastInsertAt = h.bs === h.be ? h.bs : -1; took = true; }
        }
      } while (took);
      ok = ok.concat(base.slice(cursor, gs));
      mv = gA.length ? versionOf(base, mine, gA, gs, ge) : null;
      tv = gT.length ? versionOf(base, theirs, gT, gs, ge) : null;
      if (mv && !tv) ok = ok.concat(mv);
      else if (tv && !mv) ok = ok.concat(tv);
      else if (same(mv, tv)) ok = ok.concat(mv);
      else { flush(); chunks.push({ conflict: { base: base.slice(gs, ge), mine: mv, theirs: tv } }); }
      cursor = ge;
    }
    ok = ok.concat(base.slice(cursor));
    flush();
    return chunks;
  }

  function words(line) { return line.length ? line.split(/(\s+)/).filter(function (s) { return s !== ""; }) : []; }

  /* Two people edited the same paragraph: merge word by word if they touched different words. */
  function mergeWithinLine(base, mine, theirs) {
    var chunks = diff3(words(base), words(mine), words(theirs)), i, out = [];
    for (i = 0; i < chunks.length; i++) { if (chunks[i].conflict) return null; out = out.concat(chunks[i].ok); }
    return out.join("");
  }

  function merge3(base, mine, theirs) {
    base = String(base == null ? "" : base); mine = String(mine == null ? "" : mine); theirs = String(theirs == null ? "" : theirs);
    var segments = [], clean = true, text = [], chunks, i, c, merged;
    if (mine === theirs) return { segments: [{ text: mine.split("\n") }], clean: true, text: mine };
    if (mine === base) return { segments: [{ text: theirs.split("\n") }], clean: true, text: theirs };
    if (theirs === base) return { segments: [{ text: mine.split("\n") }], clean: true, text: mine };
    chunks = diff3(base.split("\n"), mine.split("\n"), theirs.split("\n"));
    for (i = 0; i < chunks.length; i++) {
      c = chunks[i];
      if (c.ok) { segments.push({ text: c.ok }); text = text.concat(c.ok); continue; }
      merged = (c.conflict.base.length === 1 && c.conflict.mine.length === 1 && c.conflict.theirs.length === 1)
        ? mergeWithinLine(c.conflict.base[0], c.conflict.mine[0], c.conflict.theirs[0]) : null;
      if (merged !== null) { segments.push({ text: [merged] }); text.push(merged); }
      else { clean = false; segments.push(c); text = text.concat(c.conflict.mine); }   /* default view of a conflict = your version */
    }
    return { segments: segments, clean: clean, text: text.join("\n") };
  }

  function build(segments, choices) {
    var out = [], n = 0, i, s, pick;
    for (i = 0; i < segments.length; i++) {
      s = segments[i];
      if (s.text) { out = out.concat(s.text); continue; }
      pick = choices && choices[n] ? choices[n] : "mine"; n++;
      if (pick === "theirs") out = out.concat(s.conflict.theirs);
      else if (pick === "both") out = out.concat(s.conflict.mine, s.conflict.theirs);
      else out = out.concat(s.conflict.mine);
    }
    return out.join("\n");
  }

  function range(a, b) {
    a = String(a); b = String(b);
    var start = 0, endA = a.length, endB = b.length;
    while (start < endA && start < endB && a.charAt(start) === b.charAt(start)) start++;
    while (endA > start && endB > start && a.charAt(endA - 1) === b.charAt(endB - 1)) { endA--; endB--; }
    return { start: start, removed: endA - start, inserted: b.slice(start, endB) };
  }

  function mapIndex(pos, r) {
    if (pos <= r.start) return pos;
    if (pos >= r.start + r.removed) return pos - r.removed + r.inserted.length;
    return r.start + r.inserted.length;   /* the caret was inside replaced text: put it after the new text */
  }

  return { merge3: merge3, build: build, range: range, mapIndex: mapIndex, diff3: diff3 };
}));
