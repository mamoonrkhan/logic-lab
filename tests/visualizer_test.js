#!/usr/bin/env node
// Differential tests for the visualizer's JavaScript CDCL engine.
//
// For random formulas: the JS engine must agree with the C++ solver, SAT models must
// satisfy the formula, every learned clause must be implied by the clauses before it
// (checked by reverse unit propagation), and every recorded frame must be internally
// consistent (each propagated literal is really forced by its reason clause).
//
// usage: node tests/visualizer_test.js [count] [path/to/logiclab]

'use strict';

const { spawnSync } = require('child_process');
const path = require('path');
const CDCL = require('../docs/visualizer/cdcl.js');

const count = Number(process.argv[2] || 400);
const solver = process.argv[3] || path.join(__dirname, '..', 'build', 'logiclab');
let failures = 0;

function fail(msg) {
  failures++;
  console.log(`  FAIL: ${msg}`);
}

function cppResult(formula) {
  const r = spawnSync(solver, ['--no-model', '-'], { input: CDCL.toDimacs(formula) });
  if (r.error) throw r.error;
  return { 10: 'SAT', 20: 'UNSAT' }[r.status] || `exit ${r.status}`;
}

function isRup(clauses, lemma) {
  const t = new Set(lemma.map((l) => -l));
  for (let changed = true; changed;) {
    changed = false;
    for (const c of clauses) {
      let free = 0, last = 0, sat = false;
      for (const l of c) {
        if (t.has(l)) { sat = true; break; }
        if (!t.has(-l)) { free++; last = l; }
      }
      if (sat) continue;
      if (free === 0) return true;
      if (free === 1) { t.add(last); changed = true; }
    }
  }
  return false;
}

function checkFrames(trace, tag) {
  for (const [i, f] of trace.frames.entries()) {
    const val = new Map(f.trail.map((t) => [Math.abs(t.lit), t.lit > 0]));
    const isFalse = (l) => val.has(Math.abs(l)) && val.get(Math.abs(l)) !== (l > 0);
    for (const t of f.trail) {
      if (t.reason < 0) continue;
      const c = trace.clauses[t.reason].lits;
      if (!c.includes(t.lit) || !c.every((l) => l === t.lit || isFalse(l))) {
        return fail(`${tag}: frame ${i} (${f.type}): ${t.lit} not forced by clause ${t.reason}`);
      }
    }
    if (f.type === 'conflict' && !trace.clauses[f.conflict].lits.every(isFalse)) {
      return fail(`${tag}: frame ${i}: conflict clause not falsified`);
    }
  }
}

let rngState = 12345;
const rnd = () => ((rngState = (rngState * 1103515245 + 12345) % 2147483648) / 2147483648);

const tally = { SAT: 0, UNSAT: 0 };
for (let i = 0; i < count && !failures; i++) {
  const n = 1 + Math.floor(rnd() * 14);
  const m = 1 + Math.floor(rnd() * n * 6);
  const formula = CDCL.random3Sat(n, m, 1 + Math.floor(rnd() * 1e9));
  const tag = `#${i} n=${n} m=${m}`;
  const trace = CDCL.solveTrace(formula);
  const expected = cppResult(formula);
  if (trace.result !== expected) { fail(`${tag}: js ${trace.result}, c++ ${expected}`); break; }
  tally[expected]++;
  if (trace.result === 'SAT') {
    const ok = formula.clauses.every((c) => c.some((l) => trace.model[Math.abs(l)] === (l > 0)));
    if (!ok) fail(`${tag}: model does not satisfy the formula`);
  }
  trace.clauses.forEach((c, k) => {
    if (c.learned && !isRup(trace.clauses.slice(0, k).map((x) => x.lits), c.lits)) {
      fail(`${tag}: learned clause ${k} is not implied`);
    }
  });
  checkFrames(trace, tag);
}
console.log(`visualizer engine: ${count} formulas, ${tally.SAT} SAT, ${tally.UNSAT} UNSAT`);

for (const ex of CDCL.EXAMPLES.filter((e) => e.make)) {
  const f = ex.make();
  const trace = CDCL.solveTrace(f);
  if (trace.result !== cppResult(f)) fail(`example ${ex.id}: ${trace.result}`);
  checkFrames(trace, `example ${ex.id}`);
}
// The beginner story (docs/visualizer/story.js) narrates the party run in words, so the run
// must keep exactly this shape. If the solver's heuristics change, update the story text too.
{
  const party = CDCL.party();
  const t = CDCL.solveTrace(party);
  const f = t.frames;
  const summary = f.map((x) => x.type === 'decide' || x.type === 'propagate' ? `${x.type}:${x.lit}${x.clauseIndex !== undefined ? '@' + x.clauseIndex : ''}` : x.type);
  const expected = ['start', 'decide:-1', 'propagate:2@0', 'propagate:4@1', 'decide:-3', 'propagate:6@2', 'propagate:5@3',
    'conflict', 'analyze', 'resolve', 'learn', 'backjump', 'propagate:-6@7', 'propagate:3@2', 'decide:5', 'sat'];
  if (JSON.stringify(summary) !== JSON.stringify(expected)) fail(`party run changed shape:\n  ${summary.join(' ')}`);
  if (f[7].conflict !== 4) fail('party: expected rule 5 to break');
  if (JSON.stringify([...f[10].clause].sort()) !== JSON.stringify([-4, -6])) fail(`party: expected to learn "Frank and Dave can't both come", got ${f[10].clause}`);
  if (f[11].to !== 1) fail('party: expected to jump back to level 1');
  const want = { 1: false, 2: true, 3: true, 4: true, 5: true, 6: false };
  if (JSON.stringify(f[15].model) !== JSON.stringify(want)) fail(`party: unexpected guest list ${JSON.stringify(f[15].model)}`);
}

