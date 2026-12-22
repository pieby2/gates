import { Replay, Review, Inbox } from './Review';
import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke, router, view } from '@forge/bridge';
import { diffWordsWithSpace } from 'diff';
import { simulate, sources, sourceId } from '../src/impact';
import { timeline, nextActions, releaseInsights } from '../src/releaseInsights';
import './style.css';

async function call(name, data = {}) {
  const response = await invoke(name, data);
  if (!response?.ok) throw Error(response?.error || 'Request failed. Please retry.');
  return response.data;
}
const tabs = [
  'Dependencies',
  'Evidence timeline',
  'Requirement diff',
  'Risk heatmap',
  'Evidence review',
  'Inbox',
];
const signed = (r) => (r.gates.qaSignOff.passed ? 'Signed' : r.sealInvalidated ? 'Invalidated' : 'Pending');
function Graph({ matrix, selectRow, active }) {
  const keys = sources(matrix),
    [source, set] = useState(keys[0]),
    [preview, show] = useState(false),
    [all, expand] = useState(false);
  if (!source) return <p>Link a requirement to explore its impact.</p>;
  const sim = simulate(matrix, source),
    paths = all ? matrix.rows : matrix.rows.filter((r) => sim.affected.some((a) => a.key === r.issueKey));
  return (
    <>
      <div className="tools">
        <label>
          Requirement{' '}
          <select
            value={source}
            onChange={(e) => {
              set(e.target.value);
              show(false);
            }}
          >
            {keys.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <button className="primary" onClick={() => show(!preview)}>
          {preview ? 'Clear simulation' : 'Simulate revision'}
        </button>
        <button onClick={() => expand(!all)}>{all ? 'Affected only' : 'Show all changes'}</button>
      </div>
      {preview && (
        <div className="warn" role="status">
          <b>
            Preview · {sim.decision} · {Math.round(sim.current)}% → {sim.projected}%
          </b>
          <p>
            {sim.affected.length} affected · {sim.retestCount} {sim.retestCount === 1 ? 'test' : 'tests'} to
            renew · {sim.approvalsLost} {sim.approvalsLost === 1 ? 'approval' : 'approvals'} to renew ·{' '}
            {sim.untouched.length} unaffected
          </p>
          Read only. Each test covers all directly linked requirements on its change.
        </div>
      )}
      <div className="scroll">
        <div className="graph">
          <div className="chain headers">
            {['Requirement', 'Change', 'Verification', 'QA approval'].map((x) => (
              <small key={x}>{x}</small>
            ))}
          </div>
          {paths.map((r) => {
            const a = sim.affected.find((p) => p.key === r.issueKey);
            const test = r.gates.verification.artifacts;
            return (
              <button
                key={r.issueKey}
                className={'chain ' + (active === r.issueKey ? 'selected ' : '') + (a ? '' : 'muted')}
                onClick={() => selectRow(r.issueKey)}
              >
                <svg viewBox="0 0 800 50" preserveAspectRatio="none" aria-hidden="true">
                  <path
                    d="M90 25H705"
                    stroke={preview && a ? '#d76842' : '#6695bc'}
                    strokeWidth="2"
                    strokeDasharray={preview && a ? '6 3' : undefined}
                  />
                </svg>
                <span>
                  {a ? source : r.gates.requirement.artifacts.map(sourceId).join(', ') || 'Missing'}
                </span>
                <span>{r.issueKey}</span>
                <span className={!r.gates.verification.passed || (preview && a) ? 'bad' : 'good'}>
                  {test.map((t) => t.id).join(', ') || 'Missing'}
                  <small>
                    {preview && a ? 'Retest' : r.gates.verification.passed ? 'Passed' : 'Check evidence'}
                  </small>
                </span>
                <span className={r.isAuditReady && !(preview && a) ? 'good' : 'bad'}>
                  {preview && a?.approvalLost ? 'Would invalidate' : signed(r)}
                  <small>
                    {r.readinessScore}% {preview && a ? '→ ' + a.projected + '%' : ''}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
function History({ row }) {
  const events = timeline(row);
  return (
    <>
      {row.verificationUnavailable && (
        <p className="warn">History unavailable. Check permissions and retry.</p>
      )}
      {events.length === 0 && <p>No evidence recorded.</p>}
      {events.map((e, i) => (
        <div className="event" key={i}>
          <svg width="28" height="48" aria-hidden="true">
            <path d="M14 0V48" stroke="#cad9e9" strokeWidth="2" />
            <circle
              cx="14"
              cy="24"
              r="6"
              fill={e.kind === 'removed' ? '#c34526' : e.kind === 'success' ? '#008264' : '#245cba'}
            />
          </svg>
          <time>{new Date(e.at).toISOString().slice(0, 19).replace('T', ' ')} UTC</time>
          <b>{e.label}</b>
        </div>
      ))}
    </>
  );
}
function Changes({ row, demo, refresh }) {
  const [data, set] = useState(null),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const issueKey = row.issueKey;
  useEffect(() => {
    let alive = true;
    if (demo) {
      set({
        comparisons: [
          {
            source: 'Sample limit',
            test: 'Illustration',
            state: 'material',
            before: 'Reject values above 5 mg.',
            after: 'Reject values above 10 mg.',
          },
        ],
      });
      return;
    }
    call('compareRequirements', { issueKey })
      .then((d) => {
        if (alive) set(d);
      })
      .catch((e) => {
        if (alive) fail(e.message);
      });
    return () => {
      alive = false;
    };
  }, []);
  async function review(event, c) {
    event.preventDefault();
    wait(true);
    fail('');
    try {
      await call('compareRequirements', {
        issueKey,
        token: c.token,
        rationale: new FormData(event.currentTarget).get('why'),
      });
      await refresh();
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <p>Checking source access…</p>}
      {data?.comparisons.length === 0 && <p>No changed requirement with a recorded Pass to compare.</p>}
      {data?.comparisons.map((c) => {
        const hasText = c.before != null && c.after != null;
        const parts = hasText
          ? diffWordsWithSpace(c.before, c.after, { maxEditLength: 1500, timeout: 120 })
          : null;
        const diffTooLarge = hasText && !parts;
        return (
          <article key={c.token || c.test}>
            <h3>
              {c.source} · {c.test} · {c.state}
            </h3>
            <p>
              {c.from?.slice(0, 10)} → {c.to?.slice(0, 10)}
            </p>
            {parts ? (
              <div className="diff">
                {['Tested wording', 'Current wording'].map((label, k) => (
                  <section key={label}>
                    <b>{label}</b>
                    <div>
                      {parts.map((p, i) =>
                        k ? (
                          p.removed ? null : p.added ? (
                            <ins key={i}>{p.value}</ins>
                          ) : (
                            p.value
                          )
                        ) : p.added ? null : p.removed ? (
                          <del key={i}>{p.value}</del>
                        ) : (
                          p.value
                        ),
                      )}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <p>
                {diffTooLarge
                  ? 'Text is too large to render an inline diff. Review both versions in the source document and retest if needed.'
                  : c.state === 'truncated'
                    ? 'Prior wording exceeded storage limit — comparison unavailable'
                    : 'Comparison unavailable. Check the source and retest if needed.'}
              </p>
            )}
            {parts && c.before === c.after && (
              <p>Text matches. Check formatting and structure in the source document.</p>
            )}
            {c.review && (
              <p>
                Confirmed by {c.review.reviewerName || c.review.reviewer} · {c.review.at} ·{' '}
                {c.review.rationale}
              </p>
            )}
            {c.state === 'review' &&
              (data.eligible && parts && c.before !== c.after ? (
                <form onSubmit={(e) => review(e, c)}>
                  <label>
                    Why is the meaning unchanged?
                    <textarea name="why" required maxLength="1200" />
                  </label>
                  <button disabled={busy} className="primary">
                    Confirm equivalent wording
                  </button>
                </form>
              ) : data.eligible && diffTooLarge ? null : (
                <p>
                  Contact an authorized QA reviewer. Direct role members only. The assignee cannot review.
                </p>
              ))}
          </article>
        );
      })}
    </>
  );
}
function Heat({ matrix, cell, choose }) {
  const nums = [1, 2, 3, 4, 5];
  return (
    <>
      <p>Severity ↓ · Probability → · Select a cell to filter the change list.</p>
      <div className="heat">
        <span />
        {nums.map((n) => (
          <b key={n}>{n}</b>
        ))}
        {[...nums].reverse().map((s) => (
          <React.Fragment key={s}>
            <b>{s}</b>
            {nums.map((p) => {
              const count = matrix.rows.filter(
                (r) => r.riskAssessment?.severity === s && r.riskAssessment?.probability === p,
              ).length;
              const key = s + '×' + p,
                score = s * p;
              return (
                <button
                  key={p}
                  disabled={!count}
                  className={score >= 16 ? 'critical' : score >= 10 ? 'high' : score >= 5 ? 'medium' : 'low'}
                  aria-pressed={cell === key}
                  aria-label={
                    'Severity ' +
                    s +
                    ', probability ' +
                    p +
                    ', ' +
                    count +
                    (count === 1 ? ' change' : ' changes')
                  }
                  onClick={() => choose(cell === key ? '' : key)}
                >
                  {count || '–'}
                </button>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      <p>Low 1–4 · Medium 5–9 · High 10–15 · Critical 16–25</p>
      <button onClick={() => choose(cell === 'missing' ? '' : 'missing')}>
        Unassessed · {matrix.rows.filter((r) => !r.riskAssessment).length}
      </button>{' '}
      <button onClick={() => choose('')}>All changes</button>
    </>
  );
}

function App() {
  const [me, identify] = useState('');
  useEffect(() => {
    view.getContext().then((ctx) => identify(ctx.accountId));
  }, []);
  const [versions, vs] = useState([]),
    [version, v] = useState(''),
    [matrix, set] = useState(null),
    [demo, d] = useState(false);
  const [busy, wait] = useState(true),
    [error, fail] = useState(''),
    [selected, pick] = useState(''),
    [filter, f] = useState('All changes'),
    [tab, t] = useState(0),
    [cell, h] = useState(''),
    [snap, save] = useState(null);
  const [space, sp] = useState(''),
    [project, projectName] = useState('');
  const epoch = useRef(0);
  async function load(sample, fixVersion) {
    const seq = ++epoch.current;
    wait(true);
    fail('');
    save(null);
    set(null);
    f('All changes');
    h('');
    d(sample);
    try {
      if (!sample && !fixVersion) return;
      const data = await call(sample ? 'previewDemo' : 'getReleaseMatrix', { fixVersion });
      if (seq === epoch.current) {
        set(data);
        save(sample ? null : data.lastSnapshot);
        if (!data.rows.some((x) => x.issueKey === selected)) pick('');
      }
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    call('getProjectVersions')
      .then(({ versions, config, projectKey }) => {
        projectName(projectKey);
        vs(versions);
        sp(config.confluenceSpaceKey || '');
        const first = (versions.find((x) => !x.archived && !x.released) || versions[0])?.name || '';
        v(first);
        load(false, first);
      })
      .catch((e) => {
        fail(e.message);
        wait(false);
      });
  }, []);
  async function publish() {
    wait(true);
    fail('');
    try {
      save(await call('publishAuditSnapshot', { fixVersion: version, spaceKey: space }));
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  const rows = matrix?.rows ?? [];
  const row = rows.find((r) => r.issueKey === selected) ?? rows.find((r) => !r.isAuditReady) ?? rows[0];
  const matches = rows.filter(
    (r) =>
      (!cell ||
        (cell === 'missing'
          ? !r.riskAssessment
          : r.riskAssessment?.severity + '×' + r.riskAssessment?.probability === cell)) &&
      (filter === 'All changes' ||
        (filter === 'Blocked' && !r.isAuditReady) ||
        (filter === 'Ready' && r.isAuditReady) ||
        (filter === 'Retest required' &&
          r.gates.verification.artifacts.some(
            (t) =>
              t.evidence?.reopenedAt ||
              t.evidence?.revisionChange ||
              t.evidence?.pendingReview ||
              t.evidence?.result?.outcome === 'Fail',
          )) ||
        (filter === 'Invalidated' && r.sealInvalidated)),
  );
  const ready = rows.length > 0 && rows.every((r) => r.isAuditReady);
  return (
    <main>
      <header>
        <div>
          <small>PROOFDRIFT / {project}</small>
          <h1>Release evidence</h1>
        </div>
        <button
          disabled={busy}
          onClick={() => {
            pick('');
            t(0);
            load(!demo, version);
          }}
        >
          {demo ? 'Return to Jira releases' : 'Explore sample release'}
        </button>
      </header>
      <div className="tools">
        {demo ? (
          <b>Sample data · read only</b>
        ) : (
          <>
            <label>
              Fix version{' '}
              <select
                value={version}
                disabled={busy}
                onChange={(e) => {
                  v(e.target.value);
                  pick('');
                  load(false, e.target.value);
                }}
              >
                {versions.map((x) => (
                  <option key={x.id}>{x.name}</option>
                ))}
              </select>
            </label>
            <button disabled={busy || !version} onClick={() => load(false, version)}>
              Refresh matrix
            </button>
          </>
        )}
      </div>
      {busy && <p role="status">Checking release evidence…</p>}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      {!busy && !matrix && !error && <p>Create a Jira version or explore the sample release.</p>}
      {matrix && (
        <>
          <section className={'hero ' + (ready ? 'ok' : 'stop')}>
            <div>
              <small>{matrix.fixVersion}</small>
              <h2>
                {!rows.length ? 'NO DATA' : ready ? 'GO' : 'NO-GO'} · {Math.round(matrix.averageScore)}%
              </h2>
              {matrix.readyCount} of {rows.length} visible changes ready
            </div>
            <div className="gates">
              {releaseInsights(matrix).gates.map((g) => (
                <div key={g.key}>
                  <small>{g.label}</small>
                  <b>
                    {g.passed} / {rows.length}
                  </b>
                  <progress max={rows.length || 1} value={g.passed} />
                </div>
              ))}
            </div>
          </section>
          {!demo && releaseInsights(matrix).simulations.length > 0 && (
            <p className="warn">Simulation only · {releaseInsights(matrix).simulations.join(', ')}</p>
          )}
          <nav>
            {tabs.map((x, i) => (
              <button
                key={x}
                aria-pressed={i === tab}
                onClick={() => {
                  t(i);
                  h('');
                }}
              >
                {x}
              </button>
            ))}
          </nav>
          {!row ? (
            <p>No visible changes in this release.</p>
          ) : (
            <>
              <div className="panel">
                <div className="tools">
                  <label>
                    Inspect{' '}
                    <select value={row.issueKey} onChange={(e) => pick(e.target.value)}>
                      {rows.map((x) => (
                        <option key={x.issueKey}>{x.issueKey}</option>
                      ))}
                    </select>
                  </label>
                  <b>{row.summary}</b>
                  {!demo && row.issueUrl && (
                    <button onClick={() => router.open(row.issueUrl)}>Open in Jira ↗</button>
                  )}
                </div>
                {tab === 0 && <Graph matrix={matrix} selectRow={pick} active={row.issueKey} />}
                {tab === 0 && <Replay key={row.issueKey} row={row} />}
                {tab === 4 && (
                  <Review
                    key={row.issueKey}
                    row={row}
                    call={call}
                    demo={demo}
                    refresh={() => load(false, version)}
                  />
                )}
                {tab === 5 && (
                  <Inbox
                    matrix={matrix}
                    account={me}
                    choose={(k) => {
                      pick(k);
                      t(4);
                    }}
                  />
                )}
                {tab === 1 && <History row={row} />}
                {tab === 2 && (
                  <Changes key={row.issueKey} row={row} demo={demo} refresh={() => load(false, version)} />
                )}
                {tab === 3 && (
                  <Heat
                    matrix={matrix}
                    cell={cell}
                    choose={(k) => {
                      h(k);
                      f('All changes');
                    }}
                  />
                )}
                {tab !== 3 && (
                  <aside>
                    {row.isAuditReady ? 'All evidence checks passed.' : nextActions(row).join(' · ')}{' '}
                    {tab !== 1 && <button onClick={() => t(1)}>View timeline</button>}
                  </aside>
                )}
              </div>
              <div className="tools">
                <h2>Changes · {matches.length}</h2>
                <select aria-label="Filter changes" value={filter} onChange={(e) => f(e.target.value)}>
                  {['All changes', 'Blocked', 'Ready', 'Retest required', 'Invalidated'].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                {cell && <button onClick={() => h('')}>Clear risk filter {cell} ×</button>}
              </div>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {['Change', 'Requirement', 'Risk', 'Verification', 'QA', 'Ready', 'Seal'].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matches.map((x) => (
                      <tr key={x.issueKey}>
                        <td>
                          <button
                            onClick={() => {
                              pick(x.issueKey);
                              t(1);
                              h('');
                              document.querySelector('nav')?.scrollIntoView();
                            }}
                          >
                            {x.issueKey}
                          </button>{' '}
                          {x.summary}
                          <small>
                            {x.status} · {x.assigneeName}
                          </small>
                        </td>
                        <td>{x.gates.requirement.passed ? 'Linked' : 'Missing'}</td>
                        <td>{x.riskAssessment?.level || 'Missing'}</td>
                        <td>
                          {x.gates.verification.passed
                            ? 'Pass'
                            : x.verificationUnavailable
                              ? 'Unavailable'
                              : 'Open'}
                        </td>
                        <td>{signed(x)}</td>
                        <td>{x.readinessScore}%</td>
                        <td>{x.qaSignOff?.evidenceFingerprint?.slice(0, 12) || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!demo && (
                <div className="tools">
                  <input
                    aria-label="Confluence space key"
                    placeholder="Confluence space key"
                    value={space}
                    onChange={(e) => sp(e.target.value)}
                  />
                  <button disabled={busy || !space.trim()} onClick={publish}>
                    Publish audit snapshot
                  </button>
                  {snap?.url && <button onClick={() => router.open(snap.url)}>Open snapshot ↗</button>}
                  {snap?.fallbackReason && <p>{snap.fallbackReason}</p>}
                  {snap?.markdownReport && <textarea readOnly value={snap.markdownReport} />}
                </div>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
view.theme.enable().catch(() => {});
createRoot(document.getElementById('root')).render(<App />);
