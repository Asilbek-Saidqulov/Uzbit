import React from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import type { AppTab } from '../lib/routes';
import { currentSectionTab } from '../lib/navGroups';
import { EASE_EXIT, EASE_PROOF, TRANSITION_LAYOUT } from '../ui/motion';

export interface LessonCrumbs {
  trackTitle: string;
  lessonTitle: string;
}

interface BreadcrumbProps {
  activeTab: AppTab;
  onNavigateTab: (tab: AppTab) => void;
  graphExpression?: string;
  lesson?: LessonCrumbs;
  /** Tools in the current section, shown on the right of the same row. */
  sectionTabs?: { id: AppTab; label: string }[];
}

export interface CrumbSpec {
  label: string;
  /** Tab to navigate to. Omitted for the current page and for plain text. */
  tab?: AppTab;
}

export interface BreadcrumbTrail {
  items: CrumbSpec[];
}

/**
 * Plain-language breadcrumb for each page. The last item is the current page.
 * The "Home" link before the trail already goes to the home page.
 * Pages that need no trail (home, log in, sign up) return no items.
 */
export function getBreadcrumbTrail(activeTab: AppTab, graphExpression?: string, lesson?: LessonCrumbs): BreadcrumbTrail {
  switch (activeTab) {
    case 'dashboard':
      return { items: [{ label: 'Dashboard' }] };
    case 'profile':
      return { items: [{ label: 'Dashboard', tab: 'dashboard' }, { label: 'Profile' }] };
    case 'graphing':
      return { items: [{ label: 'Explore', tab: 'graphing' }, { label: graphExpression ? `Graph: ${graphExpression}` : 'Graph' }] };
    case 'geometry':
      return { items: [{ label: 'Explore', tab: 'geometry' }, { label: 'Geometry' }] };
    case 'threed':
      return { items: [{ label: 'Explore', tab: 'threed' }, { label: '3D shapes' }] };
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

export const Breadcrumb: React.FC<BreadcrumbProps> = ({ activeTab, onNavigateTab, graphExpression, lesson, sectionTabs = [] }) => {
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
          className="sticky top-14 z-40 border-b border-line bg-canvas"
        >
          <div className="container-shell flex flex-wrap items-center justify-between gap-x-6 gap-y-0">
            <nav aria-label="Breadcrumb" className="min-w-0">
              <ol className="label flex h-10 items-center gap-2.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <li className="flex shrink-0 items-center">
                  <button type="button" onClick={() => onNavigateTab('overview')} className="link cursor-pointer" aria-label="Home">
                    Home
                  </button>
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
                          className={`max-w-[200px] select-text truncate normal-case tracking-normal sm:max-w-[320px] ${
                            isCurrent ? '!text-ink' : ''
                          }`}
                          aria-current={isCurrent ? 'page' : undefined}
                        >
                          {crumb.label}
                        </span>
                      ) : (
                        <button type="button" onClick={() => onNavigateTab(crumb.tab!)} className="link max-w-[160px] cursor-pointer truncate sm:max-w-none">
                          {crumb.label}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ol>
            </nav>

            {sectionTabs.length > 0 && (
              <LayoutGroup id="breadcrumb-section-tabs">
                <nav aria-label="Tools in this section" className="-mx-[0.7rem] flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {sectionTabs.map((t) => {
                    const isActive = currentTool === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onNavigateTab(t.id)}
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
                      </button>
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
