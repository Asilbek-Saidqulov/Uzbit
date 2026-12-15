import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/auth/AuthProvider';
import { fetchSubmissionFeed, type FeedSubmission } from '@/lib/sync/attempts';
import { getProblem } from '../data/problems';
import { VERDICT_LABEL } from './SolveView';
import { LANGUAGE_META } from '../types';
import type { Attempt } from '../storage';

interface SubmissionsPanelProps {
    attempts: Attempt[];
    onOpenProblem: (problemId: string) => void;
    onRestoreAttempt: (attempt: Attempt) => void;
}

const stamp = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
});

function statusText(row: {
    status?: 'queued' | 'sending' | 'checking' | 'judged' | 'failed';
    verdict: Attempt['verdict'];
    passed: number;
    total: number;
    queuePosition?: number;
}): { label: string; tone: 'live' | 'ok' | 'bad' } {
    if (row.status === 'queued') {
        return {
            label: row.queuePosition ? `In queue (#${row.queuePosition})` : 'In queue',
            tone: 'live',
        };
    }
    if (row.status === 'sending') return { label: 'Sending…', tone: 'live' };
    if (row.status === 'checking') return { label: 'Checking…', tone: 'live' };
    if (row.status === 'failed') return { label: 'Failed', tone: 'bad' };
    const ok = row.verdict === 'accepted';
    return {
        label: `${VERDICT_LABEL[row.verdict]} (${row.passed}/${row.total})`,
        tone: ok ? 'ok' : 'bad',
    };
}

export const SubmissionsPanel: React.FC<SubmissionsPanelProps> = ({
    attempts,
    onOpenProblem,
    onRestoreAttempt,
}) => {
    const { user } = useAuth();
    const [scope, setScope] = useState<'mine' | 'all'>('mine');
    const [feed, setFeed] = useState<FeedSubmission[] | null>(null);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        let active = true;
        const load = async () => {
            setLoading(true);
            const rows = await fetchSubmissionFeed();
            if (active) {
                setFeed(rows);
                setLoading(false);
            }
        };
        void load();
        // Refresh while the tab is visible (every 5s), and as soon as it becomes visible again. A hidden tab asks for nothing.
        const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5000);
        const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            active = false;
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, []);

    const localById = useMemo(() => new Map(attempts.map((a) => [a.id, a])), [attempts]);

    const rows = useMemo(() => {
        if (scope === 'all' && feed) {
            return feed.map((f) => ({
                id: f.id,
                who: f.username,
                isMine: f.isMine,
                problemId: f.problemId,
                language: f.language,
                status: f.status,
                verdict: f.verdict,
                passed: f.passed,
                total: f.total,
                maxTimeMs: f.maxTimeMs,
                at: f.at,
                queuePosition: f.queuePosition,
                localAttempt: localById.get(f.id),
            }));
        }

        // Merge local attempts with live feed status for the signed-in user
        const feedMine = new Map((feed ?? []).filter((f) => f.isMine).map((f) => [f.id, f]));
        const ids = new Set<string>([...attempts.map((a) => a.id), ...feedMine.keys()]);
        return [...ids]
            .map((id) => {
                const local = localById.get(id);
                const remote = feedMine.get(id);
                const base = remote ?? local!;
                return {
                    id,
                    who: remote?.username ?? 'you',
                    isMine: true,
                    problemId: base.problemId,
                    language: base.language,
                    status: remote?.status ?? local?.status ?? 'judged',
                    verdict: base.verdict,
                    passed: base.passed,
                    total: base.total,
                    maxTimeMs: remote?.maxTimeMs ?? local?.maxTimeMs ?? 0,
                    at: base.at,
                    queuePosition: remote?.queuePosition ?? 0,
                    localAttempt: local,
                };
            })
            .sort((a, b) => b.at - a.at);
    }, [scope, feed, attempts, localById, user]);

    const activeInQueue = useMemo(
        () => (feed ?? []).filter((f) => f.status === 'queued' || f.status === 'sending' || f.status === 'checking').length,
        [feed]
    );

    return (
        <div className="jw-submissions">
            <div className="jw-sub-head">
                <div className="jw-seg" role="group" aria-label="Submission filter">
                    <button type="button" className={scope === 'mine' ? 'is-on' : ''} onClick={() => setScope('mine')}>
                        My submissions
                    </button>
                    {feed !== null && (
                        <button type="button" className={scope === 'all' ? 'is-on' : ''} onClick={() => setScope('all')}>
                            All queue {activeInQueue > 0 ? `(${activeInQueue} active)` : ''}
                        </button>
                    )}
                </div>
                <span className="jw-label">
                    {loading && !feed ? 'Syncing queue…' : 'Judged sequentially · 1 at a time'}
                </span>
            </div>

            {rows.length === 0 ? (
                <div className="jw-notice" style={{ marginTop: 24 }}>
                    <h4>No submissions yet.</h4>
                    <p>Open any problem and press Submit. Each run enters the judge queue in order.</p>
                </div>
            ) : (
                <div className="jw-sub-table-wrap">
                    <table className="jw-sub-table">
                        <thead>
                            <tr>
                                <th>When</th>
                                {scope === 'all' && <th>User</th>}
                                <th>Problem</th>
                                <th>Language</th>
                                <th>Status</th>
                                <th>Time</th>
                                <th aria-label="Actions" />
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((r) => {
                                const problem = getProblem(r.problemId);
                                const st = statusText(r);
                                return (
                                    <tr key={r.id}>
                                        <td className="dim">{stamp.format(r.at)}</td>
                                        {scope === 'all' && <td>{r.isMine ? <strong>{r.who}</strong> : r.who}</td>}
                                        <td>
                                            <button type="button" className="jw-link" onClick={() => onOpenProblem(r.problemId)}>
                                                {problem ? `${problem.code ? `№ ${problem.code} · ` : ''}${problem.title}` : r.problemId}
                                            </button>
                                        </td>
                                        <td className="dim">{LANGUAGE_META[r.language]?.label ?? r.language}</td>
                                        <td>
                                            <span className={`jw-sub-status is-${st.tone}`}>{st.label}</span>
                                        </td>
                                        <td className="dim">{r.maxTimeMs > 0 ? `${r.maxTimeMs} ms` : '—'}</td>
                                        <td style={{ textAlign: 'right' }}>
                                            {r.localAttempt && (
                                                <button
                                                    type="button"
                                                    className="jw-link"
                                                    onClick={() => {
                                                        onRestoreAttempt(r.localAttempt!);
                                                        onOpenProblem(r.problemId);
                                                    }}
                                                >
                                                    Open code
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
};