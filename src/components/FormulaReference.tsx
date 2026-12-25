import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { KaTeX } from './KaTeX.tsx';
import { StatePanel } from './StatePanel.tsx';
import { PageBanner } from '../ui/PageBanner.tsx';
import { gsap, useGSAP } from '../ui/gsap.ts';
import { EASE_EXIT, EASE_PROOF, TRANSITION_LAYOUT } from '../ui/motion.ts';

export interface FormulaItem {
  id: string;
  category: 'algebra' | 'geometry' | 'calculus' | 'algorithms' | 'probability' | 'vectors';
  title: string;
  latex: string;
  description: string;
  graphExpression?: string; // If plottable in the Graphing Engine
}

const FORMULAS_DATA: FormulaItem[] = [
  // Algebra
  {
    id: 'quadratic-formula',
    category: 'algebra',
    title: 'Quadratic formula',
    latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
    description: 'Solves any equation of the form ax² + bx + c = 0 for x. The ± gives the two answers.',
    graphExpression: 'y = x^2 - 4'
  },
  {
    id: 'discriminant',
    category: 'algebra',
    title: 'The discriminant',
    latex: '\\Delta = b^2 - 4ac',
    description: 'The part under the square root. Positive: two real answers. Zero: one repeated answer. Negative: no real answers.'
  },
  {
    id: 'vertex-form',
    category: 'algebra',
    title: 'Parabola vertex',
    latex: 'h = -\\frac{b}{2a}, \\quad k = c - \\frac{b^2}{4a}',
    description: 'The turning point (h, k) of the parabola y = ax² + bx + c.',
    graphExpression: 'y = (x - 2)^2 - 1'
  },

  // Geometry
  {
    id: 'pythagoras',
    category: 'geometry',
    title: 'Pythagorean theorem',
    latex: 'c^2 = a^2 + b^2 \\iff c = \\sqrt{a^2 + b^2}',
    description: 'In a right triangle, the square on the longest side equals the sum of the squares on the other two.',
    graphExpression: 'y = \\sqrt{25 - x^2}'
  },
  {
    id: 'triangle-inradius',
    category: 'geometry',
    title: 'Right triangle inradius',
    latex: 'r = \\frac{a + b - c}{2} = \\frac{ab}{a + b + c}',
    description: 'The radius of the largest circle that fits inside a right triangle with legs a and b and longest side c.'
  },
  {
    id: 'circle-metrics',
    category: 'geometry',
    title: 'Circle area and circumference',
    latex: 'A = \\pi r^2, \\quad C = 2\\pi r',
    description: 'Area grows with the square of the radius. The distance around grows in step with the radius.'
  },

  // Calculus
  {
    id: 'derivative-def',
    category: 'calculus',
    title: 'Definition of the derivative',
    latex: "f'(x) = \\lim_{h \\to 0} \\frac{f(x+h) - f(x)}{h}",
    description: 'The slope of a curve at one point, found as the slope between two points that slide together.',
    graphExpression: 'y = 2*x'
  },
  {
    id: 'tangent-line',
    category: 'calculus',
    title: 'Tangent line at a point',
    latex: 'y - f(x_0) = f^{\\prime}(x_0)(x - x_0)',
    description: 'The straight line that touches the curve at x₀ and shares its slope there. Close to x₀ it is a good stand-in for the curve.'
  },
  {
    id: 'ftc',
    category: 'calculus',
    title: 'Fundamental theorem of calculus',
    latex: '\\int_a^b f(x)\\,dx = F(b) - F(a)',
    description: 'Area under a curve and slope are opposites. The integral of f from a to b equals F(b) − F(a), where F is an antiderivative of f.',
    graphExpression: 'y = x^2'
  },

  // Algorithms
  {
    id: 'binary-search',
    category: 'algorithms',
    title: 'Binary search',
    latex: 'T(n) = T(n/2) + O(1) \\implies O(\\log_2 n)',
    description: 'Halve the search range at every step, so a million sorted items take about twenty steps.'
  },
  {
    id: 'merge-sort',
    category: 'algorithms',
    title: 'Merge sort',
    latex: 'T(n) = 2T(n/2) + O(n) \\implies O(n \\log n)',
    description: 'Split in half, sort each half, merge the results. The total work is about n log n steps.'
  },
  {
    id: 'euclidean-gcd',
    category: 'algorithms',
    title: 'Greatest common divisor',
    latex: '\\gcd(a, b) = \\gcd(b, a \\bmod b)',
    description: 'Replace the pair (a, b) with (b, a mod b) until the second number is zero. The first is the answer.'
  },

  // Probability & Combinatorics
  {
    id: 'combinations',
    category: 'probability',
    title: 'Combinations (n choose k)',
    latex: '\\binom{n}{k} = \\frac{n!}{k!(n - k)!}',
    description: 'How many ways there are to choose k things from n when the order does not matter.'
  },
  {
    id: 'bayes',
    category: 'probability',
    title: 'Bayes\' theorem',
    latex: 'P(A \\mid B) = \\frac{P(B \\mid A) \\cdot P(A)}{P(B)}',
    description: 'How to update a belief. The chance of A given B depends on how likely B is when A is true, and how likely A was to begin with.'
  },

  // Vectors & Linear Algebra
  {
    id: 'euclidean-distance-2d',
    category: 'vectors',
    title: 'Distance between vectors',
    latex: '\\|\\mathbf{u} - \\mathbf{v}\\| = \\sqrt{\\sum_{i=1}^n (u_i - v_i)^2}',
    description: 'The straight-line distance between the points u and v.'
  },
  {
    id: 'dot-product',
    category: 'vectors',
    title: 'Dot product',
    latex: '\\mathbf{u} \\cdot \\mathbf{v} = \\sum u_i v_i = \\|\\mathbf{u}\\|\\|\\mathbf{v}\\|\\cos\\theta',
    description: 'Multiply matching parts and add them up. The result is zero exactly when the two vectors are perpendicular.'
  }
];

