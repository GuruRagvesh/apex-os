'use client';

/**
 * Comp off, as an employee and their manager use it.
 *
 * EVERY CONTROL IS RENDERED FROM comp-off-presentation, which is pure and
 * tested. There is no role comparison in this file and no date arithmetic: both
 * already exist on the server, and a second copy in the browser is the one
 * nobody tests against the real rules -- so it offers a button the server
 * refuses, or hides one it would have allowed.
 *
 * A BLOCKED ACTION IS EXPLAINED, NEVER DISABLED. A greyed-out Extend reads as a
 * permission problem the reader might solve; usually the truth is that the
 * credit is spent, or that HR has not set a maximum validity. The sentence
 * replaces the button.
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  askForExtension,
  compOffKeys,
  decideClaim,
  getMyCredits,
  getMyRequests,
  getRequestsAwaitingMe,
  getWorkflowEnabled,
  submitClaim,
  type CompOffValidityConfig,
} from '../api/comp-off-requests-api';
import {
  creditActions,
  creditStatusLabel,
  describeCompOffError,
  expiryDisplay,
  extensionNote,
  isStaleCompOffError,
  requestActions,
  requestStatusLabel,
  summarise,
  validityNote,
  type CompOffCreditView,
  type CompOffRequestView,
} from '../lib/comp-off-presentation';

const STALE_MESSAGE = 'This was decided elsewhere. The list has been refreshed.';

export function CompOffWorkflow({ viewerId }: { viewerId: string | null }) {
  const queryClient = useQueryClient();
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Identity first. A distinct cache key stops one viewer's credits being
  // served to another; waiting for the id stops the previous viewer's list
  // being rendered during the switch.
  const identityResolved = Boolean(viewerId);

  // ONE read answers both questions. The validity rule comes back with the
  // switch because credits granted by HR expire whether or not claiming is on,
  // and a second endpoint for it would be a second thing to keep in step.
  const enabled = useQuery({
    queryKey: compOffKeys.enabled(viewerId),
    queryFn: getWorkflowEnabled,
    // Personal too: the response carries THIS viewer's validity rule.
    enabled: identityResolved,
  });
  const workflowOn = enabled.data?.enabled === true;
  const validity: CompOffValidityConfig = enabled.data?.validity ?? {};
  const validityProblem = enabled.data?.problem ?? null;

  const credits = useQuery({
    queryKey: compOffKeys.credits(viewerId),
    queryFn: getMyCredits,
    enabled: identityResolved,
  });
  const mine = useQuery({
    queryKey: compOffKeys.myRequests(viewerId),
    queryFn: getMyRequests,
    enabled: identityResolved && workflowOn,
  });
  const queue = useQuery({
    queryKey: compOffKeys.awaitingMe(viewerId),
    queryFn: getRequestsAwaitingMe,
    enabled: identityResolved && workflowOn,
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: compOffKeys.credits(viewerId) });
    queryClient.invalidateQueries({ queryKey: compOffKeys.myRequests(viewerId) });
    queryClient.invalidateQueries({ queryKey: compOffKeys.awaitingMe(viewerId) });
  };

  const onFailure = (err: unknown) => {
    // A stale-world failure is fixed by re-reading, so the screen does that
    // instead of asking the person to press the same button again.
    if (isStaleCompOffError(err)) {
      setFailure(STALE_MESSAGE);
      refreshAll();
      return;
    }
    setFailure(describeCompOffError(err));
  };

  const claim = useMutation({
    mutationFn: submitClaim,
    onSuccess: () => {
      setFailure(null);
      setNotice('Your claim has been sent to your reporting manager.');
      refreshAll();
    },
    onError: onFailure,
  });

  const decide = useMutation({
    mutationFn: (vars: { id: string; decision: 'APPROVE' | 'REJECT'; note?: string }) =>
      decideClaim(vars.id, { decision: vars.decision, note: vars.note ?? null }),
    onSuccess: (_data, vars) => {
      setFailure(null);
      setNotice(vars.decision === 'APPROVE' ? 'Comp off granted.' : 'Claim rejected.');
      refreshAll();
    },
    onError: onFailure,
  });

  const extend = useMutation({
    mutationFn: (vars: { creditId: string; requestedExpiry: string; reason: string }) =>
      askForExtension(vars.creditId, {
        requestedExpiry: vars.requestedExpiry,
        reason: vars.reason,
      }),
    onSuccess: () => {
      setFailure(null);
      setNotice('Your extension request has been sent.');
      refreshAll();
    },
    onError: onFailure,
  });

  const today = new Date().toISOString().slice(0, 10);
  const creditRows = credits.data ?? [];
  const myRows = mine.data ?? [];
  const queueRows = queue.data ?? [];
  const totals = summarise(creditRows, myRows, today);
  const policyHasCeiling = typeof validity.maximumTotalValidityMonths === 'number';

  if (!identityResolved) {
    return <p className="apex-muted">Loading your comp off…</p>;
  }

  return (
    <section className="apex-stack">
      <header className="apex-stack-tight">
        <h2>Comp off</h2>
        {/* The two policy generations behave differently and an employee has
            no way to tell which one they are under. */}
        <p className="apex-muted">{validityNote(validity)}</p>
        {/* The server's own words when the policy is incoherent: it can name
            the actual problem, which this screen cannot. */}
        {validityProblem ? <p className="apex-warning">{validityProblem}</p> : null}
      </header>

      {failure ? <p role="alert" className="apex-error">{failure}</p> : null}
      {notice ? <p role="status" className="apex-notice">{notice}</p> : null}

      <dl className="apex-summary">
        <div><dt>Available</dt><dd>{totals.available}</dd></div>
        <div><dt>Expiring soon</dt><dd>{totals.expiringSoon}</dd></div>
        {workflowOn ? (
          <div><dt>Claims waiting</dt><dd>{totals.pendingClaims}</dd></div>
        ) : null}
      </dl>

      {workflowOn ? (
        <ClaimForm
          busy={claim.isPending}
          onSubmit={(workedDate, reason) => claim.mutate({ workedDate, reason })}
        />
      ) : (
        <p className="apex-muted">
          Claiming comp off yourself is not switched on yet. HR can grant comp off directly.
        </p>
      )}

      <CreditList
        credits={creditRows}
        today={today}
        policyHasCeiling={policyHasCeiling}
        canAsk={workflowOn}
        busy={extend.isPending}
        onExtend={(creditId, requestedExpiry, reason) =>
          extend.mutate({ creditId, requestedExpiry, reason })
        }
      />

      {workflowOn ? (
        <>
          <MyClaims requests={myRows} />
          <DecisionQueue
            requests={queueRows}
            viewerId={viewerId}
            busy={decide.isPending}
            onDecide={(id, decision, note) => decide.mutate({ id, decision, note })}
          />
        </>
      ) : null}
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

