import React from 'react';
import { LayoutGroup, motion } from 'motion/react';
import type { NavGroup } from '../lib/navGroups';
import type { AppTab } from '../lib/routes';
import { TRANSITION_LAYOUT } from '../ui/motion';

interface MobileNavProps {
  groups: NavGroup[];
  activeTab: AppTab;
  onSelect: (tab: AppTab) => void;
}

/** Bottom bar for phones, where the header has no room for navigation. Words only, one rule marks the current page. */
export const MobileNav: React.FC<MobileNavProps> = ({ groups, activeTab, onSelect }) => (
  <nav
    aria-label="Main"
    className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-canvas sm:hidden"
    style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
  >
    <LayoutGroup id="mobile-nav">
      <ul className="mx-auto flex max-w-md items-center justify-between px-2">
        {groups.map((group) => {
          const active = group.tabs.includes(activeTab);
          return (
            <li key={group.id} className="shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => onSelect(group.tabs[0])}
                aria-current={active ? 'page' : undefined}
                className={`label relative flex h-14 items-center justify-center px-1.5 !text-[0.6rem] !tracking-[0.06em] transition-colors duration-500 min-[400px]:px-2 min-[400px]:!text-[0.65625rem] min-[400px]:!tracking-[0.1em] ${
                  active ? '!text-ink' : 'hover:text-ink'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-nav-rule"
                    aria-hidden="true"
                    transition={TRANSITION_LAYOUT}
                    className="absolute inset-x-1.5 top-[-1px] h-px bg-ink"
                  />
                )}
                {group.label}
              </motion.button>
            </li>
          );
        })}
      </ul>
    </LayoutGroup>
  </nav>
);
