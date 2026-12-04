import React from 'react';
import type { NavGroup } from '../lib/navGroups';
import type { AppTab } from '../lib/routes';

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
    <ul className="mx-auto grid max-w-md grid-cols-4">
      {groups.map((group) => {
        const active = group.tabs.includes(activeTab);
        return (
          <li key={group.id}>
            <button
              type="button"
              onClick={() => onSelect(group.tabs[0])}
              aria-current={active ? 'page' : undefined}
              className={`label relative flex h-14 w-full items-center justify-center transition-colors duration-500 ${
                active ? '!text-ink' : 'hover:text-ink'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute inset-x-3 top-[-1px] h-px bg-ink transition-transform duration-700 ease-[var(--ease)] ${
                  active ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
              {group.label}
            </button>
          </li>
        );
      })}
    </ul>
  </nav>
);