function ClaimForm({
  busy,
  onSubmit,
}: {
  busy: boolean;
  onSubmit: (workedDate: string, reason: string) => void;
}) {
  const [workedDate, setWorkedDate] = useState('');
  const [reason, setReason] = useState('');

  return (
    <form
      className="apex-stack-tight"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(workedDate, reason);
      }}
    >
      <h3>Claim a day you worked</h3>
      <label htmlFor="comp-off-worked-date">Day worked</label>
      <input
        id="comp-off-worked-date"
        type="date"
        value={workedDate}
        onChange={(e) => setWorkedDate(e.target.value)}
        required
      />
      <label htmlFor="comp-off-reason">What you worked on</label>
      <input
        id="comp-off-reason"
        type="text"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        minLength={5}
        required
        placeholder="Your manager has to decide this"
      />
      <button type="submit" disabled={busy}>
        {busy ? 'Sending…' : 'Send claim'}
      </button>
    </form>
  );
}

function CreditList({
  credits,
  today,
  policyHasCeiling,
  canAsk,
  busy,
  onExtend,
}: {
  credits: CompOffCreditView[];
  today: string;
  policyHasCeiling: boolean;
  canAsk: boolean;
  busy: boolean;
  onExtend: (creditId: string, requestedExpiry: string, reason: string) => void;
}) {
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [requestedExpiry, setRequestedExpiry] = useState('');
  const [reason, setReason] = useState('');

  if (credits.length === 0) {
    return (
      <section className="apex-stack-tight">
        <h3>Your comp off</h3>
        <p className="apex-muted">You have no comp off credits.</p>
      </section>
    );
  }

  return (
    <section className="apex-stack-tight">
      <h3>Your comp off</h3>
      <ul className="apex-list">
        {credits.map((credit) => {
          // isOwner is true throughout: this list is the viewer's own credits.
          const actions = creditActions(credit, { isOwner: true, policyHasCeiling });
          const expiry = expiryDisplay(credit, today);
          const moved = extensionNote(credit);
          return (
            <li key={credit.id} className="apex-list-row">
              <div>
                <strong>Earned {credit.earnedFromBusinessDate.slice(0, 10)}</strong>
                <span className="apex-muted"> · granted {credit.grantedOn.slice(0, 10)}</span>
              </div>
              <div>
                <span>{creditStatusLabel(credit.status)}</span>
                <span className={expiry.urgent ? 'apex-warning' : 'apex-muted'}>
                  {' · '}{expiry.label}
                </span>
              </div>
              {moved ? <p className="apex-muted">{moved}</p> : null}

              {canAsk && actions.canAskForExtension ? (
                openFor === credit.id ? (
                  <form
                    className="apex-stack-tight"
                    onSubmit={(e) => {
                      e.preventDefault();
                      onExtend(credit.id, requestedExpiry, reason);
                      setOpenFor(null);
                    }}
                  >
                    <label htmlFor={`expiry-${credit.id}`}>New expiry</label>
                    <input
                      id={`expiry-${credit.id}`}
                      type="date"
                      value={requestedExpiry}
                      onChange={(e) => setRequestedExpiry(e.target.value)}
                      required
                    />
                    <label htmlFor={`why-${credit.id}`}>Why it needs longer</label>
                    <input
                      id={`why-${credit.id}`}
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      minLength={5}
                      required
                    />
                    <button type="submit" disabled={busy}>Send request</button>
                    <button type="button" onClick={() => setOpenFor(null)}>Cancel</button>
                  </form>
                ) : (
                  <button type="button" onClick={() => setOpenFor(credit.id)}>
                    Ask for more time
                  </button>
                )
              ) : null}

              {/* The sentence replaces the button, rather than greying it out. */}
              {canAsk && actions.blockedReason ? (
                <p className="apex-muted">{actions.blockedReason}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function MyClaims({ requests }: { requests: CompOffRequestView[] }) {
  if (requests.length === 0) return null;
  return (
    <section className="apex-stack-tight">
      <h3>Your claims</h3>
      <ul className="apex-list">
        {requests.map((request) => (
          <li key={request.id} className="apex-list-row">
            <span>{request.workedDate.slice(0, 10)}</span>
            <span> · {requestStatusLabel(request.status)}</span>
            {request.decisionNote ? (
              <p className="apex-muted">{request.decisionNote}</p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function DecisionQueue({
  requests,
  viewerId,
  busy,
  onDecide,
}: {
  requests: CompOffRequestView[];
  viewerId: string | null;
  busy: boolean;
  onDecide: (id: string, decision: 'APPROVE' | 'REJECT', note?: string) => void;
}) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (requests.length === 0) return null;

  return (
    <section className="apex-stack-tight">
      <h3>Claims waiting on you</h3>
      <ul className="apex-list">
        {requests.map((request) => {
          const actions = requestActions(request, {
            isDecider: true,
            isOwner: request.employee?.id === viewerId,
          });
          return (
            <li key={request.id} className="apex-list-row">
              <div>
                <strong>{request.employee?.name ?? 'An employee'}</strong>
                <span className="apex-muted"> · worked {request.workedDate.slice(0, 10)}</span>
              </div>
              <p>{request.reason}</p>

              {actions.canDecide ? (
                <div className="apex-stack-tight">
                  <label htmlFor={`note-${request.id}`}>Note (optional)</label>
                  <input
                    id={`note-${request.id}`}
                    type="text"
                    value={notes[request.id] ?? ''}
                    onChange={(e) =>
                      setNotes((prev) => ({ ...prev, [request.id]: e.target.value }))
                    }
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onDecide(request.id, 'APPROVE', notes[request.id])}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onDecide(request.id, 'REJECT', notes[request.id])}
                  >
                    Reject
                  </button>
                </div>
              ) : (
                <p className="apex-muted">
                  You cannot decide your own comp off claim.
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
