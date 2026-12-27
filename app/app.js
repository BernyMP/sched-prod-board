import { fetchIncidents, ack } from './api.js';

const REFRESH_INTERVAL_MS = 2000;

const board = document.querySelector('[data-testid="board"]');
const list = document.querySelector('[data-testid="incident-list"]');
let loader = document.querySelector('[data-testid="loader"]');
let emptyEl = null;

const acked = new Map();
const ackPending = new Set();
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

function createActionNode(id) {
  if (acked.has(id)) {
    const mark = document.createElement('span');
    mark.className = 'acked';
    mark.dataset.testid = 'acked';
    mark.textContent = 'Acked';
    return mark;
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ack-btn';
  button.dataset.testid = 'ack';
  button.disabled = ackPending.has(id);
  button.textContent = ackPending.has(id) ? 'Acking…' : 'Ack';
  return button;
}

function createRow(incident) {
  const li = document.createElement('li');
  li.dataset.testid = 'incident-row';
  li.dataset.id = incident.id;
  li.className = `row ${incident.severity}${acked.has(incident.id) ? ' is-acked' : ''}`;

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

  const actionSlot = document.createElement('span');
  actionSlot.className = 'action';
  actionSlot.append(createActionNode(incident.id));

  li.append(idSpan, sevSpan, whatSpan, timeEl, actionSlot);
  return li;
}

function syncRowAction(row, id) {
  const actionSlot = row.querySelector('.action');
  if (!actionSlot) return;
  row.classList.toggle('is-acked', acked.has(id));
  actionSlot.replaceChildren(createActionNode(id));
}

function render(incidents) {
  if (loader) {
    loader.remove();
    loader = null;
  }

  if (incidents.length === 0) {
    list.hidden = true;
    list.replaceChildren();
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
    const row = existingById.get(incident.id) ?? createRow(incident);
    const currentAtIdx = list.children[idx] ?? null;
    if (currentAtIdx !== row) {
      list.insertBefore(row, currentAtIdx);
    }
  });

  for (const [id, row] of existingById) {
    if (!keepIds.has(id)) {
      row.remove();
    }
  }
}

list.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-testid="ack"]');
  if (!button) return;
  const row = button.closest('[data-testid="incident-row"]');
  const id = row?.dataset.id;
  if (!id || acked.has(id) || ackPending.has(id)) return;

  ackPending.add(id);
  syncRowAction(row, id);
  try {
    const reply = await ack(id);
    acked.set(id, reply);
  } catch (err) {
    console.error('ack failed', id, err);
  } finally {
    ackPending.delete(id);
    syncRowAction(row, id);
  }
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
