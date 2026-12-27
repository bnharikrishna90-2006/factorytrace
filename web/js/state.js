// FactoryTrace reactive client state + RBAC + live API adapter

export const ROLE_PERMS = {
  viewer: { label: 'Viewer (Read-only)', canMcp: false, canDraft: false, canApprove: false, canPurge: false },
  support_analyst: { label: 'Support Analyst', canMcp: true, canDraft: true, canApprove: false, canPurge: false },
  factory_engineer: { label: 'Factory Engineer', canMcp: true, canDraft: true, canApprove: true, canPurge: false },
  admin: { label: 'Admin', canMcp: true, canDraft: true, canApprove: true, canPurge: true },
};

const raw = window.FACTORYTRACE_DATA;

export const state = {
  data: raw,
  view: 'overview',
  factory: 'ALL',
  line: 'ALL',
  windowDays: 28,
  role: 'factory_engineer',
  liveApi: false,
  theme: localStorage.getItem('ft-theme') || 'light',
  // Mutable client copies so Approvals/Rejections/Purges/Audit updates persist across view switches
  tickets: (raw?.tickets || []).map((t) => ({ ...t })),
  auditLog: (raw?.audit_log || []).map((a) => ({ ...a })),
  expiredOpRefs: raw?.kpis?.expired_operator_refs_gt_90d ?? 0,
  purgedTotal: 0,
  // Interactive UI sub-selections
  selectedSqlId: 'Q2',
  selectedTicketId: 'TKT-1001',
  selectedFaultTab: 'batch',
  selectedMcpTool: 'get_device_history',
  uatStates: {},
  // Pipeline chaos lab state
  pipeline: {
    running: true,
    consumerAlive: true,
    kafkaLag: 0,
    seen: raw?.stream_meta?.total_kafka_messages_seen || 0,
    persisted: raw?.stream_meta?.unique_events_persisted || 0,
    duplicates: raw?.stream_meta?.duplicates_deduplicated || 0,
    dlq: raw?.stream_meta?.malformed_dlq_routed || 0,
    late: raw?.stream_meta?.late_events_flagged || 0,
    lastCommittedOffset: raw?.stream_meta?.total_kafka_messages_seen || 0,
    pendingBuffer: [],
    eventIdsSeen: new Set(),
    dlqFeed: [...(raw?.stream_meta?.dlq_samples || [])],
    recentLog: [],
    spikeActive: false,
  },
};

export function perms() {
  return ROLE_PERMS[state.role] || ROLE_PERMS.viewer;
}

export function appendAudit(actor, action, target, details) {
  const entry = {
    audit_id: (state.auditLog[0]?.audit_id || 0) + 1,
    actor,
    action,
    target,
    details,
    created_at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
  };
  state.auditLog.unshift(entry);
  return entry;
}

export function fmtNum(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('en-US');
}

export function fmtPct(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return `${Number(n).toFixed(digits)}%`;
}

export function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function getFilteredDailyLine() {
  const rows = state.data.daily_line || [];
  const allDays = [...new Set(rows.map((r) => r.day))].sort();
  const keepDays = new Set(allDays.slice(-state.windowDays));
  return rows.filter((r) => {
    if (!keepDays.has(r.day)) return false;
    if (state.factory !== 'ALL' && r.factory_id !== state.factory) return false;
    if (state.line !== 'ALL' && r.line_id !== state.line) return false;
    return true;
  });
}

export function getFilteredLines() {
  return (state.data.lines || []).filter((l) => {
    if (state.factory !== 'ALL' && l.factory_id !== state.factory) return false;
    return true;
  });
}

export async function probeLiveApi() {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return false;
    const j = await res.json();
    state.liveApi = j.status === 'ok' && Boolean(j.db_exists);
    return state.liveApi;
  } catch {
    state.liveApi = false;
    return false;
  }
}

export function toast(msg, kind = 'info') {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 3400);
}
