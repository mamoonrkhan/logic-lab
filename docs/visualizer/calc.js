// The logic calculator page. The logic itself is in logic.js; this file is the page around it.
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

  const counted = new Set();
  function track(name) {
    if (counted.has(name) || !window.goatcounter || !window.goatcounter.count) return;
    counted.add(name);
    window.goatcounter.count({ path: name, title: name, event: true });
  }

  function show(id, html, isError) {
    const el = $(id);
    el.innerHTML = html;
    el.hidden = !html;
    el.classList.toggle('error', Boolean(isError));
    if (html) { el.classList.remove('changed'); void el.offsetWidth; el.classList.add('changed'); }
  }

  // Names with their values, coloured green for true and red for false.
  const chips = (env, names) => names.map((n) =>
    `<span class="lit ${env[n] ? 't' : 'f'}">${esc(n)} = ${env[n] ? 'T' : 'F'}</span>`).join(' ');
  const inWords = (env, names) => {
    const parts = names.map((n) => `${esc(n)} is ${env[n] ? 'true' : 'false'}`);
    return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  };

  // ---------------------------------------------------------------- 1. check your rules

  const EXAMPLES = {
    party: {
      note: 'The party puzzle from the main page. Each name means "this person comes".',
      text: `# The party puzzle: each name means "this person comes"
Alice or Bob
if Bob then Dave
Carol or Frank
if Frank then Eve
not (Frank and Dave and Eve)
not (Alice and Carol)
Dave or Eve or Frank`,
    },
    knights: {
      note: 'On an island, knights always tell the truth and knaves always lie. "A" means "A is a knight".',
      text: `# A says: "B is a knave."
A iff not B
# B says: "A and I are both knights."
B iff (A and B)`,
    },
    argument: {
      note: 'Is this argument valid? If the premises plus "the conclusion is false" are impossible, the argument is valid.',
      text: `# Premises
if rain then wet
if wet then slippery
rain
# ...and suppose the conclusion "slippery" is false:
not slippery`,
    },
    umbrella: {
      note: 'A small everyday example with more than one answer.',
      text: `if rain then umbrella
if umbrella then not sunglasses
rain or sunny
if sunny then sunglasses`,
    },
  };

  let last = null;  // the most recent successful check: { rules, tree, names }

  function check() {
    show('rules-error', '');
    for (const id of ['verdict', 'solutions', 'table', 'clauses']) show(id, '');
    $('more').hidden = true;
    try {
      const rules = Logic.parseRules($('rules').value);
      const tree = Logic.all(rules.map((r) => r.tree));
      const names = Logic.variables([tree]);
      const r = Logic.solve(tree, names);
      last = { rules, tree, names };

      let html = r.sat
        ? `<p><b class="good">Yes.</b> These rules can all be true at once, for example:</p><p class="chips">${chips(r.env, names)}</p>`
        : `<p><b class="bad">No.</b> No combination of values makes every rule true, so the rules contradict each other.
            ${$('example').value === 'argument' ? 'For this example that means the argument is valid: if the premises hold, the conclusion has to.' : ''}</p>`;
      if (names.length <= 16) {
        const count = Logic.countTrue(tree, names);
        const total = 2 ** names.length;
        html += `<p class="note">${plural(count, 'of the', 'of the')} ${plural(total, 'combination', 'combinations')} of
          ${plural(names.length, 'name', 'names')} ${count === 1 ? 'follows' : 'follow'} every rule.
          ${count === total ? 'That\'s all of them, so the rules are always true (a tautology).' : ''}</p>`;
      } else {
        const always = !Logic.solve({ op: 'not', a: tree }, names).sat;
        if (always) html += '<p class="note">They\'re true for every combination of values (a tautology).</p>';
      }
      show('verdict', html);
      $('more').hidden = false;
      $('show-table').disabled = names.length > 8;
      $('show-table').title = names.length > 8 ? 'Truth tables are shown for up to 8 names (256 rows).' : '';
      track('event: logic calculator checked rules');
    } catch (e) {
      if (!(e instanceof Logic.LogicError)) throw e;
      show('rules-error', esc(e.message), true);
    }
  }

  function listSolutions() {
    const { tree, names } = last;
    const { solutions, complete } = Logic.allSolutions(tree, names, 64);
    if (!solutions.length) { show('solutions', '<p>There are no solutions.</p>'); return; }
    show('solutions', `<p>${complete ? `${plural(solutions.length, 'solution', 'solutions')} in total.` : `The first ${solutions.length} solutions (there are more).`}
      <span class="note">Each one was found by solving, then adding a clause that rules out that answer, and solving again.</span></p>
      <div class="scroll"><table class="tt"><tr><th>#</th>${names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr>
      ${solutions.map((env, i) => `<tr><td class="note">${i + 1}</td>${names.map((n) => `<td class="${env[n] ? 't' : 'f'}">${env[n] ? '✓' : '✗'}</td>`).join('')}</tr>`).join('')}
      </table></div>`);
  }

  function truthTable() {
    const { rules, tree, names } = last;
    const ruleCols = rules.length <= 5 ? rules : [];
    const rows = [];
    const env = {};
    for (let mask = 0; mask < 2 ** names.length; mask++) {
      names.forEach((n, i) => { env[n] = Boolean(mask & (1 << (names.length - 1 - i))); });
      const all = Logic.evaluate(tree, env);
      rows.push(`<tr class="${all ? 'yes' : ''}">${names.map((n) => `<td>${env[n] ? 'T' : 'F'}</td>`).join('')}
        ${ruleCols.map((r) => `<td class="rule-col">${Logic.evaluate(r.tree, env) ? 'T' : 'F'}</td>`).join('')}
        <td class="${all ? 't' : 'f'}">${all ? '✓' : '✗'}</td></tr>`);
    }
    show('table', `<p class="note">Every combination of true (T) and false (F). Highlighted rows follow every rule.</p>
      <div class="scroll"><table class="tt"><tr>${names.map((n) => `<th>${esc(n)}</th>`).join('')}
      ${ruleCols.map((r) => `<th class="rule-col">${esc(Logic.show(r.tree))}</th>`).join('')}<th>all rules</th></tr>
      ${rows.join('')}</table></div>`);
  }

  function clauses() {
    const { tree, names } = last;
    const cnf = Logic.toCNF(tree, names);
    const label = (v) => (v <= names.length ? names[v - 1] : `h${v - names.length}`);
    const lit = (l) => `<span class="lit ${l > 0 ? 't' : 'f'}">${l < 0 ? '¬' : ''}${esc(label(Math.abs(l)))}</span>`;
    const dimacs = Logic.toDimacs(cnf, names);
    const fits = cnf.numVars <= 80 && cnf.clauses.length <= 400;
    const replay = `index.html#dimacs=${encodeURIComponent(dimacs)}`;
    show('clauses', `<p class="note">The solver needs rules in one shape: lists of options joined by "or", all of which
      must hold. That's called conjunctive normal form (CNF). These rules become ${plural(cnf.clauses.length, 'clause', 'clauses')}:</p>
      ${cnf.helpers ? `<p class="note">Writing these out directly would have made too many clauses, so it used
        ${plural(cnf.helpers, 'helper variable', 'helper variables')} (h1, h2, …), each standing for part of a rule.
        That's called Tseitin's method.</p>` : ''}
      <div class="clause-grid">${cnf.clauses.length
        ? cnf.clauses.map((c, i) => `<span class="cl"><span class="ctag">C${i + 1}</span>${c.length ? c.map(lit).join('<span class="or">∨</span>') : '<span class="lit f">empty: always false</span>'}</span>`).join('')
        : '<span class="note">No clauses at all: the rules are always true.</span>'}</div>
      <p>${fits ? `<a href="${replay}">Open these clauses in the step-by-step replay</a>`
        : '<span class="note">This is too big for the step-by-step replay (it handles up to 80 variables and 400 clauses).</span>'}</p>
      <details><summary>DIMACS text, for the command-line solver</summary><textarea readonly rows="8" spellcheck="false" aria-label="DIMACS text">${esc(dimacs)}</textarea></details>`);
  }

  // ---------------------------------------------------------------- 2. are these the same?

  const LAWS = {
    demorgan: ['not (p and q)', 'not p or not q', 'This is one of De Morgan\'s laws.'],
    demorgan2: ['not (p or q)', 'not p and not q', 'This is the other De Morgan\'s law.'],
    contrapositive: ['p -> q', 'not q -> not p', '"If p then q" is the same as its contrapositive, "if not q then not p".'],
    converse: ['p -> q', 'q -> p', 'This is the converse. "If it rains, the ground is wet" doesn\'t mean "if the ground is wet, it rained".'],
    implication: ['p -> q', 'not p or q', '"If p then q" only fails when p is true and q is false.'],
    distributive: ['p and (q or r)', '(p and q) or (p and r)', 'The distributive law, like a × (b + c) = a × b + a × c.'],
    double: ['not not p', 'p', 'Two nots cancel.'],
    xor: ['p xor q', '(p or q) and not (p and q)', '"Exclusive or": one or the other, but not both.'],
  };

  function compare() {
    show('same-out', '');
    try {
      const a = Logic.parse($('formula-a').value);
      const b = Logic.parse($('formula-b').value);
      const r = Logic.equivalent(a, b);
      const law = LAWS[$('law').value];
      const unchanged = law && $('formula-a').value.trim() === law[0] && $('formula-b').value.trim() === law[1];
      let html = r.same
        ? `<p><b class="good">Equivalent.</b> ${esc(Logic.show(a))} and ${esc(Logic.show(b))} are true in exactly the same
            situations, so either can replace the other.</p>`
        : `<p><b class="bad">Not equivalent.</b> They differ when ${inWords(r.example, r.names)}:
            ${esc(Logic.show(a))} is ${Logic.evaluate(a, r.example)}, but ${esc(Logic.show(b))} is
            ${Logic.evaluate(b, r.example)}.</p>`;
      if (unchanged) html += `<p class="note">${esc(law[2])}</p>`;
      if (r.names.length <= 4) {
        const env = {};
        const rows = [];
        for (let mask = 0; mask < 2 ** r.names.length; mask++) {
          r.names.forEach((n, i) => { env[n] = Boolean(mask & (1 << (r.names.length - 1 - i))); });
          const x = Logic.evaluate(a, env), y = Logic.evaluate(b, env);
          rows.push(`<tr class="${x !== y ? 'differ' : ''}">${r.names.map((n) => `<td>${env[n] ? 'T' : 'F'}</td>`).join('')}
            <td>${x ? 'T' : 'F'}</td><td>${y ? 'T' : 'F'}</td></tr>`);
        }
        html += `<div class="scroll"><table class="tt"><tr>${r.names.map((n) => `<th>${esc(n)}</th>`).join('')}
          <th>${esc(Logic.show(a))}</th><th>${esc(Logic.show(b))}</th></tr>${rows.join('')}</table></div>
          ${r.same ? '' : '<p class="note">Highlighted rows are where they disagree.</p>'}`;
      }
      show('same-out', html);
      track('event: logic calculator compared formulas');
    } catch (e) {
      if (!(e instanceof Logic.LogicError)) throw e;
      show('same-out', esc(e.message), true);
    }
  }

  // ---------------------------------------------------------------- the keypad calculator

  const lc = { history: [], caret: null };
  const lexpr = $('lc-expr');

  // Insert where the cursor was. Tapping a key doesn't focus the box, so phones keep the keypad visible.
  function insert(text) {
    const at = lc.caret === null ? lexpr.value.length : lc.caret;
    lexpr.value = lexpr.value.slice(0, at) + text + lexpr.value.slice(at);
    lc.caret = at + text.length;
  }
  const rememberCaret = () => { lc.caret = lexpr.selectionStart; };
  lexpr.addEventListener('keyup', rememberCaret);
  lexpr.addEventListener('click', rememberCaret);
  lexpr.addEventListener('input', () => { rememberCaret(); $('lc-answer').classList.add('stale'); });

  function evaluateFormula() {
    const src = lexpr.value.trim();
    if (!src) return;
    const answer = $('lc-answer');
    answer.classList.remove('stale', 'error');
    try {
      const tree = Logic.parse(src);
      const names = Logic.variables([tree]);
      let short, html;
      if (!names.length) {
        const v = Logic.evaluate(tree, {});
        short = String(v);
        answer.innerHTML = `= <span class="${v ? 'good' : 'bad'}">${v}</span>`;
        html = `<p class="note">Read as ${esc(Logic.show(tree))}.</p>`;
      } else if (names.length <= 5) {
        const rows = [];
        let count = 0;
        const env = {};
        for (let mask = 0; mask < 2 ** names.length; mask++) {
          names.forEach((n, i) => { env[n] = Boolean(mask & (1 << (names.length - 1 - i))); });
          const v = Logic.evaluate(tree, env);
          if (v) count++;
          rows.push(`<tr class="${v ? 'yes' : ''}">${names.map((n) => `<td>${env[n] ? 'T' : 'F'}</td>`).join('')}<td class="${v ? 't' : 'f'}">${v ? 'T' : 'F'}</td></tr>`);
        }
        const total = 2 ** names.length;
        short = count === total ? 'always true' : count === 0 ? 'never true' : `true in ${count} of ${total} cases`;
        answer.innerHTML = count === total ? '<span class="good">always true</span>'
          : count === 0 ? '<span class="bad">never true</span>' : `true in ${count} of ${total} cases`;
        html = `<p>${count === total ? 'True whatever the values, so it\'s a tautology.'
            : count === 0 ? 'False whatever the values, so it\'s a contradiction.'
            : `It depends on ${names.length === 1 ? esc(names[0]) : `${names.slice(0, -1).map(esc).join(', ')} and ${esc(names[names.length - 1])}`}. The highlighted rows are where it's true.`}
          <span class="note">Read as ${esc(Logic.show(tree))}.</span></p>
          <div class="scroll"><table class="tt"><tr>${names.map((n) => `<th>${esc(n)}</th>`).join('')}<th>${esc(Logic.show(tree))}</th></tr>${rows.join('')}</table></div>`;
      } else {
        const c = Logic.classify(tree, names);
        short = c.kind === 'always' ? 'always true' : c.kind === 'never' ? 'never true' : 'sometimes true';
        answer.textContent = short;
        html = `<p>${c.kind === 'sometimes'
          ? `It's true when ${names.map((n) => `${esc(n)} = ${c.whenTrue[n] ? 'T' : 'F'}`).join(', ')}, and false when ${names.map((n) => `${esc(n)} = ${c.whenFalse[n] ? 'T' : 'F'}`).join(', ')}.`
          : c.kind === 'always' ? 'True whatever the values (a tautology).' : 'False whatever the values (a contradiction).'}
          <span class="note">With ${names.length} variables the truth table would have ${2 ** names.length} rows, so the solver checked it instead.</span></p>`;
      }
      show('lc-result', html);
      lc.history.unshift({ src, short });
      lc.history = lc.history.slice(0, 12);
      $('lc-history').innerHTML = lc.history.map((h, i) =>
        `<li><button data-h="${i}" title="Use this formula again">${esc(h.src)} <span class="note">→</span> <b>${esc(h.short)}</b></button></li>`).join('');
      track('event: logic keypad used');
    } catch (e) {
      if (!(e instanceof Logic.LogicError)) throw e;
      answer.textContent = e.message;
      answer.classList.add('error');
      show('lc-result', '');
    }
  }

  $('lc-history').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-h]');
    if (!b) return;
    lexpr.value = lc.history[Number(b.dataset.h)].src;
    lc.caret = lexpr.value.length;
  });
  document.querySelectorAll('#logcalc button').forEach((b) => {
    b.addEventListener('mousedown', (e) => e.preventDefault());  // keep the cursor where it was
    b.addEventListener('click', () => {
      if (b.dataset.ins) insert(b.dataset.ins);
      else if (b.dataset.key === 'clear') { lexpr.value = ''; lc.caret = 0; $('lc-answer').textContent = ''; show('lc-result', ''); }
      else if (b.dataset.key === 'back') {
        const at = lc.caret === null ? lexpr.value.length : lc.caret;
        const before = lexpr.value.slice(0, at).replace(/(\s*(true|false)|\s*[^\s]\s*)$/, '');
        lexpr.value = before + lexpr.value.slice(at);
        lc.caret = before.length;
      } else if (b.dataset.key === 'equals') evaluateFormula();
    });
  });
  lexpr.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); evaluateFormula(); } });

  // ---------------------------------------------------------------- wiring

  // The rules box grows to fit what's in it, so nothing is hidden on a narrow screen.
  function fitRules() {
    const box = $('rules');
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight + 2}px`;
  }

  function loadExample() {
    const ex = EXAMPLES[$('example').value];
    $('rules').value = ex.text;
    fitRules();
    $('example-note').textContent = ex.note;
    check();
  }
  function loadLaw() {
    const law = LAWS[$('law').value];
    $('formula-a').value = law[0];
    $('formula-b').value = law[1];
    compare();
  }

  $('example').addEventListener('change', loadExample);
  $('check').addEventListener('click', check);
  $('show-solutions').addEventListener('click', listSolutions);
  $('show-table').addEventListener('click', truthTable);
  $('show-clauses').addEventListener('click', () => { clauses(); track('event: logic calculator showed clauses'); });
  $('law').addEventListener('change', loadLaw);
  $('compare').addEventListener('click', compare);
  for (const id of ['formula-a', 'formula-b']) {
    $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') compare(); });
  }
  $('rules').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) check(); });
  $('rules').addEventListener('input', fitRules);
  window.addEventListener('resize', fitRules);
  loadExample();
  loadLaw();
})();
