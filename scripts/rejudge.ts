/**
 * Judge finished submissions again, for example after fixing a wrong test.
 *
 *   npm run rejudge -- --problem ab-sum                 (counts only)
 *   npm run rejudge -- --problem ab-sum --yes           (does it)
 *
 * Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. The worker does the actual judging. Rejudges run after everyone's
 * new submissions. A person's old result and rating stay as they are until the new result arrives, and if a rejudge
 * cannot finish the old result is kept. A changed verdict changes that person's rating.
 */
import { supabaseFromEnv } from '../server/config';
import { REJUDGE_USAGE, parseRejudgeArgs } from '../server/rejudgeArgs';
import { createRest } from '../server/supabaseRest';

const req = parseRejudgeArgs(process.argv.slice(2));
if (req.kind === 'error') {
  console.error(`${req.message}\n\n${REJUDGE_USAGE}`);
  process.exit(2);
}
const supabase = supabaseFromEnv(process.env);
if (!supabase) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(2);
}
const rest = createRest(supabase.url, supabase.serviceKey);
const enc = encodeURIComponent;

if (req.kind === 'attempt') {
  const rows = await rest.select<{ id: string; problem_id: string; verdict: string; status: string; rejudging: boolean }[]>(`attempts?id=eq.${enc(req.id)}&select=id,problem_id,verdict,status,rejudging`);
  const a = rows[0];
  if (!a) { console.error('No such submission.'); process.exit(1); }
  console.log(`Submission ${a.id}: problem ${a.problem_id}, verdict ${a.verdict}, status ${a.status}${a.rejudging ? ' (already being rejudged)' : ''}`);
  if (!req.apply) { console.log('Dry run. Add --yes to rejudge it.'); process.exit(0); }
  const ok = await rest.rpc<boolean>('rejudge_attempt', { p_id: req.id });
  console.log(ok ? 'Queued for rejudge.' : 'Not queued: only finished (judged or failed) submissions that are not already being rejudged can be.');
  process.exit(ok ? 0 : 1);
}

const verdictFilter = req.verdicts ? `&verdict=in.(${req.verdicts.map(enc).join(',')})` : '';
const found = await rest.select<{ id: string }[]>(`attempts?problem_id=eq.${enc(req.problemId)}&status=in.(judged,failed)&rejudging=eq.false${verdictFilter}&select=id`);
console.log(`${found.length} finished submission(s) of "${req.problemId}"${req.verdicts ? ` with verdict ${req.verdicts.join(' or ')}` : ''} would be rejudged.`);
if (!req.apply) { console.log('Dry run. Add --yes to rejudge them.'); process.exit(0); }
const n = await rest.rpc<number>('rejudge_problem', { p_problem_id: req.problemId, p_verdicts: req.verdicts });
console.log(`Queued ${n} for rejudge. Watch the worker log (job_claimed / job_done).`);
