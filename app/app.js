import { fetchIncidents, ack } from './api.js';

const REFRESH_INTERVAL_MS = 2000;

const board = document.querySelector('[data-testid="board"]');
const list = document.querySelector('[data-testid="incident-list"]');
const panel = document.querySelector('[data-testid="incident-panel"]');
let loader = document.querySelector('[data-testid="loader"]');
let emptyEl = null;

const incidentsById = new Map();
const acked = new Map();
const ackPending = new Set();
let selectedId = null;
let refreshing = false;

const localTimeFormatter = new Intl.DateTimeFormat(undefined, {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function formatLocalTime(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : localTimeFormatter.format(date);
}

function createRowStatusNode(id) {
  if (acked.has(id)) {
    const mark = document.createElement('span');
    mark.className = 'acked';
    mark.dataset.testid = 'acked';
    mark.textContent = 'Acked';
    return mark;
  }
  const cue = document.createElement('span');
  cue.className = 'row-cue';
  cue.textContent = 'Inspect ›';
  return cue;
}

function createRow(incident) {
  const li = document.createElement('li');
  li.dataset.testid = 'incident-row';
  li.dataset.id = incident.id;
  li.tabIndex = 0;
  li.className = `row ${incident.severity}${acked.has(incident.id) ? ' is-acked' : ''}${selectedId === incident.id ? ' is-selected' : ''}`;

  const idSpan = document.createElement('span');
  idSpan.className = 'id';
  idSpan.textContent = incident.id;

  const sevSpan = document.createElement('span');
  sevSpan.className = 'sev';
  sevSpan.textContent = incident.severity;

  const whatSpan = document.createElement('span');
  whatSpan.className = 'what';
  whatSpan.textContent = `${incident.service} · ${incident.region} · ${incident.summary}`;

  const timeEl = document.createElement('time');
  timeEl.setAttribute('datetime', incident.openedAt);
  timeEl.textContent = formatLocalTime(incident.openedAt);

  const statusSlot = document.createElement('span');
  statusSlot.className = 'action';
  statusSlot.append(createRowStatusNode(incident.id));

  li.append(idSpan, sevSpan, whatSpan, timeEl, statusSlot);
  return li;
}

function syncRowState(id) {
  const row = list.querySelector(`[data-testid="incident-row"][data-id="${CSS.escape(id)}"]`);
  if (!row) return;
  row.classList.toggle('is-acked', acked.has(id));
  row.classList.toggle('is-selected', selectedId === id);
  const statusSlot = row.querySelector('.action');
  if (statusSlot) {
    statusSlot.replaceChildren(createRowStatusNode(id));
  }
}

function renderPanel() {
  if (!selectedId || !incidentsById.has(selectedId)) {
    panel.hidden = true;
    panel.replaceChildren();
    return;
  }

  const incident = incidentsById.get(selectedId);
  const isAcked = acked.has(selectedId);
  const isPending = ackPending.has(selectedId);

  const header = document.createElement('div');
  header.className = 'panel-header';

  const titleWrap = document.createElement('div');
  const title = document.createElement('h2');
  title.className = 'panel-id';
  title.textContent = incident.id;
  const sev = document.createElement('span');
  sev.className = `panel-sev ${incident.severity}`;
  sev.textContent = incident.severity;
  titleWrap.className = 'panel-title-wrap';
  titleWrap.append(title, sev);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'panel-close';
  closeBtn.setAttribute('aria-label', 'Close incident panel');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => {
    const prev = selectedId;
    selectedId = null;
    if (prev) syncRowState(prev);
    renderPanel();
  });

  header.append(titleWrap, closeBtn);

  const summary = document.createElement('p');
  summary.className = 'panel-summary';
  summary.textContent = incident.summary;

  const meta = document.createElement('dl');
  meta.className = 'panel-meta';
  for (const [label, value] of [
    ['Service', incident.service],
    ['Region', incident.region],
    ['Opened', formatLocalTime(incident.openedAt)],
  ]) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    if (label === 'Opened') {
      const timeEl = document.createElement('time');
      timeEl.setAttribute('datetime', incident.openedAt);
      timeEl.textContent = value;
      dd.append(timeEl);
    } else {
      dd.textContent = value;
    }
    meta.append(dt, dd);
  }

  const footer = document.createElement('div');
  footer.className = 'panel-actions';
  if (isAcked) {
    const badge = document.createElement('span');
    badge.className = 'acked';
    badge.textContent = `Acked ${incident.id}`;
    footer.append(badge);
  } else {
    const ackBtn = document.createElement('button');
    ackBtn.type = 'button';
    ackBtn.className = 'ack-btn panel-ack-btn';
    ackBtn.dataset.testid = 'panel-ack';
    ackBtn.disabled = isPending;
    ackBtn.textContent = isPending ? `Acking ${incident.id}…` : `Ack ${incident.id}`;
    ackBtn.addEventListener('click', () => handleAck(incident.id));
    footer.append(ackBtn);
  }

  panel.dataset.id = incident.id;
  panel.replaceChildren(header, summary, meta, footer);
  panel.hidden = false;
}

function selectIncident(id) {
  if (!id || !incidentsById.has(id)) return;
  const prev = selectedId;
  selectedId = id;
  if (prev && prev !== id) syncRowState(prev);
  syncRowState(id);
  renderPanel();
}

async function handleAck(id) {
  if (!id || acked.has(id) || ackPending.has(id)) return;

  ackPending.add(id);
  renderPanel();
  try {
    const reply = await ack(id);
    acked.set(id, reply);
  } catch (err) {
    console.error('ack failed', id, err);
  } finally {
    ackPending.delete(id);
    syncRowState(id);
    renderPanel();
  }
}

function render(incidents) {
  if (loader) {
    loader.remove();
    loader = null;
  }

  if (incidents.length === 0) {
    list.hidden = true;
    list.replaceChildren();
    incidentsById.clear();
    selectedId = null;
    renderPanel();
    if (!emptyEl) {
      emptyEl = document.createElement('p');
      emptyEl.dataset.testid = 'empty';
      emptyEl.className = 'empty';
      emptyEl.textContent = 'No incidents tonight.';
      board.append(emptyEl);
    }
    return;
  }

  if (emptyEl) {
    emptyEl.remove();
    emptyEl = null;
  }
  list.hidden = false;

  const existingById = new Map();
  for (const row of list.querySelectorAll('[data-testid="incident-row"]')) {
    existingById.set(row.dataset.id, row);
  }

  const keepIds = new Set();
  incidents.forEach((incident, idx) => {
    keepIds.add(incident.id);
    incidentsById.set(incident.id, incident);
    const row = existingById.get(incident.id) ?? createRow(incident);
    const currentAtIdx = list.children[idx] ?? null;
    if (currentAtIdx !== row) {
      list.insertBefore(row, currentAtIdx);
    }
  });

  for (const [id, row] of existingById) {
    if (!keepIds.has(id)) {
      row.remove();
      incidentsById.delete(id);
    }
  }
}

list.addEventListener('click', (event) => {
  const row = event.target.closest('[data-testid="incident-row"]');
  if (!row) return;
  selectIncident(row.dataset.id);
});

list.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const row = event.target.closest('[data-testid="incident-row"]');
  if (!row) return;
  event.preventDefault();
  selectIncident(row.dataset.id);
});

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const page = await fetchIncidents();
    render(page.incidents);
  } catch (err) {
    console.error('refresh failed', err);
  } finally {
    refreshing = false;
  }
}

await refresh();
setInterval(refresh, REFRESH_INTERVAL_MS);
