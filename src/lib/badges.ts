/** Badges are worked out from the public numbers alone, so anyone can see them on a profile. */

export interface BadgeInput {
  solved: number;
  lessonsDone: number;
  /** When the account was made, as an ISO date. */
  createdAt: string;
  totalProblems: number;
  totalLessons: number;
}

export interface Badge {
  id: string;
  label: string;
  /** What to do to earn it, shown while it is locked. */
  hint: string;
  earned: boolean;
}

export function badgesFor(input: BadgeInput): Badge[] {
  const { solved, lessonsDone, totalProblems, totalLessons } = input;
  const joined = new Date(input.createdAt);
  const year = joined.getFullYear();
  const joinedIn2026 = Number.isFinite(year) && year >= 2000 && year <= 2026;
  return [
    { id: 'first-lesson', label: 'First lesson', hint: 'Finish a lesson', earned: lessonsDone >= 1 },
    { id: 'ten-lessons', label: 'Ten lessons', hint: 'Finish 10 lessons', earned: lessonsDone >= 10 },
    { id: 'all-lessons', label: 'Every lesson', hint: `Finish all ${totalLessons} lessons`, earned: totalLessons > 0 && lessonsDone >= totalLessons },
    { id: 'first-solve', label: 'First solve', hint: 'Solve a problem', earned: solved >= 1 },
    { id: 'five-solved', label: 'Five solved', hint: 'Solve 5 problems', earned: solved >= 5 },
    { id: 'all-problems', label: 'Every problem', hint: `Solve all ${totalProblems} problems`, earned: totalProblems > 0 && solved >= totalProblems },
    { id: 'founding', label: 'Founding member', hint: 'Joined in 2026', earned: joinedIn2026 },
  ];
}
