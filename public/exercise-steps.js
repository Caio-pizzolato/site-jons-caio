import { dom } from './tool-ui.js';
import { iconNode } from './icons.js';

const partMarker = /^([a-z])\)\s+/i;
const matrixPattern = /\[([^\[\]]{1,3000})\]/g;
const matrixLabel = /(?<![\p{L}\p{N}_])((?:[A-Z](?:[⁰¹²³⁴⁵⁶⁷⁸⁹]+|\^\{?\d+\}?)?|escalonada|matriz|\[[A-Z]\](?:\[[A-Z]\])?))\s*=\s*$/iu;
const cellShape = /^[-−+]?\d+(?:[.,]\d+)?(?:\s*\/\s*[-−+]?\d+)?$/u;
const inlinePattern = /([-−+]?\d+)\s*\/\s*([-−+]?\d+)|\*\*\s*(-?\d+)|([=≠→↦∈≤≥∘∞λ∆Δ∅×])/g;

function normalizeCommentary(value) {
  return value.trim()
    .replace(/(\d)\n[ \t]*\n(?=\d)/g,'$1')
    .replace(/([.!?;])\s+(?=[a-z]\)\s)/g,'$1\n\n')
    .replace(/(?<!\n)\n[ \t]*(?=[a-z]\)\s)/g,'\n\n')
    .split(/\n[ \t]*\n+/)
    .map(block => block.replace(/\s*\n\s*/g,' ').trim())
    .filter(Boolean);
}

function fraction(numerator,denominator) {
  const node = dom('span','solution-fraction');
  node.setAttribute('aria-label',numerator+' sobre '+denominator);
  node.append(dom('span','',numerator),dom('span','',denominator));
  return node;
}

function appendInline(root,text) {
  let offset = 0;
  for (const match of text.matchAll(inlinePattern)) {
    root.append(text.slice(offset,match.index));
    if (match[1] !== undefined) root.append(fraction(match[1],match[2]));
    else if (match[3] !== undefined) root.append(dom('sup','solution-power',match[3]));
    else root.append(dom('span','solution-operator',match[4]));
    offset = match.index+match[0].length;
  }
  root.append(text.slice(offset));
}

function paragraph(root,text) {
  const value = text.trim();
  if (!value || /^[.;,]+$/.test(value)) {
    if (value && root.lastElementChild?.matches('.solution-prose')) root.lastElementChild.append(value);
    return;
  }
  const prose = dom('p','solution-prose');
  appendInline(prose,value);
  root.append(prose);
}

function matrix(rows,label) {
  const panel = dom('div','solution-formula');
  if (label) {
    const prefix = dom('span','solution-formula-label');
    appendInline(prefix,label+' =');
    panel.append(prefix);
  }
  const brackets = dom('div','solution-matrix-brackets');
  const table = dom('table','solution-matrix');
  table.setAttribute('aria-label',label ? 'Matriz '+label : 'Matriz');
  const body = dom('tbody');
  for (const row of rows) {
    const line = dom('tr');
    for (const value of row) {
      const cell = dom('td');
      appendInline(cell,value);
      line.append(cell);
    }
    body.append(line);
  }
  table.append(body);
  brackets.append(table);
  panel.append(brackets);
  return panel;
}

function appendCalculations(root,value) {
  let offset = 0;
  let previousWasFormula = false;
  for (const match of value.matchAll(matrixPattern)) {
    const rows = match[1].split(';').map(row => row.split(',').map(cell => cell.trim()));
    const columns = rows[0]?.length || 0;
    if (columns < 2 || columns > 8 || rows.length > 8 ||
      rows.some(row => row.length !== columns || row.some(cell => !cellShape.test(cell)))) continue;
    const prefix = value.slice(offset,match.index);
    const label = prefix.match(matrixLabel);
    const before = label ? prefix.slice(0,label.index) : prefix;
    paragraph(root,previousWasFormula ? before.replace(/^\s*[.;,]\s*/,'') : before);
    root.append(matrix(rows,label?.[1]));
    offset = match.index+match[0].length;
    previousWasFormula = true;
  }
  const remainder = value.slice(offset);
  paragraph(root,previousWasFormula ? remainder.replace(/^\s*[.;,]\s*/,'') : remainder);
}

export function renderExerciseSteps(explanation) {
  const original = String(explanation || '').trim();
  const steps = dom('div','solution-steps');
  const blocks = normalizeCommentary(original);
  if (!blocks.length) {
    steps.append(dom('p','solution-prose','Gabarito indisponível.'));
    return steps;
  }
  for (const [index,block] of blocks.entries()) {
    const part = block.match(partMarker);
    const card = dom('div','solution-step');
    if (part || blocks.length > 1) {
      const marker = dom('span','solution-step-number',part ? part[1] : String(index+1));
      marker.setAttribute('aria-label',part ? 'Item '+part[1] : 'Passo '+(index+1));
      card.append(marker);
    }
    const contents = dom('div','solution-step-content');
    appendCalculations(contents,part ? block.slice(part[0].length) : block);
    card.append(contents);
    steps.append(card);
  }
  const reference = dom('details','solution-original');
  const label = dom('summary','','Texto original do gabarito');
  label.prepend(iconNode('file-text'));
  reference.append(label,dom('p','exercise-solution-text',original));
  steps.append(reference);
  return steps;
}
