import React from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { PAGE_PATHS, type AppTab } from '../lib/routes';
import { currentSectionTab } from '../lib/navGroups';
import { EASE_EXIT, EASE_PROOF, TRANSITION_LAYOUT } from '../ui/motion';

export interface LessonCrumbs {
  trackTitle: string;
  lessonTitle: string;
}

interface BreadcrumbProps {
  activeTab: AppTab;
  /** @deprecated Crumbs and tabs are real links now and navigate on their own. Kept so existing callers still compile. */
  onNavigateTab?: (tab: AppTab) => void;
  graphExpression?: string;
  lesson?: LessonCrumbs;
  /** Tools in the current section, shown on the right of the same row. */
  sectionTabs?: { id: AppTab; label: string }[];
}

export interface CrumbSpec {
  label: string;
  /** Tab to link to. Omitted for the current page and for plain text. */
  tab?: AppTab;
}

export interface BreadcrumbTrail {
  items: CrumbSpec[];
}

/**
 * The address a tab lives at. Pages that have no address of their own go to their parent.
 * (This mirrors pathForTab in App.tsx; move both into lib/routes.ts when convenient.)
 */
const hrefFor = (tab: AppTab): string => {
  if (tab === 'lesson' || tab === 'track') return PAGE_PATHS.curriculum;
  if (tab === 'profile') return PAGE_PATHS.dashboard;
  return PAGE_PATHS[tab];
};

/**
 * Plain-language breadcrumb for each page. The last item is the current page.
 * The "Home" link before the trail already goes to the home page.
 * Pages that need no trail (home, log in, sign up) return no items.
 */
export function getBreadcrumbTrail(activeTab: AppTab, graphExpression?: string, lesson?: LessonCrumbs): BreadcrumbTrail {
  switch (activeTab) {
    case 'dashboard':
      return { items: [{ label: 'Dashboard' }] };
    case 'leaderboard':
      return { items: [{ label: 'Leaderboard' }] };
    case 'profile':
      return { items: [{ label: 'Dashboard', tab: 'dashboard' }, { label: 'Profile' }] };
    case 'graphing':
      return { items: [{ label: 'Explore', tab: 'graphing' }, { label: graphExpression ? `Graph: ${graphExpression}` : 'Graph' }] };
    case 'geometry':
      return { items: [{ label: 'Explore', tab: 'geometry' }, { label: 'Geometry' }] };
    case 'code':
      return { items: [{ label: 'Coding', tab: 'code' }, { label: 'Workspace' }] };
    case 'reference':
      return { items: [{ label: 'Learn', tab: 'reference' }, { label: 'Formulas' }] };
    case 'lesson':
      return {
        items: [
          { label: 'Learn', tab: 'curriculum' },
          ...(lesson ? [{ label: lesson.trackTitle }, { label: lesson.lessonTitle }] : []),
        ],
      };
    case 'curriculum':
    case 'track':
      return { items: [{ label: 'Learn', tab: 'curriculum' }, { label: 'Learning paths' }] };
    case 'overview':
    case 'login':
    case 'signup':
    default:
      return { items: [] };
  }
}

export const Breadcrumb: React.FC<BreadcrumbProps> = ({ activeTab, graphExpression, lesson, sectionTabs = [] }) => {
  const { items } = getBreadcrumbTrail(activeTab, graphExpression, lesson);
  const currentTool = currentSectionTab(activeTab);

  return (
    <AnimatePresence initial={false}>
      {items.length > 0 && (
        <motion.div
          key="breadcrumb-bar"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0, transition: { duration: 0.34, ease: EASE_PROOF } }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.16, ease: EASE_EXIT } }}
          // Sits directly under the masthead; the colour follows the paper / night switch at the same pace as the header.
          className="sticky top-(--header-h) z-40 border-b border-line bg-canvas transition-colors duration-500 ease-(--ease)"
        >
          <div className="container-shell flex flex-wrap items-center justify-between gap-x-6 gap-y-0">
            <nav aria-label="Breadcrumb" className="min-w-0">
              <ol className="label flex h-10 items-center gap-2.5 overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden">
                <li className="flex shrink-0 items-center">
                  <Link to={PAGE_PATHS.overview} className="link">
                    Home
                  </Link>
                </li>
                {items.map((crumb, idx) => {
                  const isCurrent = idx === items.length - 1;
                  return (
                    <li key={`${idx}-${crumb.label}`} className="flex shrink-0 items-center gap-2.5">
                      <span aria-hidden="true" className="text-line">
                        /
                      </span>
                      {isCurrent || !crumb.tab ? (
                        <span
                          className={`max-w-50 select-text truncate normal-case tracking-normal sm:max-w-[320px] ${isCurrent ? 'text-ink!' : ''
                            }`}
                          aria-current={isCurrent ? 'page' : undefined}
                        >
                          {crumb.label}
                        </span>
                      ) : (
                        <Link to={hrefFor(crumb.tab)} className="link max-w-40 truncate sm:max-w-none">
                          {crumb.label}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ol>
            </nav>

            {sectionTabs.length > 0 && (
              <LayoutGroup id="breadcrumb-section-tabs">
                <nav aria-label="Tools in this section" className="mx-[-0.7rem] flex overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden">
                  {sectionTabs.map((t) => {
                    const isActive = currentTool === t.id;
                    return (
                      <Link
                        key={t.id}
                        to={hrefFor(t.id)}
                        aria-current={isActive ? 'page' : undefined}
                        className="tab tab-motion"
                      >
                        {t.label}
                        {isActive && (
                          <motion.span
                            layoutId="section-tab-rule"
                            aria-hidden="true"
                            transition={TRANSITION_LAYOUT}
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-ink"
                          />
                        )}
                      </Link>
                    );
                  })}
                </nav>
              </LayoutGroup>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};