const CATEGORIES: { id: string; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'algebra', label: 'Algebra' },
  { id: 'geometry', label: 'Geometry' },
  { id: 'calculus', label: 'Calculus' },
  { id: 'algorithms', label: 'Algorithms' },
  { id: 'probability', label: 'Probability' },
  { id: 'vectors', label: 'Vectors' },
];

interface FormulaReferenceProps {
  onPlotInGraphing?: (expression: string) => void;
}

export const FormulaReference: React.FC<FormulaReferenceProps> = ({ onPlotInGraphing }) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const cards = gridRef.current?.querySelectorAll('article');
      if (!cards?.length) return;
      gsap.from(cards, {
        y: 16,
        duration: 0.55,
        stagger: 0.035,
        ease: 'pressProof',
        clearProps: 'transform',
      });
    },
    { scope: gridRef, dependencies: [selectedCategory] },
  );

  const filteredFormulas = useMemo(() => {
    return FORMULAS_DATA.filter((item) => {
      const matchesCategory = selectedCategory === 'all' || item.category === selectedCategory;
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.latex.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [selectedCategory, searchQuery]);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="flex w-full flex-col">
      <PageBanner
        plate="monolith"
        horizon
        compact
        kicker="Learn / Formula library"
        title="Key formulas, explained"
        lead="The formulas that come up most in algorithms, algebra, calculus, and geometry. Copy the LaTeX or plot directly in the grapher."
        aside={
          <label className="flex w-full flex-col gap-2 border border-line bg-slate-950/85 p-5">
            <span className="label text-accent">Search Library</span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Formula, symbol, or keyword…"
              className="field w-full"
            />
          </label>
        }
        footer={
          <div className="flex items-center justify-between gap-4">
            <LayoutGroup id="formula-category-tabs">
              <div className="mx-[-0.7rem] flex overflow-x-auto scrollbar-none [&::-webkit-scrollbar]:hidden">
                {CATEGORIES.map((cat) => {
                  const active = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      aria-pressed={active}
                      className="tab tab-motion shrink-0"
                    >
                      {cat.label}
                      {active && (
                        <motion.span
                          layoutId="formula-cat-rule"
                          aria-hidden="true"
                          transition={TRANSITION_LAYOUT}
                          className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-ink"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </LayoutGroup>
            <span className="label hidden shrink-0 tabular-nums sm:inline" aria-live="polite">
              {filteredFormulas.length} formulas
            </span>
          </div>
        }
      />

      <div className="container-shell py-12">
        <AnimatePresence mode="wait" initial={false}>
          {filteredFormulas.length === 0 ? (
            <motion.div
              key="empty-formulas"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.28, ease: EASE_PROOF } }}
              exit={{ opacity: 0, y: -4, transition: { duration: 0.14, ease: EASE_EXIT } }}
            >
              <StatePanel
                title={searchQuery ? `No formulas match “${searchQuery}”` : 'No formulas in this topic yet'}
                body="Try a topic such as derivative, pythagoras, or quadratic, or clear the search to see everything."
                action={{
                  label: 'Clear search',
                  onClick: () => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                  },
                }}
              />
            </motion.div>
          ) : (
            <motion.div
              ref={gridRef}
              key={selectedCategory}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.34, ease: EASE_PROOF } }}
              exit={{ opacity: 0, y: -4, transition: { duration: 0.15, ease: EASE_EXIT } }}
              className="grid gap-x-14 md:grid-cols-2"
            >
              {filteredFormulas.map((item) => (
                <article
                  key={item.id}
                  className="group flex min-w-0 flex-col justify-between gap-6 border-t border-line py-8 transition-colors duration-500 ease-(--ease) hover:border-ink/45"
                >
                  <div className="flex min-w-0 flex-col gap-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="label">{item.category}</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(item.id, item.latex)}
                        title="Copy LaTeX code"
                        className="label link cursor-pointer text-ink!"
                      >
                        {copiedId === item.id ? 'Copied ✓' : 'Copy LaTeX'}
                      </button>
                    </div>

                    <h2 className="display text-[1.7rem]">{item.title}</h2>

                    <div className="flex min-h-22 items-center overflow-x-auto bg-ink/4.5 px-5 py-5 text-[1.15rem] transition-colors duration-500 ease-(--ease) group-hover:bg-ink/6.5 sm:text-[1.3rem]">
                      <KaTeX math={item.latex} block className="w-full" />
                    </div>

                    <p className="max-w-[52ch] leading-relaxed text-muted">{item.description}</p>
                  </div>

                  {item.graphExpression && onPlotInGraphing && (
                    <button
                      type="button"
                      onClick={() => onPlotInGraphing(item.graphExpression!)}
                      className="label link flex w-fit cursor-pointer items-center gap-2 text-ink!"
                    >
                      Plot in the grapher <span aria-hidden="true" className="btn-arrow btn-arrow-diag">↗</span>
                    </button>
                  )}
                </article>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
