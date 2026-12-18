import { boardRow, commonFields, maxBytes, mergeCatalog, mosfetFields, readBom, readCatalog, requireValue, resistorFields } from './input.js';
import { rank } from './checks.js';
import { padDiagram } from './pads.js';

const $ = id => document.getElementById(id);
const typeLabel = { resistor: 'Resistor', mosfet: 'MOSFET' };
const verdictLabel = { matches: 'Matches stated checks', unknown: 'Needs evidence', incompatible: 'Incompatible' };
const checkLabel = { pass: 'Pass', fail: 'Fail', unknown: 'Unknown' };
const editor = $('editor');
let curated = [], custom = [], bom = [], evaluations = [];
let boardIndex = 0, selected = '', item;
let importBom = 0, importCatalog = 0;
let ready = false;
let editSession = null;

function node(tag, className, ...contents) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  result.append(...contents.flat().filter(value => value !== undefined && value !== null));
  return result;
}
function button(content, handler, className = '') {
  const result = node('button', className, content);
  result.type = 'button';
  result.addEventListener('click', handler);
  return result;
}
function link(url, label) {
  const item = node('a', 'source-link', label);
  item.href = url;
  item.title = new URL(url).hostname;
  item.target = '_blank';
  item.rel = 'noopener noreferrer';
  return item;
}
function announce(message, error = false) {
  $('status').textContent = message;
  $('status').classList.toggle('error', error);
}
function focusSelected(root) {
  root.querySelector('[aria-pressed="true"]')?.focus();
}
function renderBoard() {
  $('row-count').textContent = String(bom.length);
  $('board-list').replaceChildren(...bom.map((row, index) => {
    const content = [node('strong', '', row.reference),
      node('span', '', row.original_mpn ?? row.value ?? typeLabel[row.kind] ?? 'Requirements incomplete')];
    const control = button(content, () => { selectBoard(index); focusSelected($('board-list')); }, 'line board-line');
    control.setAttribute('aria-pressed', String(index === boardIndex));
    return control;
  }));
}
function activeCatalog() {
  return mergeCatalog(curated, custom);
}
function visibleCandidates() {
  const needle = $('search').value.trim().toLowerCase();
  const verdict = $('filter').value;
  const family = bom[boardIndex]?.kind;
  return evaluations.filter(row => (verdict === 'all' || verdict === row.verdict) &&
    (needle || !family || row.part.kind === family) &&
    (!needle || [row.part.mpn, row.part.manufacturer].some(value => value?.toLowerCase().includes(needle))));
}
function renderCandidates() {
  const visible = visibleCandidates();
  $('export-list').disabled = !visible.length;
  $('part-count').textContent = String(visible.length);
  $('candidate-list').replaceChildren(...(visible.length ? visible.map(row => {
    const content = [node('strong', '', row.part.mpn), node('span', '', row.part.manufacturer ?? 'Manufacturer unspecified'),
      node('span', 'chip ' + row.verdict, verdictLabel[row.verdict])];
    const control = button(content, () => { selected = row.part.id; renderCandidates(); renderDetail(); focusSelected($('candidate-list')); }, 'line part-line');
    control.setAttribute('aria-pressed', String(row.part.id === selected));
    return control;
  }) : [node('p', 'empty', 'No candidates match the filters.')]));
}