// The logic calculator (docs/visualizer/logic.js), checked against brute-force truth tables.
{
  const L = require('../docs/visualizer/logic.js');
  const names = ['p', 'q', 'r', 's'];
  const ops = ['and', 'or', 'xor', 'imp', 'iff'];
  const randomTree = (depth) => {
    const roll = rnd();
    if (depth === 0 || roll < 0.25) return roll < 0.03 ? { op: 'const', value: rnd() < 0.5 } : { op: 'var', name: names[Math.floor(rnd() * names.length)] };
    if (roll < 0.4) return { op: 'not', a: randomTree(depth - 1) };
    return { op: ops[Math.floor(rnd() * ops.length)], a: randomTree(depth - 1), b: randomTree(depth - 1) };
  };
  const assignments = (vars) => [...Array(2 ** vars.length)].map((_, m) =>
    Object.fromEntries(vars.map((n, i) => [n, Boolean(m & (1 << i))])));
  const cnfHolds = (cnf, vars, env) => {  // is the CNF satisfiable once the named variables are fixed to env?
    const units = vars.map((n, i) => [env[n] ? i + 1 : -(i + 1)]);
    const clauses = cnf.clauses.concat(units);
    if (clauses.some((c) => c.length === 0)) return false;
    return CDCL.solveTrace({ numVars: cnf.numVars, clauses, names: {} }).result === 'SAT';
  };

  let checked = 0;
  for (let i = 0; i < 250 && !failures; i++) {
    const tree = randomTree(4);
    const vars = L.variables([tree]);
    const text = L.show(tree);
    // Printing and re-reading gives the same formula (compared by its truth table).
    const again = L.parse(text);
    // Both ways of making clauses agree with the formula on every assignment.
    const direct = L.toCNF(tree, vars), helpers = L.toCNF(tree, vars, { forceTseitin: true });
    let count = 0;
    for (const env of assignments(vars)) {
      const want = L.evaluate(tree, env);
      if (want) count++;
      if (L.evaluate(again, env) !== want) { fail(`logic: "${text}" doesn't read back the same`); break; }
      if (cnfHolds(direct, vars, env) !== want) { fail(`logic: CNF of "${text}" is wrong at ${JSON.stringify(env)}`); break; }
      if (cnfHolds(helpers, vars, env) !== want) { fail(`logic: Tseitin CNF of "${text}" is wrong at ${JSON.stringify(env)}`); break; }
    }
    // Solving, listing all solutions, and classifying agree with the truth table.
    if (vars.length) {
      const sols = L.allSolutions(tree, vars, 100).solutions;
      if (sols.length !== count || sols.some((e) => !L.evaluate(tree, e))) fail(`logic: wrong solutions for "${text}"`);
      if (L.solve(tree, vars).sat !== count > 0) fail(`logic: solve() wrong for "${text}"`);
      const kind = L.classify(tree, vars).kind;
      const want = count === 0 ? 'never' : count === 2 ** vars.length ? 'always' : 'sometimes';
      if (kind !== want) fail(`logic: "${text}" classified ${kind}, should be ${want}`);
    }
    // Equivalence against another random formula matches the truth tables.
    const other = randomTree(3);
    const both = L.variables([tree, other]);
    const same = assignments(both).every((env) => L.evaluate(tree, env) === L.evaluate(other, env));
    const eq = L.equivalent(tree, other);
    if (eq.same !== same) fail(`logic: equivalence of "${text}" and "${L.show(other)}" is wrong`);
    if (!eq.same && L.evaluate(tree, eq.example) === L.evaluate(other, eq.example)) fail('logic: counterexample does not differ');
    checked++;
  }

  // Famous laws, the party puzzle, and plain-words syntax.
  const law = (a, b) => L.equivalent(L.parse(a), L.parse(b)).same;
  const laws = [['not (p and q)', 'not p or not q', true], ['p -> q', 'not q -> not p', true], ['p -> q', 'q -> p', false],
    ['if p then q', '!p | q', true], ['p iff q', '(p -> q) & (q -> p)', true], ['p if and only if q', 'p <-> q', true],
    ['p xor q', 'not (p iff q)', true], ['p and (q or r)', 'p and q or p and r', true], ['p or q and r', '(p or q) and r', false]];
  for (const [a, b, want] of laws) if (law(a, b) !== want) fail(`logic: "${a}" vs "${b}" should be ${want ? 'equivalent' : 'different'}`);
  const party = L.parseRules('Alice or Bob\nif Bob then Dave\nCarol or Frank\nif Frank then Eve\nnot (Frank and Dave and Eve)\nnot (Alice and Carol)\nDave or Eve or Frank');
  const partyTree = L.all(party.map((x) => x.tree));
  if (L.allSolutions(partyTree, L.variables([partyTree])).solutions.length !== 3) fail('logic: the party should have 3 solutions');
  for (const bad of ['a and', '(a or b', 'a b', 'if a b', 'a % b', '']) {
    try { L.parseRules(bad); fail(`logic: "${bad}" should be rejected`); } catch (e) { if (!(e instanceof L.LogicError)) fail(`logic: "${bad}" threw ${e}`); }
  }
  console.log(`logic calculator: ${checked} random formulas checked against truth tables`);
}

console.log(failures ? `${failures} FAILURE(S)` : 'all visualizer tests passed');
process.exit(failures ? 1 : 0);
