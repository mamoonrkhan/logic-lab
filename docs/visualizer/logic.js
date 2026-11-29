// Propositional logic for the logic calculator: read formulas written in plain words or symbols,
// evaluate them, and turn them into clauses (CNF) for the SAT solver in cdcl.js.
// No page code here, so tests/visualizer_test.js can run it under Node.
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- reading formulas

  // Each operator can be written several ways: plain words, ASCII, or logic symbols.
  const SYMBOLS = [
    ['<->', 'IFF'], ['<=>', 'IFF'], ['↔', 'IFF'], ['⇔', 'IFF'],
    ['->', 'IMP'], ['=>', 'IMP'], ['→', 'IMP'], ['⇒', 'IMP'],
    ['&&', 'AND'], ['&', 'AND'], ['∧', 'AND'],
    ['||', 'OR'], ['|', 'OR'], ['∨', 'OR'],
    ['^', 'XOR'], ['⊕', 'XOR'],
    ['!', 'NOT'], ['~', 'NOT'], ['¬', 'NOT'],
    ['(', '('], [')', ')'],
  ];
  const WORDS = { and: 'AND', or: 'OR', not: 'NOT', if: 'IF', then: 'THEN', iff: 'IFF', implies: 'IMP', xor: 'XOR', true: 'TRUE', false: 'FALSE' };
  const SHOW = { AND: '"and"', OR: '"or"', NOT: '"not"', IF: '"if"', THEN: '"then"', IFF: '"iff"', IMP: '"implies"', XOR: '"xor"', '(': '"("', ')': '")"', END: 'the end of the line' };

  class LogicError extends Error {}

  function tokenize(src) {
    const text = src.replace(/\bif\s+and\s+only\s+if\b/gi, ' iff ');
    const toks = [];
    let i = 0;
    while (i < text.length) {
      if (/\s/.test(text[i])) { i++; continue; }
      const sym = SYMBOLS.find(([s]) => text.startsWith(s, i));
      if (sym) { toks.push({ t: sym[1] }); i += sym[0].length; continue; }
      const w = /^[A-Za-z_][A-Za-z0-9_']*/.exec(text.slice(i));
      if (w) {
        const kw = WORDS[w[0].toLowerCase()];
        toks.push(kw ? { t: kw } : { t: 'VAR', v: w[0] });
        i += w[0].length;
        continue;
      }
      throw new LogicError(`I don't understand "${text[i]}". Use names, and/or/not/if...then, or symbols like & | ! ->.`);
    }
    toks.push({ t: 'END' });
    return toks;
  }

  // Precedence, loosest first: iff, implies (and if...then), or/xor, and, not.
  function parse(src) {
    const toks = tokenize(src);
    let k = 0;
    const peek = () => toks[k].t;
    const next = () => toks[k++];
    const expect = (t) => {
      if (peek() !== t) throw new LogicError(`Expected ${SHOW[t]} but found ${describe(toks[k])}.`);
      return next();
    };
    const describe = (tok) => (tok.t === 'VAR' ? `"${tok.v}"` : SHOW[tok.t] || tok.t);

    function iff() {
      let a = imp();
      while (peek() === 'IFF') { next(); a = { op: 'iff', a, b: imp() }; }
      return a;
    }
    function imp() {
      if (peek() === 'IF') {
        next();
        const a = iff();
        expect('THEN');
        return { op: 'imp', a, b: imp() };
      }
      const a = or();
      if (peek() === 'IMP') { next(); return { op: 'imp', a, b: imp() }; }
      return a;
    }
    function or() {
      let a = and();
      while (peek() === 'OR' || peek() === 'XOR') {
        const op = next().t === 'OR' ? 'or' : 'xor';
        a = { op, a, b: and() };
      }
      return a;
    }
    function and() {
      let a = not();
      while (peek() === 'AND') { next(); a = { op: 'and', a, b: not() }; }
      return a;
    }
    function not() {
      if (peek() === 'NOT') { next(); return { op: 'not', a: not() }; }
      return atom();
    }
    function atom() {
      const tok = next();
      if (tok.t === 'VAR') return { op: 'var', name: tok.v };
      if (tok.t === 'TRUE') return { op: 'const', value: true };
      if (tok.t === 'FALSE') return { op: 'const', value: false };
      if (tok.t === '(') { const e = iff(); expect(')'); return e; }
      throw new LogicError(`Expected a name or "(" but found ${describe(tok)}.`);
    }

    const tree = iff();
    if (peek() !== 'END') throw new LogicError(`Didn't expect ${describe(toks[k])} there. Is an "and" or "or" missing?`);
    return tree;
  }

  // Several rules, one per line, all of which must hold. Lines starting with # are comments.
  function parseRules(text) {
    const rules = [];
    text.split('\n').forEach((line, i) => {
      const src = line.replace(/(#|\/\/).*$/, '').trim();
      if (!src) return;
      try {
        rules.push({ src, tree: parse(src) });
      } catch (e) {
        if (e instanceof LogicError) throw new LogicError(`Line ${i + 1}: ${e.message}`);
        throw e;
      }
    });
    if (!rules.length) throw new LogicError('Write at least one rule.');
    return rules;
  }

  const all = (trees) => trees.reduce((acc, t) => (acc ? { op: 'and', a: acc, b: t } : t), null);

  function variables(trees) {
    const seen = [];
    const walk = (t) => {
      if (t.op === 'var') { if (!seen.includes(t.name)) seen.push(t.name); return; }
      if (t.a) walk(t.a);
      if (t.b) walk(t.b);
    };
    trees.forEach(walk);
    return seen;
  }

  function evaluate(t, env) {
    switch (t.op) {
      case 'var': return env[t.name];
      case 'const': return t.value;
      case 'not': return !evaluate(t.a, env);
      case 'and': return evaluate(t.a, env) && evaluate(t.b, env);
      case 'or': return evaluate(t.a, env) || evaluate(t.b, env);
      case 'xor': return evaluate(t.a, env) !== evaluate(t.b, env);
      case 'imp': return !evaluate(t.a, env) || evaluate(t.b, env);
      case 'iff': return evaluate(t.a, env) === evaluate(t.b, env);
      default: throw new Error(`unknown op ${t.op}`);
    }
  }

  // Writes a formula back out with symbols. Mixed operators always get brackets, even where
  // precedence would make them optional, because (p ∧ q) ∨ r is easier to read than p ∧ q ∨ r.
  const SYM = { iff: '↔', imp: '→', or: '∨', xor: '⊕', and: '∧' };
  function show(t, parentOp = null) {
    if (t.op === 'var') return t.name;
    if (t.op === 'const') return t.value ? 'true' : 'false';
    if (t.op === 'not') return `¬${show(t.a, 'not')}`;
    const s = `${show(t.a, t.op)} ${SYM[t.op]} ${show(t.b, t.op)}`;
    const bare = parentOp === null || (parentOp === t.op && !['imp', 'iff', 'xor'].includes(t.op));
    return bare ? s : `(${s})`;
  }

  // ---------------------------------------------------------------- clauses (CNF)

  // Push every "not" down to the variables, and replace →, ↔ and ⊕ with and/or/not.
  // Constants are simplified away, so the result has only and, or and literals (or a constant).
  function nnf(t, neg = false) {
    const lit = (name, negated) => ({ op: 'lit', name, neg: negated });
    const AND = (a, b) => simplify({ op: 'and', a, b });
    const OR = (a, b) => simplify({ op: 'or', a, b });
    switch (t.op) {
      case 'var': return lit(t.name, neg);
      case 'const': return { op: 'const', value: t.value !== neg };
      case 'not': return nnf(t.a, !neg);
      case 'and': return neg ? OR(nnf(t.a, true), nnf(t.b, true)) : AND(nnf(t.a), nnf(t.b));
      case 'or': return neg ? AND(nnf(t.a, true), nnf(t.b, true)) : OR(nnf(t.a), nnf(t.b));
      case 'imp': return neg ? AND(nnf(t.a), nnf(t.b, true)) : OR(nnf(t.a, true), nnf(t.b));
      case 'iff': case 'xor': {
        const same = (t.op === 'iff') !== neg;  // does the result say "a and b agree"?
        return same
          ? OR(AND(nnf(t.a), nnf(t.b)), AND(nnf(t.a, true), nnf(t.b, true)))
          : OR(AND(nnf(t.a), nnf(t.b, true)), AND(nnf(t.a, true), nnf(t.b)));
      }
      default: throw new Error(`unknown op ${t.op}`);
    }
  }

  function simplify(t) {
    const { a, b } = t;
    if (a.op === 'const' || b.op === 'const') {
      const [c, other] = a.op === 'const' ? [a, b] : [b, a];
      if (t.op === 'and') return c.value ? other : c;
      return c.value ? c : other;
    }
    return t;
  }

  const MAX_CLAUSES = 2000;

  // Clauses are arrays of signed variable numbers, like DIMACS. Returns
  // { numVars, clauses, names, helpers } where helpers counts extra variables added by Tseitin.
  // (`forceTseitin` is for the tests, so both methods get checked on small formulas.)
  function toCNF(tree, names, { forceTseitin = false } = {}) {
    const index = new Map(names.map((n, i) => [n, i + 1]));
    const f = nnf(tree);
    if (f.op === 'const') return { numVars: names.length, clauses: f.value ? [] : [[]], helpers: 0 };
    if (forceTseitin) return tseitin(f, index, names.length);
    try {
      return { numVars: names.length, clauses: distribute(f, index), helpers: 0 };
    } catch (e) {
      if (!(e instanceof TooBig)) throw e;
      return tseitin(f, index, names.length);
    }
  }

  class TooBig extends Error {}

  // The textbook method: (a ∧ b) ∨ c becomes (a ∨ c) ∧ (b ∨ c). It can blow up exponentially,
  // so it gives up past MAX_CLAUSES and the caller switches to Tseitin's method.
  function distribute(t, index) {
    if (t.op === 'lit') return [[t.neg ? -index.get(t.name) : index.get(t.name)]];
    const A = distribute(t.a, index), B = distribute(t.b, index);
    let out;
    if (t.op === 'and') {
      out = A.concat(B);
    } else {
      if (A.length * B.length > MAX_CLAUSES) throw new TooBig();
      out = [];
      for (const x of A) for (const y of B) out.push([...x, ...y]);
    }
    return tidy(out);
  }

  // Drop repeated literals, clauses that are always true (contain x and ¬x), and repeated clauses.
  function tidy(clauses) {
    const seen = new Set();
    const out = [];
    for (const c of clauses) {
      const lits = [...new Set(c)].sort((x, y) => Math.abs(x) - Math.abs(y) || x - y);
      if (lits.some((l) => lits.includes(-l))) continue;
      const key = lits.join(' ');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(lits);
    }
    return out;
  }

  // Tseitin's method: give each and/or a helper variable that's equivalent to it. The clause count
  // grows only linearly, and the helpers are fully determined by the original variables.
  function tseitin(f, index, numOriginal) {
    let next = numOriginal;
    const clauses = [];
    const walk = (t) => {
      if (t.op === 'lit') return t.neg ? -index.get(t.name) : index.get(t.name);
      const a = walk(t.a), b = walk(t.b);
      const h = ++next;
      if (t.op === 'and') clauses.push([-h, a], [-h, b], [h, -a, -b]);
      else clauses.push([-h, a, b], [h, -a], [h, -b]);
      return h;
    };
    clauses.push([walk(f)]);
    return { numVars: next, clauses: tidy(clauses), helpers: next - numOriginal };
  }

  // DIMACS text with "c var" lines, which the step-by-step replay understands.
  function toDimacs(cnf, names) {
    const lines = ['c made by the logic-lab logic calculator'];
    names.forEach((n, i) => lines.push(`c var ${i + 1} ${n}`));
    for (let v = names.length + 1; v <= cnf.numVars; v++) lines.push(`c var ${v} h${v - names.length}`);
    lines.push(`p cnf ${cnf.numVars} ${cnf.clauses.length}`);
    for (const c of cnf.clauses) lines.push(`${c.join(' ')} 0`);
    return lines.join('\n') + '\n';
  }

  // ---------------------------------------------------------------- solving

  const CDCL = typeof module !== 'undefined' && module.exports ? require('./cdcl.js') : root.CDCL;

  // Is there an assignment that makes `tree` true? Uses the same CDCL solver as the replay.
  function solve(tree, names, extraClauses = []) {
    const cnf = toCNF(tree, names);
    const clauses = cnf.clauses.concat(extraClauses);
    if (clauses.some((c) => c.length === 0)) return { sat: false, cnf };
    const run = CDCL.solveTrace({ numVars: cnf.numVars, clauses, names: {} }, { maxFrames: 60000 });
    if (run.result === 'LIMIT') throw new LogicError('That\'s too big for this page to solve. Try the command-line solver.');
    if (run.result !== 'SAT') return { sat: false, cnf };
    const env = {};
    names.forEach((n, i) => { env[n] = Boolean(run.model[i + 1]); });
    return { sat: true, env, cnf };
  }

  // Every assignment of the named variables that makes `tree` true, up to `limit`. After each
  // answer, add a clause that rules out exactly that answer, and ask again.
  function allSolutions(tree, names, limit = 64) {
    const found = [];
    const block = [];
    for (;;) {
      const r = solve(tree, names, block);
      if (!r.sat) return { solutions: found, complete: true };
      if (found.length === limit) return { solutions: found, complete: false };
      found.push(r.env);
      block.push(names.map((n, i) => (r.env[n] ? -(i + 1) : i + 1)));
    }
  }

  // Always true, never true, or sometimes, with an example of each case that exists.
  function classify(tree, names) {
    const yes = solve(tree, names);
    const no = solve({ op: 'not', a: tree }, names);
    return { kind: !yes.sat ? 'never' : !no.sat ? 'always' : 'sometimes', whenTrue: yes.env, whenFalse: no.env };
  }

  // Two formulas are equivalent when "they disagree" is impossible.
  function equivalent(a, b) {
    const names = variables([a, b]);
    const r = solve({ op: 'not', a: { op: 'iff', a, b } }, names);
    return r.sat ? { same: false, example: r.env, names } : { same: true, names };
  }

  function countTrue(tree, names) {
    let count = 0;
    const env = {};
    for (let mask = 0; mask < 2 ** names.length; mask++) {
      names.forEach((n, i) => { env[n] = Boolean(mask & (1 << (names.length - 1 - i))); });
      if (evaluate(tree, env)) count++;
    }
    return count;
  }

  const api = { LogicError, parse, parseRules, all, variables, evaluate, show, nnf, toCNF, toDimacs, MAX_CLAUSES,
    solve, allSolutions, classify, equivalent, countTrue };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof self !== 'undefined' ? self : this);