function table(checks) {
  const head = node('thead', '', node('tr', '', ['Check', 'Result', 'Board requires', 'Candidate evidence'].map(text => {
    const label = node('th', '', text);
    label.scope = 'col';
    return label;
  })));
  const body = node('tbody', '', checks.map(row => {
    const title = node('th', '', node('strong', '', row.label), node('p', 'check-help', row.explanation));
    title.scope = 'row';
    return node('tr', '', title, node('td', 'row-result', node('span', 'chip ' + row.status, checkLabel[row.status])),
      node('td', '', row.required), node('td', '', row.available));
  }));
  const wrapped = node('div', 'table-scroll', node('table', '', head, body));
  wrapped.tabIndex = 0;
  wrapped.setAttribute('role', 'region');
  wrapped.setAttribute('aria-label', 'Scrollable compatibility checks');
  return wrapped;
}
function renderDetail() {
  const board = bom[boardIndex];
  item = evaluations.find(row => row.part.id === selected);
  $('edit').disabled = !board;
  $('export').disabled = !item;
  if (!board || !item) {
    $('detail').replaceChildren(node('p', 'empty', 'Select a BOM row and a candidate to review.'));
    return;
  }
  const { part, checks, verdict } = item;
  const counts = checks.reduce((out, row) => ({ ...out, [row.status]: out[row.status] + 1 }), { pass: 0, fail: 0, unknown: 0 });
  const source = part.source ? node('div', 'source', node('div', 'source-links', link(part.source.datasheet, 'Datasheet'),
    part.source.product ? link(part.source.product, 'Manufacturer part page') : null), node('p', 'hint', part.source.note)) :
    node('p', 'source hint', 'No datasheet reference was supplied.');
  $('detail').replaceChildren(
    node('div', 'comparison-title', node('div', '', node('p', 'hint', board.reference + ' · ' +
      (board.original_mpn ? 'Installed ' + board.original_mpn : 'Original part unspecified')),
    node('h3', '', part.mpn)), node('span', 'chip ' + verdict, verdictLabel[verdict])),
    board.note ? node('p', 'board-note', board.note) : null,
    node('div', 'pins-view', padDiagram(board, part)),
    node('div', 'evidence-summary', node('span', '', counts.pass + ' pass · ' + counts.fail + ' fail · ' + counts.unknown + ' unknown'),
      node('span', '', curated.some(row => row.id === part.id) ? 'Curated datasheet entry' : 'Imported catalog entry')),
    node('p', 'table-hint', 'Scroll to view all evidence columns.'),
    table(checks), source,
    node('p', 'scope', 'The verdict covers the listed requirements and evidence. Circuit and assembly verification remain separate.'));
}
function selectBoard(index, preferred = '') {
  boardIndex = index;
  const board = bom[index];
  evaluations = rank(board, activeCatalog());
  if (board.kind) evaluations = evaluations.filter(row => row.part.kind === board.kind).concat(
    evaluations.filter(row => row.part.kind !== board.kind));
  selected = evaluations.find(row => row.part.id === preferred)?.part.id ??
    evaluations.find(row => row.part.kind === board.kind && row.part.mpn !== board.original_mpn)?.part.id ??
    evaluations[0]?.part.id ?? '';
  $('work-label').textContent = bom.length + (bom.length === 1 ? ' BOM line' : ' BOM lines') + ' · ' +
    activeCatalog().length + ' parts in catalog';
  renderBoard();
  renderCandidates();
  renderDetail();
}

function pinString(pins) {
  return pins ? Object.entries(pins).map(([index, role]) => index + ':' + (role ?? '?')).join(';') : '';
}
function field([name, title], current) {
  const control = name === 'kind' || name === 'channel' ? node('select', '') : node('input', '');
  control.name = name;
  control.id = 'field-' + name;
  if (control.tagName === 'SELECT') {
    const choices = name === 'kind' ? [['', 'Unspecified'], ['mosfet', 'MOSFET'], ['resistor', 'Resistor']] :
      [['', 'Unspecified'], ['n', 'N-channel'], ['p', 'P-channel']];
    for (const [value, label] of choices) {
      const option = node('option', '', label);
      option.value = value;
      control.append(option);
    }
  } else {
    control.type = 'text';
    control.autocomplete = 'off';
    if (name === 'pins') control.placeholder = '1:gate;2:source;3:drain';
  }
  control.value = name === 'pins' ? pinString(current[name]) : current[name] ?? '';
  const label = node('label', '', title);
  label.htmlFor = control.id;
  return node('div', name === 'pins' ? 'full' : '', label, control);
}

