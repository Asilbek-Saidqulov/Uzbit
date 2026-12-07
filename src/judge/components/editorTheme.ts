import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import type { Extension } from '@codemirror/state';

/*
 * The editor's colours: bone on obsidian. Keywords take the one accent, literals take ochre,
 * and structure is carried by weight and italics rather than by a rainbow.
 */
const BONE = '#F4F3EF';
const MUTED = '#9A978F';
const FAINT = '#6E6B64';
const VERMILION = '#FF7A57'; // the accent, lifted a little so small text stays above 4.5:1
const OCHRE = '#D9B26B';

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword], color: VERMILION },
  { tag: [t.string, t.special(t.string), t.regexp], color: OCHRE },
  { tag: [t.number, t.bool, t.null, t.atom], color: OCHRE },
  { tag: [t.comment, t.lineComment, t.blockComment], color: FAINT, fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: BONE, fontWeight: '600' },
  { tag: [t.typeName, t.className, t.namespace], color: BONE, fontStyle: 'italic' },
  { tag: [t.definition(t.variableName), t.variableName, t.propertyName, t.name], color: BONE },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: MUTED },
  { tag: [t.meta, t.processingInstruction], color: MUTED },
  { tag: t.invalid, color: VERMILION, textDecoration: 'underline wavy' },
]);

const theme = EditorView.theme(
  {
    '&': { color: BONE, backgroundColor: 'transparent' },
    '.cm-content': { caretColor: '#F2461E' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#F2461E', borderLeftWidth: '2px' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'rgba(244, 243, 239, 0.16)',
    },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'transparent',
      outline: '1px solid rgba(244, 243, 239, 0.55)',
    },
    '.cm-nonmatchingBracket': { color: VERMILION, textDecoration: 'underline wavy' },
    '.cm-searchMatch': { backgroundColor: 'rgba(217, 178, 107, 0.28)', outline: 'none' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'rgba(242, 70, 30, 0.35)' },
    '.cm-selectionMatch': { backgroundColor: 'rgba(244, 243, 239, 0.1)' },
    '.cm-panels': { backgroundColor: '#161513', color: BONE, borderColor: '#2A2825' },
    '.cm-panels input, .cm-panels button': { fontFamily: 'inherit' },
    '.cm-tooltip': { backgroundColor: '#161513', border: '1px solid #3a3834', color: BONE, borderRadius: '0' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#F4F3EF', color: '#12110F' },
    '.cm-completionIcon': { opacity: '0.5' },
    '.cm-foldPlaceholder': { backgroundColor: 'transparent', border: '1px solid #3a3834', color: MUTED },
  },
  { dark: true }
);

/** Replaces the stock One Dark theme. */
export const uzbitTheme: Extension = [theme, syntaxHighlighting(highlight)];
