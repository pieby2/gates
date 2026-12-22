// Scan committed trees without executing either revision. Send only compact findings to Jira.
const ts = require('typescript'),
  { execFileSync } = require('node:child_process');
function inspect(file, body) {
  const ast = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true);
  if (ast.parseDiagnostics.length) throw Error('Cannot parse ' + file);
  const checks = [],
    skips = [],
    cases = [];
  function visit(n, owner = '') {
    if (ts.isCallExpression(n)) {
      const fn = n.expression.getText(ast);
      if (/^(test|it|describe)(\.\w+)*$/.test(fn) || /^(xit|xtest)$/.test(fn)) {
        owner += '/' + (n.arguments[0]?.getText(ast) || '');
        if (/\.(skip|todo|only)\b|^x/.test(fn)) skips.push(owner);
        cases.push(owner);
      }
      if (/^assert(?:\.|$)|^expect\([\s\S]*\)\.(?:not\.)?\w+$/.test(fn)) {
        const expr = n.getText(ast);
        const arg = n.arguments[0];
        checks.push({
          owner,
          expr,
          line: ast.getLineAndCharacterOfPosition(n.getStart()).line + 1,
          limit:
            /\.toBeLessThan(?:OrEqual)?$/.test(fn) && arg && ts.isNumericLiteral(arg)
              ? Number(arg.text)
              : null,
        });
      }
    }
    if (
      ts.isBinaryExpression(n) &&
      [ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.LessThanToken].includes(n.operatorToken.kind) &&
      ts.isNumericLiteral(n.right)
    ) {
      checks.push({
        owner,
        expr: n.getText(ast),
        line: ast.getLineAndCharacterOfPosition(n.getStart()).line + 1,
        limit: Number(n.right.text),
      });
    }
    ts.forEachChild(n, (c) => visit(c, owner));
  }
  visit(ast);
  return { checks, skips, cases };
}
function removed(a, b) {
  const rest = b.slice();
  return a.filter((x) => {
    const i = rest.indexOf(x);
    if (i < 0) return true;
    rest.splice(i, 1);
    return false;
  });
}
function scan(file, old, now) {
  const a = inspect(file, old),
    b = inspect(file, now),
    out = [];
  const add = (kind, line = 1) => out.push({ file, kind, line });
  for (const _ of removed(b.skips, a.skips)) add('test-disabled');
  for (const _ of removed(a.cases, b.cases)) add('test-removed');
  const remaining = b.checks.slice();
  const unmatched = a.checks.filter((c) => {
    const i = remaining.findIndex((x) => x.owner === c.owner && x.expr === c.expr);
    if (i < 0) return true;
    remaining.splice(i, 1);
    return false;
  });
  for (const c of unmatched) {
    const i = remaining.findIndex((x) => x.owner === c.owner);
    const next = i < 0 ? null : remaining.splice(i, 1)[0];
    add(
      !next
        ? now.includes(c.expr)
          ? 'assertion-inactive'
          : 'assertion-removed'
        : c.limit !== null && next.limit !== null && next.limit > c.limit
          ? 'tolerance-widened'
          : 'assertion-changed',
      c.line,
    );
  }
  return out;
}
function run(baseRef, headRef = 'HEAD', mapFile = '.proofdrift.json') {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const sha = (r) => git('rev-parse', '--verify', '--end-of-options', r + '^{commit}').trim();
  const base = sha(baseRef),
    head = sha(headRef);
  const changed = git('diff', '--no-renames', '--name-only', '-z', base, head, '--')
    .split('\0')
    .filter(Boolean);
  const tree = (ref) => new Set(git('ls-tree', '-r', '--name-only', '-z', ref).split('\0'));
  const before = tree(base),
    after = tree(head);
  const read = (ref, path) => git('show', ref + ':' + path);
  // Load trusted base mapping so a change cannot silently remove a covered file.
  const { requirement, source, tests } = JSON.parse(read(base, mapFile));
  if (
    !Array.isArray(source) ||
    !Array.isArray(tests) ||
    ![...source, ...tests].every(
      (file) => typeof file === 'string' && file.length && !file.startsWith('/') && !file.includes('..'),
    ) ||
    !/^[A-Z][A-Z0-9_]*-\d+$/.test(requirement)
  )
    throw Error('Invalid base mapping. Use a Jira key and arrays of exact repository-relative paths.');
  const findings = [];
  for (const file of changed) {
    if (source.includes(file)) {
      const original = before.has(file) ? read(base, file).split('\n') : [];
      const updated = after.has(file) ? read(head, file).split('\n') : [];
      let offset = 0;
      while (offset < Math.min(original.length, updated.length) && original[offset] === updated[offset])
        offset++;
      findings.push({ file, kind: 'implementation-changed', line: offset + 1 });
    }
    if (tests.includes(file))
      findings.push(
        ...scan(file, before.has(file) ? read(base, file) : '', after.has(file) ? read(head, file) : ''),
      );
    if (file === mapFile) findings.push({ file, kind: 'mapping-changed', line: 1 });
  }
  return { requirement, base, head, findings };
}
if (require.main === module) {
  const args = process.argv.slice(2);
  if (!args.length) throw Error('Usage: node scripts/proofdrift.cjs BASE [HEAD] [mapping.json]');
  console.log(JSON.stringify(run(...args)));
}
module.exports = { scan, run };