function updateEditor() {
  for (const name of ['resistor', 'mosfet']) {
    const region = $(name + '-fields');
    const visible = $('field-kind').value === name;
    region.hidden = !visible;
    region.disabled = !visible;
  }
}
$('edit').addEventListener('click', () => {
  const row = bom[boardIndex];
  editSession = { index: boardIndex, row };
  $('edit-reference').textContent = row.reference + (row.value ? ' · ' + row.value : '');
  $('editor-error').textContent = '';
  $('common-fields').replaceChildren(...commonFields.map(spec => field(spec, row)));
  $('resistor-fields').querySelector('.fields').replaceChildren(...resistorFields.map(spec => field(spec, row)));
  $('mosfet-fields').querySelector('.fields').replaceChildren(...mosfetFields.map(spec => field(spec, row)));
  $('field-kind').addEventListener('change', updateEditor);
  updateEditor();
  editor.showModal();
});
function closeEditor() {
  editSession = null;
  if (editor.open) editor.close();
}
editor.addEventListener('close', () => { if (!editor.open) editSession = null; });
$('cancel').addEventListener('click', closeEditor);
$('edit-form').addEventListener('submit', event => {
  event.preventDefault();
  const session = editSession;
  if (!session || session.index !== boardIndex || session.row !== bom[session.index]) {
    closeEditor();
    announce('The BOM selection changed. Reopen requirements for the current row.', true);
    return;
  }
  const previous = session.row;
  const entered = Object.fromEntries(new FormData(event.currentTarget));
  try {
    const next = boardRow({ reference: previous.reference, quantity: previous.quantity,
      original_mpn: previous.original_mpn, value: previous.value, note: previous.note, ...entered });
    bom[session.index] = next;
    selectBoard(session.index, selected);
    closeEditor();
    announce('Requirements saved.');
  } catch (error) { $('editor-error').textContent = error.message; }
});

$('search').addEventListener('input', renderCandidates);
$('filter').addEventListener('change', renderCandidates);
$('filters').addEventListener('submit', event => event.preventDefault());
async function openFile(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return null;
  requireValue(file.size <= maxBytes, 'Import files can contain up to 1 MB.');
  return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
}
function resetFilters() {
  $('search').value = '';
  $('filter').value = 'all';
}
for (const [name, reader] of [['bom', readBom], ['catalog', readCatalog]]) {
  $(name + '-pick').addEventListener('click', () => { if (ready) $(name + '-file').click(); });
  $(name + '-file').addEventListener('change', async event => {
    const turn = name === 'bom' ? ++importBom : ++importCatalog;
    const current = () => turn === (name === 'bom' ? importBom : importCatalog);
    try {
      const raw = await openFile(event.currentTarget);
      if (raw === null || !current()) return;
      const next = reader(raw);
      if (name === 'bom') {
        closeEditor();
        bom = next;
        resetFilters();
        selectBoard(0);
        announce('BOM loaded.');
      } else {
        mergeCatalog(curated, next);
        custom = next;
        resetFilters();
        if (bom.length) selectBoard(boardIndex, selected);
        announce(custom.length + ' catalog parts loaded.');
      }
    } catch (error) { if (current()) announce(error.message, true); }
  });
}
async function sample() {
  const turn = ++importBom;
  try {
    const response = await fetch('./examples/board.csv');
    if (!response.ok) throw new Error('The sample BOM is unavailable.');
    const raw = await response.text();
    if (turn !== importBom) return;
    const next = readBom(raw);
    closeEditor();
    bom = next;
    resetFilters();
    selectBoard(0, 'bss138ak-q');
    announce('');
  } catch (error) { if (turn === importBom) announce(error.message, true); }
}
$('sample').addEventListener('click', () => { if (ready) sample(); });
$('export').addEventListener('click', () => {
  if (!item) return;
  const report = { version: 1, board: bom[boardIndex], candidate: item.part, verdict: item.verdict, checks: item.checks };
  downloadReport(report, 'pinmargin-review.json');
});
$('export-list').addEventListener('click', () => {
  const candidates = visibleCandidates().map(({ part, verdict, checks }) => ({ candidate: part, verdict, checks }));
  if (!candidates.length) return;
  downloadReport({
    version: 1, board: bom[boardIndex],
    filters: { search: $('search').value.trim(), verdict: $('filter').value },
    candidates,
  }, 'pinmargin-candidates.json');
});
function downloadReport(report, filename) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' }));
  const file = node('a', '');
  file.href = url;
  file.download = filename;
  document.body.append(file);
  file.click();
  file.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

try {
  const response = await fetch('./examples/catalog.json');
  if (!response.ok) throw new Error('The curated catalog is unavailable.');
  curated = readCatalog(await response.text());
  ready = true;
  await sample();
} catch (error) { announce(error.message, true); }
