import React, { useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { LESSONS } from '../data/lessons';
import { ALGORITHMS, runnableCode, type Algorithm } from '../data/algorithms';
import { NO_ANSWERS, recommendTechnique, type TechniqueAnswers } from '../recommend';
import type { Language } from '../types';
import { LANGUAGE_META } from '../types';
import { EASE_EXIT, EASE_PROOF, TRANSITION_LAYOUT, collapseVariants, viewVariants } from '@/ui/motion';

interface LearnPanelProps {
  onTry: (language: Language, code: string) => void;
  onOpenProblem: (problemId: string) => void;
  initialSection?: 'lessons' | 'algorithms' | 'guide';
}

const CODE_LANGS: Language[] = ['python', 'javascript'];
const ALGO_LANGS: Language[] = ['python', 'javascript', 'cpp'];

function CodeBlock({ code, language, onTry }: { code: string; language: Language; onTry?: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard may be blocked; the code is still visible */
    }
  };
  return (
    <div className="overflow-hidden border border-line bg-panel">
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
        <span className="label tabular-nums">{LANGUAGE_META[language].file}</span>
        <div className="flex items-center gap-1">
          <button type="button" onClick={copy} className="btn btn-ghost btn-sm">
            {copied ? 'Copied' : 'Copy'}
          </button>
          {onTry && (
            <button type="button" onClick={onTry} className="btn btn-ghost btn-sm">
              Try it
            </button>
          )}
        </div>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[12.5px] leading-[1.6] tabular-nums">{code}</pre>
    </div>
  );
}

function LanguageTabs({ value, onChange, options = CODE_LANGS }: { value: Language; onChange: (l: Language) => void; options?: Language[] }) {
  return (
    <div className="-mx-[0.7rem] flex">
      {options.map((l) => (
        <button key={l} type="button" onClick={() => onChange(l)} aria-pressed={value === l} className="tab">
          {LANGUAGE_META[l].label}
        </button>
      ))}
    </div>
  );
}

const GUIDE_QUESTIONS: { key: keyof TechniqueAnswers; label: string }[] = [
  { key: 'smallInput', label: 'Is the input small (about 1000 items or fewer)?' },
  { key: 'graph', label: 'Is the input a graph, a grid, or a set of connections?' },
  { key: 'weighted', label: 'Do the connections have lengths or costs?' },
  { key: 'mergeGroups', label: 'Do you join groups and ask whether two items are together?' },
  { key: 'sorted', label: 'Is the input already sorted?' },
  { key: 'bestOrCount', label: 'Do you need a minimum, a maximum, or the best value?' },
  { key: 'subarray', label: 'Are you asked about a block of neighbouring elements?' },
  { key: 'choices', label: 'Does each decision depend on earlier decisions, with the same smaller cases coming back?' },
  { key: 'capacity', label: 'Is there a weight or capacity limit on what you can choose?' },
  { key: 'mod', label: 'Is the answer taken modulo a number, or is the exponent huge?' },
  { key: 'primes', label: 'Do you work with primes?' },
  { key: 'divisibility', label: 'Do you need a common divisor or a simplified fraction?' },
  { key: 'nesting', label: 'Must things close in reverse order, like brackets?' },
];

