/**
 * Rating and XP: the whole scoring rulebook, in one place. See RATING.md for the reasoning.
 *
 *  Rating  comes from coding only. It is the competitive number.
 *  XP      comes from everything: coding points plus lessons. It never goes down.
 *
 * The same rules run in the database (supabase/migrations/0003), which is where public numbers come from.
 * A test reads that file and fails if the two drift apart.
 */

export type Difficulty = 'easy' | 'medium' | 'hard';

/** Points for a problem, by difficulty. */
export const PROBLEM_POINTS: Record<Difficulty, number> = { easy: 10, medium: 25, hard: 50 };
/** XP for finishing a lesson, once. */
export const LESSON_XP = 5;
/** Each failed try before the first accepted solution costs this much... */
export const PENALTY_PER_FAIL = 1;
/** ...but never more than this share of the problem's points, so a solved problem is always worth something. */
export const MAX_PENALTY_SHARE = 0.3;
/** Only these verdicts count as a failed try. A compile error or an unavailable runner is not held against anyone. */
export const FAILED_VERDICTS: readonly string[] = ['wrong_answer', 'runtime_error', 'time_limit'];

export interface ScoringAttempt {
  problemId: string;
  verdict: string;
  /** When it was submitted, in milliseconds. */
  at: number;
}

export interface SolveScore {
  problemId: string;
  base: number;
  failedTries: number;
  penalty: number;
  /** base minus penalty: what the problem adds to the rating. */
  points: number;
  solvedAt: number;
}

export interface Score {
  rating: number;
  xp: number;
  solved: number;
  lessonsDone: number;
  solves: SolveScore[];
}

export const pointsFor = (difficulty: Difficulty): number => PROBLEM_POINTS[difficulty];

export const penaltyFor = (base: number, failedTries: number): number =>
  Math.min(failedTries * PENALTY_PER_FAIL, Math.floor(base * MAX_PENALTY_SHARE));

/**
 * What each solved problem is worth. Only the first accepted solution counts: later ones, in any language, add nothing.
 * Problems the catalog does not know (the sandbox, or one that was removed) are skipped.
 */
export function scoreProblems(attempts: readonly ScoringAttempt[], difficultyOf: (problemId: string) => Difficulty | undefined): SolveScore[] {
  const byProblem = new Map<string, ScoringAttempt[]>();
  for (const a of attempts) {
    const list = byProblem.get(a.problemId);
    if (list) list.push(a);
    else byProblem.set(a.problemId, [a]);
  }

  const solves: SolveScore[] = [];
  for (const [problemId, list] of byProblem) {
    const difficulty = difficultyOf(problemId);
    if (!difficulty) continue;
    const accepted = list.filter((a) => a.verdict === 'accepted');
    if (accepted.length === 0) continue;
    const solvedAt = Math.min(...accepted.map((a) => a.at));
    const failedTries = list.filter((a) => a.at < solvedAt && FAILED_VERDICTS.includes(a.verdict)).length;
    const base = pointsFor(difficulty);
    const penalty = penaltyFor(base, failedTries);
    solves.push({ problemId, base, failedTries, penalty, points: base - penalty, solvedAt });
  }
  return solves.sort((a, b) => a.solvedAt - b.solvedAt);
}

export function computeScore(
  attempts: readonly ScoringAttempt[],
  difficultyOf: (problemId: string) => Difficulty | undefined,
  lessonsDone: number
): Score {
  const solves = scoreProblems(attempts, difficultyOf);
  const rating = solves.reduce((sum, s) => sum + s.points, 0);
  const lessons = Math.max(0, Math.floor(lessonsDone));
  return { rating, xp: rating + lessons * LESSON_XP, solved: solves.length, lessonsDone: lessons, solves };
}

/** Only attempts the server judged count toward rating. Practice runs on this device never do. */
export function verifiedOnly<T extends { verified?: boolean }>(attempts: readonly T[]): T[] {
  return attempts.filter((a) => a.verified === true);
}

/** Rating a new attempt adds on top of the attempts before it: zero unless it is the first accepted solution. */
export function gainFromAttempt(
  before: readonly ScoringAttempt[],
  attempt: ScoringAttempt,
  difficultyOf: (problemId: string) => Difficulty | undefined
): number {
  const was = computeScore(before, difficultyOf, 0).rating;
  const now = computeScore([...before, attempt], difficultyOf, 0).rating;
  return now - was;
}

export interface Tier {
  name: string;
  /** Rating needed to reach it. */
  min: number;
}

/**
 * Named steps on the rating. With fifteen problems the most anyone can earn is 370, so the top step sits just under that.
 * Raise these as problems are added.
 */
export const TIERS: readonly Tier[] = [
  { name: 'Newcomer', min: 0 },
  { name: 'Pupil', min: 30 },
  { name: 'Specialist', min: 90 },
  { name: 'Expert', min: 180 },
  { name: 'Master', min: 300 },
];

export interface TierProgress {
  tier: Tier;
  next: Tier | null;
  /** Rating still needed for the next tier. Zero at the top. */
  toNext: number;
  /** How far through the current tier, 0 to 1. One at the top. */
  share: number;
}

export function tierFor(rating: number): TierProgress {
  const r = Math.max(0, rating);
  let index = 0;
  for (let i = 0; i < TIERS.length; i++) if (r >= TIERS[i].min) index = i;
  const tier = TIERS[index];
  const next = TIERS[index + 1] ?? null;
  if (!next) return { tier, next: null, toNext: 0, share: 1 };
  return { tier, next, toNext: next.min - r, share: (r - tier.min) / (next.min - tier.min) };
}

/** Position of a rating's tier in TIERS: 0 for Newcomer up to the last for Master. */
export function tierIndex(rating: number): number {
  return TIERS.indexOf(tierFor(rating).tier);
}
