import React, { useEffect, useState } from 'react';
import { timeline } from '../src/releaseInsights';
import { repeatedRationales, parseGit } from '../src/reviewer';

export function Replay({ row }) {
  const events = timeline(row).map((e) => ({ ...e, label: e.label.split(' · ').slice(0, 2).join(' · ') }));
  if (row.gitReview)
    events.push({
      at: row.gitReview.at,
      label: 'Git review · ' + row.gitReview.head.slice(0, 8),
      kind: 'removed',
    });
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const [i, seek] = useState(Math.max(0, events.length - 1)),
    [play, run] = useState(false);
  useEffect(() => {
    if (!play) return;
    if (i >= events.length - 1) {
      run(false);
      return;
    }
    const timer = setTimeout(() => seek(i + 1), 1350);
    return () => clearTimeout(timer);
  }, [i, play, events.length]);
  const e = events[i];
  if (!e) return <p>No recorded events for this change.</p>;
  return (
    <section className="pdReplay">
      <div className="tools">
        <b>Drift replay · {row.issueKey}</b>
        <small>
          Recorded events only · {i + 1} / {events.length}
        </small>
        <button
          onClick={() => {
            if (!play && i === events.length - 1) seek(0);
            run(!play);
          }}
        >
          {play ? 'Pause replay' : 'Play replay'}
        </button>
      </div>
      <div className="pdStages">
        {['Risk', 'Verification', 'QA approval'].map((label, k) => {
          const active =
            k === 0
              ? e.label.startsWith('Risk assessed')
              : k === 2
                ? /QA signed|Demo override|Approval invalidated/.test(e.label)
                : !/Risk assessed|QA signed|Demo override|Approval invalidated/.test(e.label);
          return (
            <span key={label} className={active ? e.kind + ' active' : ''}>
              {label}
            </span>
          );
        })}
      </div>
      <div key={i} className={'pdEvent ' + e.kind}>
        <b>{e.label}</b>
        <span>{new Date(e.at).toISOString().slice(0, 19).replace('T', ' ')} UTC</span>
      </div>
      <input
        type="range"
        aria-label="Replay recorded events"
        aria-valuetext={e.label}
        min="0"
        max={events.length - 1}
        value={i}
        onChange={(x) => {
          run(false);
          seek(Number(x.target.value));
        }}
      />
      <div className="pdDots">
        {events.map((x, k) => (
          <button
            key={k}
            title={x.label}
            aria-label={x.label + ' ' + x.at}
            aria-pressed={i === k}
            className={x.kind}
            onClick={() => {
              run(false);
              seek(k);
            }}
          />
        ))}
      </div>
    </section>
  );
}
export function Review({ row, call, demo, refresh }) {
  const [raw, set] = useState(''),
    [review, show] = useState(),
    [busy, wait] = useState(false),
    [message, say] = useState('');
  let parsed, error;
  if (raw)
    try {
      parsed = parseGit(
        raw,
        row.gates.requirement.artifacts.map((a) => a.sourceKey ?? a.id),
      );
    } catch (e) {
      error = e.message;
    }
  async function request(action, test) {
    wait(true);
    say('');
    try {
      const result = await call('evidenceReview', {
        issueKey: row.issueKey,
        action,
        raw,
        test,
        token: action === 'import' ? row.evidenceVersion : review?.token,
      });
      if (action === 'import') await refresh();
      else if (action === 'attach') say('Open ProofDrift on ' + test + ' to run this checklist.');
      else show(result);
    } catch (e) {
      say(e.message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!demo) request('inspect');
  }, []);
  if (demo) return <p>Choose a Jira release to review live evidence and attach retest cases.</p>;
  const git = parsed || row.gitReview;
  return (
    <section>
      <h3>Evidence reviewer</h3>
      {busy && <p role="status">Checking linked evidence…</p>}
      {message && (
        <p role="status" className="warn">
          {message}
        </p>
      )}
      {git && (
        <div className="pdBox">
          <b>
            {parsed ? 'Preview' : 'Imported'} · {git.requirement} · {git.base.slice(0, 8)} →{' '}
            {git.head.slice(0, 8)}
          </b>
          {git.findings.map((f, i) => (
            <p key={i}>
              <code>
                {f.file}:{f.line}
              </code>{' '}
              · {f.kind.replaceAll('-', ' ')}
            </p>
          ))}
          <small>
            Manual Git report · verify changes in the repository. Findings alone cannot establish a
            regression.
          </small>
        </div>
      )}
      {review && (
        <>
          <p>{review.advice}</p>
          {!review.plans.length && (
            <p>No explicit supported boundary. Confirm the rule with the requirement owner.</p>
          )}
          {review.plans.map((p) => (
            <div className="pdBox" key={p.test + p.source}>
              <b>
                {p.test} · {p.source} · {p.version.slice(0, 9)}
              </b>
              {p.checks.map((c) => (
                <p key={c.input}>
                  {c.changed && <b>Changed · </b>}Input <b>{c.input}</b> → {c.expected} ·{' '}
                  {p.missing.some((m) => m.input === c.input)
                    ? 'Confirm in test notes'
                    : 'Mentioned in notes'}
                </p>
              ))}
              <button disabled={busy} onClick={() => request('attach', p.test)}>
                Attach checklist to {p.test}
              </button>
            </div>
          ))}
        </>
      )}
      <details>
        <summary>Import Git findings</summary>
        <p>
          Run <code>node scripts/proofdrift.cjs BASE HEAD</code> in the mapped repository. Paste the JSON
          report only. Project administrators can mark current verification stale.
        </p>
        <textarea
          aria-label="Git report JSON"
          rows="4"
          maxLength={16000}
          value={raw}
          onChange={(e) => set(e.target.value)}
        />
        {error && <p role="alert">{error}</p>}
        {parsed && (
          <button disabled={busy} onClick={() => request('import')}>
            Confirm drift and require fresh evidence
          </button>
        )}
      </details>
    </section>
  );
}
export function Inbox({ matrix, choose, account }) {
  const [mine, filter] = useState(false);
  const repeated = repeatedRationales(matrix.rows);
  const rows = matrix.rows
    .filter((r) => !r.isAuditReady && (!mine || (account && r.assigneeAccountId === account)))
    .sort((a, b) => (b.riskAssessment?.score ?? 0) - (a.riskAssessment?.score ?? 0));
  return (
    <section>
      <div className="tools">
        <h3>Evidence inbox · {rows.length}</h3>
        <button aria-pressed={mine} onClick={() => filter(!mine)}>
          Assigned to me
        </button>
      </div>
      {repeated.map((keys) => (
        <p key={keys[0]} className="warn">
          Identical review rationale across {keys.join(', ')}. Check whether the justification applies to each
          change. Advisory only.
        </p>
      ))}
      {!rows.length && <p>No matching blockers.</p>}
      {rows.map((r) => (
        <div key={r.issueKey} className="pdBox">
          <b>
            {r.issueKey} · {r.riskAssessment?.level ?? 'Unassessed'} · {r.assigneeName}
          </b>
          <p>{Object.values(r.gates).find((g) => !g.passed)?.detail}</p>
          <button onClick={() => choose(r.issueKey)}>Review {r.issueKey}</button>
        </div>
      ))}
    </section>
  );
}