function TechniqueGuide({ onOpen }: { onOpen: (id: string) => void }) {
  const [answers, setAnswers] = useState<TechniqueAnswers>(NO_ANSWERS);
  const advice = recommendTechnique(answers);
  const alg = ALGORITHMS.find((a) => a.id === advice.algorithmId);
  return (
    <div className="grid gap-10 lg:grid-cols-12">
      <div className="flex flex-col gap-4 lg:col-span-7">
        <p className="max-w-[56ch] text-muted">
          Answer what you know about the problem. Leave a question on No if you are not sure. The guide suggests one technique and says when not to use it.
        </p>
        <div className="border-b border-line">
          {GUIDE_QUESTIONS.map((q) => (
            <div key={q.key} className="flex items-center justify-between gap-4 border-t border-line py-3">
              <span className="text-[0.92rem]">{q.label}</span>
              <div className="-mx-[0.7rem] flex shrink-0">
                {[true, false].map((v) => (
                  <button key={String(v)} type="button" aria-pressed={answers[q.key] === v} onClick={() => setAnswers({ ...answers, [q.key]: v })} className="tab">
                    {v ? 'Yes' : 'No'}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-4 border-t border-ink pt-6 lg:sticky lg:top-0 lg:col-span-5 lg:self-start">
        <span className="label">Suggested technique</span>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={alg?.id ?? 'none'}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.28, ease: EASE_PROOF } }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.14, ease: EASE_EXIT } }}
            className="flex flex-col gap-4"
          >
            <span className="display text-[2.2rem]">{alg?.name}</span>
            <p className="leading-relaxed">{advice.reason}</p>
            <p className="leading-relaxed text-muted">
              <span className="font-semibold text-ink">Don't use it if: </span>
              {advice.dontUse}
            </p>
            {alg && (
              <button type="button" onClick={() => onOpen(alg.id)} className="btn btn-secondary self-start">
                Open {alg.name}
              </button>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

export const LearnPanel: React.FC<LearnPanelProps> = ({ onTry, onOpenProblem, initialSection = 'lessons' }) => {
  const [section, setSection] = useState<'lessons' | 'algorithms' | 'guide'>(initialSection);
  const [openLesson, setOpenLesson] = useState<string | null>(LESSONS[0].id);
  const [openAlgorithm, setOpenAlgorithm] = useState<string | null>(null);
  const [lessonLang, setLessonLang] = useState<Language>('python');
  const [algoLang, setAlgoLang] = useState<Language>('python');

  return (
    <div className="flex flex-1 flex-col gap-8 overflow-y-auto p-6 sm:p-8">
      <LayoutGroup id="jw-learn-sections">
        <div className="-mx-[0.7rem] flex border-b border-line">
          {(['lessons', 'algorithms', 'guide'] as const).map((s) => {
            const active = section === s;
            return (
              <button key={s} type="button" onClick={() => setSection(s)} aria-pressed={active} className="tab tab-motion">
                {s === 'guide' ? 'Which technique?' : s}
                {active && (
                  <motion.span
                    layoutId="jw-learn-section-rule"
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

      <AnimatePresence mode="wait" initial={false}>
        {section === 'lessons' && (
          <motion.div
            key="learn-lessons"
            variants={viewVariants}
            initial="initial"
            animate="enter"
            exit="exit"
            className="border-b border-line"
          >
            {LESSONS.map((lesson, li) => {
              const open = openLesson === lesson.id;
              const example = lesson.example[lessonLang] ?? lesson.example.python!;
              const exampleLang = lesson.example[lessonLang] ? lessonLang : 'python';
              return (
                <div key={lesson.id} className="border-t border-line">
                  <button
                    type="button"
                    onClick={() => setOpenLesson(open ? null : lesson.id)}
                    aria-expanded={open}
                    className="row-proof grid w-full cursor-pointer grid-cols-[2.5rem_1fr_auto] items-baseline gap-3 py-5 text-left"
                  >
                    <span className="label tabular-nums">{String(li + 1).padStart(2, '0')}</span>
                    <span>
                      <span className="display block text-[1.6rem]">{lesson.title}</span>
                      <span className="mt-1 block text-[0.92rem] text-muted">{lesson.summary}</span>
                    </span>
                    <span aria-hidden="true" className={`label !text-ink transition-transform duration-500 ease-[var(--ease)] ${open ? 'rotate-45' : ''}`}>
                      +
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {open && (
                      <motion.div
                        key="lesson-body"
                        variants={collapseVariants}
                        initial="initial"
                        animate="enter"
                        exit="exit"
                        className="overflow-hidden"
                      >
                        <div className="flex max-w-3xl flex-col gap-6 pb-8 pl-[2.5rem] sm:pl-[3.4rem]">
                          {lesson.sections.map((s) => (
                            <div key={s.heading} className="flex flex-col gap-2">
                              <h4 className="label !text-ink">{s.heading}</h4>
                              {s.paragraphs.map((p, i) => (
                                <p key={i} className="leading-relaxed">
                                  {p}
                                </p>
                              ))}
                            </div>
                          ))}
                          <div className="flex flex-col gap-2">
                            <div className="flex items-center justify-between">
                              <span className="label !text-ink">Example</span>
                              <LanguageTabs value={lessonLang} onChange={setLessonLang} />
                            </div>
                            <CodeBlock code={example} language={exampleLang} onTry={() => onTry(exampleLang, example)} />
                          </div>
                          {lesson.practice && (
                            <button type="button" onClick={() => onOpenProblem(lesson.practice!)} className="btn btn-secondary self-start">
                              Practice this in a problem
                            </button>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </motion.div>
        )}

        {section === 'algorithms' && (
          <motion.div
            key="learn-algorithms"
            variants={viewVariants}
            initial="initial"
            animate="enter"
            exit="exit"
            className="border-b border-line"
          >
            {ALGORITHMS.map((alg: Algorithm) => {
              const open = openAlgorithm === alg.id;
              const { code, language: codeLang } = runnableCode(alg, algoLang);
              return (
                <div key={alg.id} className="border-t border-line">
                  <button
                    type="button"
                    onClick={() => setOpenAlgorithm(open ? null : alg.id)}
                    aria-expanded={open}
                    className="row-proof grid w-full cursor-pointer gap-x-6 gap-y-2 py-5 text-left lg:grid-cols-[minmax(0,1fr)_14rem_minmax(0,1.2fr)] lg:items-baseline"
                  >
                    <span className="flex flex-col gap-1">
                      <span className="label">{alg.category}</span>
                      <span className="display text-[1.6rem]">{alg.name}</span>
                    </span>
                    <span className="label flex gap-5 tabular-nums">
                      <span>time {alg.time}</span>
                      <span>space {alg.space}</span>
                    </span>
                    <span className="text-[0.92rem] text-muted">{alg.whenToUse}</span>
                  </button>
                  <AnimatePresence initial={false}>
                    {open && (
                      <motion.div
                        key="alg-body"
                        variants={collapseVariants}
                        initial="initial"
                        animate="enter"
                        exit="exit"
                        className="overflow-hidden"
                      >
                        <div className="flex max-w-3xl flex-col gap-6 pb-8">
                          {alg.idea.map((p, i) => (
                            <p key={i} className="leading-relaxed">
                              {p}
                            </p>
                          ))}
                          <div className="flex flex-col gap-2">
                            <span className="label !text-ink">Why it works</span>
                            <p className="leading-relaxed">{alg.whyItWorks}</p>
                          </div>
                          <div className="flex flex-col gap-2">
                            <span className="label !text-ink">Common traps</span>
                            <ul className="flex flex-col">
                              {alg.traps.map((t, i) => (
                                <li key={i} className="grid grid-cols-[2rem_1fr] border-t border-line py-2 leading-relaxed">
                                  <span className="label tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                                  {t}
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="label !text-ink">Implementation</span>
                            <LanguageTabs value={codeLang} onChange={setAlgoLang} options={ALGO_LANGS.filter((l) => alg.code[l])} />
                          </div>
                          <CodeBlock code={code} language={codeLang} onTry={() => onTry(codeLang, code)} />
                          {alg.practice.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {alg.practice.map((pid) => (
                                <button key={pid} type="button" onClick={() => onOpenProblem(pid)} className="btn btn-secondary btn-sm">
                                  Practice problem
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </motion.div>
        )}

        {section === 'guide' && (
          <motion.div key="learn-guide" variants={viewVariants} initial="initial" animate="enter" exit="exit">
            <TechniqueGuide
              onOpen={(id) => {
                setSection('algorithms');
                setOpenAlgorithm(id);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
