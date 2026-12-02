import {
  AGENTS, OTHER, STATUS, EVENT_LABEL, createState, applyEvent, agentStatus, activeRunsOf,
  recentRuns, planProgress, toolLabel, activityOf,
} from './state.js';
import { buildStage, updateRobot, setLinkState, setOther, setHologram, firePacket, STATUS_COLOR } from './stage.js';
import { DemoPlayer, DEMO_TEST } from './demo.js';

const MODE = new URLSearchParams(location.search).get('mode') === 'demo' ? 'demo' : 'real';
const STALE_MS = 25_000; // 하트비트가 25초 이상 없으면 연결 상태를 알 수 없음으로 전환

// 공개 화면(GitHub Pages)에는 js/cloud-config.js 가 함께 배포되어 Firebase 에서 읽는다.
// 로컬 서버에는 이 파일이 없으므로 기존처럼 127.0.0.1 서버에서 읽는다.
let CLOUD = null;
try {
  CLOUD = (await import('./cloud-config.js')).default;
} catch {
  CLOUD = null;
}
const CLOUD_PENDING = !!CLOUD && !CLOUD.projectId; // 공개 화면은 배포됐지만 Firebase 연결 전
const FS_BASE = CLOUD ? `https://firestore.googleapis.com/v1/projects/${CLOUD.projectId}/databases/(default)/documents` : '';
const FS_KEY = CLOUD && CLOUD.apiKey ? `?key=${encodeURIComponent(CLOUD.apiKey)}` : '';
const CLOUD_POLL_MS = 5000;
const PC_QUIET_MS = 30 * 60_000; // 진행 중인데 PC 신호가 30분 이상 없으면 안내

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pad = (n) => String(n).padStart(2, '0');
const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const hhmmss = (iso) => (iso ? fmtTime(new Date(iso)) : '-');
const ALL = [...AGENTS, OTHER];
// 내용이 바뀐 경우에만 DOM 을 교체 (애니메이션 재시작·깜빡임 방지)
const _last = {};
const put = new Proxy({}, { set(_, id, html) { if (_last[id] !== html) { _last[id] = html; document.getElementById(id).innerHTML = html; } return true; } });
const nameOf = (key) => (ALL.find((a) => a.key === key) || OTHER).name;
const colorOf = (key, s) => STATUS_COLOR[agentStatus(s, key)];

function dur(fromIso, toIso) {
  if (!fromIso) return '-';
  const ms = (toIso ? Date.parse(toIso) : Date.now()) - Date.parse(fromIso);
  if (ms < 0) return '0초';
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}초`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}분 ${sec % 60}초`;
  return `${Math.floor(m / 60)}시간 ${m % 60}분`;
}
function ago(iso) {
  if (!iso) return '';
  const sec = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (sec < 60) return `${sec}초 전`;
  if (sec < 3600) return `${Math.floor(sec / 60)}분 전`;
  return `${Math.floor(sec / 3600)}시간 전`;
}

// ---------- 상태 ----------
let S = createState();
let config = { plan: null, agentDefinitions: [], testReports: [] };
const conn = { state: MODE === 'demo' ? 'demo' : 'checking', lastHeartbeat: 0, lastEventAt: null, totalStored: 0, serverDown: false };
let stage;

// ---------- 초기화 ----------
document.body.dataset.mode = MODE;
$('demo-banner').hidden = MODE !== 'demo';
$('demo-controls').hidden = MODE !== 'demo';
document.querySelectorAll('.mode-toggle a').forEach((a) => a.classList.toggle('active', a.dataset.mode === MODE));

stage = buildStage($('stage'), AGENTS);

async function loadConfig() {
  try {
    if (CLOUD_PENDING) {
      config = { plan: null, agentDefinitions: [], testReports: [] };
    } else if (CLOUD) {
      const r = await fetch(`${FS_BASE}/cc/config${FS_KEY}`, { cache: 'no-store' });
      if (r.status === 404) config = { plan: null, agentDefinitions: [], testReports: [], notYet: true };
      else {
        if (!r.ok) throw new Error(String(r.status));
        const doc = await r.json();
        config = JSON.parse(doc.fields.json.stringValue);
      }
    } else {
      const r = await fetch('/api/config', { cache: 'no-store' });
      config = await r.json();
    }
  } catch {
    config = { plan: null, agentDefinitions: [], testReports: [], error: true };
  }
  scheduleRender();
}

function ingest(ev, animate) {
  const fx = applyEvent(S, ev);
  if (!animate) return;
  for (const f of fx) {
    if (f.type === 'handoff') firePacket(stage, f.from, f.to, f.back ? '#2fe08a' : '#8fd0ff');
    if (f.type === 'error') firePacket(stage, 'orchestrator', f.agent === 'orchestrator' ? 'hologram' : f.agent, '#ff4f64');
    if (f.type === 'approval') firePacket(stage, f.agent, 'orchestrator', '#ff9f3a');
    if (f.type === 'file' && f.agent === 'orchestrator') firePacket(stage, 'orchestrator', 'hologram', '#2fe08a');
  }
  scheduleRender();
}

// ---------- 실시간 모드 ----------
async function startReal() {
  try {
    const r = await fetch('/api/events?limit=2000', { cache: 'no-store' });
    const data = await r.json();
    conn.totalStored = data.total;
    for (const ev of data.events) ingest(ev, false);
    conn.lastEventAt = data.events.length ? data.events[data.events.length - 1].received_at : null;
  } catch {
    conn.serverDown = true;
  }
  const es = new EventSource('/api/stream');
  es.addEventListener('heartbeat', (m) => {
    const d = JSON.parse(m.data);
    conn.lastHeartbeat = Date.now();
    conn.lastEventAt = d.lastEventAt || conn.lastEventAt;
    conn.serverDown = false;
    updateConn();
  });
  es.addEventListener('hook', (m) => {
    const ev = JSON.parse(m.data);
    conn.lastHeartbeat = Date.now();
    conn.lastEventAt = ev.received_at;
    conn.totalStored += 1;
    ingest(ev, true);
  });
  es.onerror = () => {
    conn.serverDown = es.readyState !== EventSource.OPEN;
    updateConn();
  };
}

// ---------- 클라우드 모드 (공개 화면) ----------
// Firestore cc_hours/{UTC 시간} 문서의 events 배열을 5초마다 읽어 새로 붙은 이벤트만 반영한다.
const hourIdOf = (d) => d.toISOString().slice(0, 13);
const consumed = new Map(); // 문서 ID → 이미 반영한 이벤트 수

async function pullCloud(hours, animate) {
  const now = Date.now();
  const ids = Array.from({ length: hours }, (_, i) => hourIdOf(new Date(now - (hours - 1 - i) * 3600_000)));
  const base = `projects/${CLOUD.projectId}/databases/(default)/documents/cc_hours/`;
  try {
    const r = await fetch(`${FS_BASE}:batchGet${FS_KEY}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ documents: ids.map((id) => base + id) }),
      cache: 'no-store',
    });
    if (!r.ok) throw new Error(String(r.status));
    const docs = (await r.json())
      .filter((x) => x.found)
      .map((x) => ({ id: x.found.name.split('/').pop(), values: x.found.fields?.events?.arrayValue?.values || [] }))
      .sort((a, b) => a.id.localeCompare(b.id));
    for (const d of docs) {
      const from = consumed.get(d.id) || 0;
      for (let i = from; i < d.values.length; i++) {
        try {
          const ev = JSON.parse(d.values[i].stringValue);
          conn.lastEventAt = ev.received_at || conn.lastEventAt;
          ingest(ev, animate);
        } catch {
          /* 깨진 항목은 건너뜀 */
        }
      }
      consumed.set(d.id, d.values.length);
    }
    conn.totalStored = S.totalEvents;
    conn.lastHeartbeat = Date.now();
    conn.serverDown = false;
  } catch {
    conn.serverDown = true;
  }
  updateConn();
  scheduleRender();
}

async function startCloud() {
  if (CLOUD_PENDING) {
    conn.serverDown = true;
    return scheduleRender();
  }
  await pullCloud(12, false); // 처음에는 최근 12시간
  const tick = () => document.visibilityState === 'visible' && pullCloud(2, true);
  setInterval(tick, CLOUD_POLL_MS);
  document.addEventListener('visibilitychange', tick);
}

// ---------- 데모 모드 ----------
let demo;
function startDemo() {
  demo = new DemoPlayer(
    (ev) => ingest(ev, true),
    () => {
      S = createState();
      $('demo-step').textContent = '';
      scheduleRender();
    },
    (label) => {
      $('demo-step').textContent = `▶ ${label}`;
    },
  );
  demo.start();
  $('demo-play').onclick = () => {
    if (demo.playing) {
      demo.pause();
      $('demo-play').textContent = '재생';
    } else {
      demo.start();
      $('demo-play').textContent = '일시정지';
    }
  };
  $('demo-restart').onclick = () => demo.restart();
  $('demo-speed').onchange = (e) => (demo.speed = Number(e.target.value));
}

// ---------- 연결 상태 ----------
function isStale() {
  if (MODE === 'demo') return false;
  return conn.serverDown || !conn.lastHeartbeat || Date.now() - conn.lastHeartbeat > STALE_MS;
}

function updateConn() {
  const box = $('conn');
  let state, main, sub;
  if (MODE === 'demo') {
    state = 'demo';
    main = '데모 · 가상 이벤트 재생 중';
    sub = '실제 Claude Code 이벤트와 분리됨 (저장 안 함)';
  } else if (isStale()) {
    state = conn.lastHeartbeat ? 'stale' : 'down';
    main = '연결 끊김 · 상태 알 수 없음';
    sub = conn.lastHeartbeat
      ? `서버 마지막 응답 ${hhmmss(new Date(conn.lastHeartbeat).toISOString())}`
      : CLOUD ? 'Firebase에 연결할 수 없습니다' : '관제 서버에 연결할 수 없습니다';
  } else if (CLOUD) {
    state = 'ok';
    main = '클라우드 연결됨 (공개 화면)';
    sub = conn.lastEventAt
      ? `PC 마지막 신호 ${hhmmss(conn.lastEventAt)} (${ago(conn.lastEventAt)}) · 최근 12시간 ${conn.totalStored}건`
      : '최근 12시간 동안 PC에서 받은 신호가 없습니다';
  } else {
    state = 'ok';
    main = '관제 서버 연결됨';
    sub = conn.lastEventAt
      ? `Hook 마지막 수신 ${hhmmss(conn.lastEventAt)} (${ago(conn.lastEventAt)}) · 누적 ${conn.totalStored}건`
      : 'Hook 이벤트 수신 기록 없음';
  }
  box.dataset.state = state;
  $('conn-main').textContent = main;
  $('conn-sub').textContent = sub;
  document.body.classList.toggle('stale', state === 'stale' || state === 'down');
}

// ---------- 렌더링 ----------
let pending = false;
function scheduleRender() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    render();
  });
}

function robotView(key) {
  const stale = isStale();
  const status = stale ? 'unknown' : agentStatus(S, key);
  const ag = S.agents[key];
  const runs = activeRunsOf(S, key);
  const lastRun = ag.lastRunId ? S.runs[ag.lastRunId] : null;
  let task = '';
  let tool = '';
  if (stale) {
    task = ag.lastEventAt ? `마지막 이벤트 ${hhmmss(ag.lastEventAt)}` : '';
    tool = '연결 끊김 — 현재 상태 확인 불가';
  } else if (runs.length) {
    const r = runs[runs.length - 1];
    task = r.description ? `「${r.description}」` : key === 'orchestrator' ? '사용자 요청 처리 중' : '작업 설명 미수신';
    if (ag.waitingInput) tool = '사용자 입력 대기 (알림)';
    else if (ag.currentTool) tool = `${toolLabel(ag.currentTool.name)}${ag.currentTool.file ? ' · ' + ag.currentTool.file.split('/').pop() : ''} · ${dur(ag.currentTool.at)}`;
    else tool = `도구 호출 사이 · 경과 ${dur(r.start)}`;
  } else if (lastRun) {
    task = lastRun.description ? `「${lastRun.description}」` : '';
    tool = `${lastRun.result || '종료'} · ${hhmmss(lastRun.end || lastRun.start)}`;
  } else {
    task = '실행 기록 없음';
  }
  const activity = stale || !runs.length ? 'idle' : ag.currentTool ? activityOf(ag.currentTool.name) : 'think';
  const flashError = !stale && ag.errorFlashAt && Date.now() - Date.parse(ag.errorFlashAt) < 6000;
  return { status, statusLabel: STATUS[status].label, activity, task: clip(task, 24), tool: clip(tool, 30), runs: runs.length, flashError };
}

function clip(t, n) {
  return t && t.length > n ? t.slice(0, n - 1) + '…' : t;
}

function render() {
  const stale = isStale();
  // 무대
  for (const a of AGENTS) updateRobot(stage, a.key, robotView(a.key));
  for (const a of AGENTS) {
    if (a.key === 'orchestrator') continue;
    const st = stale ? 'idle' : agentStatus(S, a.key);
    setLinkState(stage, `orchestrator>${a.key}`, st === 'working' ? 'active' : st === 'approval' ? 'approval' : 'idle');
  }
  const chain = [
    ['safety-process-planner', 'database-architect'],
    ['database-architect', 'fullstack-developer'],
    ['fullstack-developer', 'qa-security-reviewer'],
  ];
  for (const [x, y] of chain) {
    const on = !stale && (agentStatus(S, x) === 'working' || agentStatus(S, y) === 'working');
    setLinkState(stage, `${x}>${y}`, on ? 'active' : 'idle');
  }
  setLinkState(stage, 'orchestrator>hologram', !stale && agentStatus(S, 'orchestrator') === 'working' ? 'active' : 'idle');
  const otherRuns = stale ? 0 : activeRunsOf(S, 'other').length;
  setOther(stage, otherRuns);
  setLinkState(stage, 'orchestrator>other', otherRuns ? 'active' : 'idle');

  renderNote();
  renderProgress();
  renderEvents();
  renderAgents();
  renderErrors();
  renderApprovals();
  renderOutputs();
  renderRuns();
  renderTests();
  updateConn();
}

function renderNote() {
  const note = $('stage-note');
  note.className = 'stage-note';
  let msg = '';
  if (MODE === 'real') {
    const anyActive = AGENTS.some((a) => activeRunsOf(S, a.key).length);
    if (CLOUD_PENDING) msg = 'Firebase 연결 설정 전입니다. 설정이 끝나면 PC 작업 상황이 여기에 실시간으로 표시됩니다.';
    else if (CLOUD && (config.error || conn.serverDown)) msg = 'Firebase에서 정보를 읽지 못했습니다. 잠시 후 자동으로 다시 시도합니다.';
    else if (config.error || conn.serverDown) msg = '관제 서버에 연결할 수 없습니다. control-center 폴더에서 서버를 실행하세요.';
    else if (CLOUD && anyActive && conn.lastEventAt && Date.now() - Date.parse(conn.lastEventAt) > PC_QUIET_MS) {
      msg = `PC에서 ${ago(conn.lastEventAt)}부터 신호가 없습니다. PC가 꺼졌거나 작업이 멈췄을 수 있어, '진행 중' 표시는 실제와 다를 수 있습니다.`;
      note.classList.add('info');
    } else if (CLOUD && config.notYet && !S.totalEvents) {
      msg = '아직 PC에서 올라온 정보가 없습니다. PC에서 Claude Code 작업을 시작하면 표시됩니다.';
      note.classList.add('info');
    }
    else if (isStale() && conn.lastHeartbeat) msg = `연결이 끊겼습니다. 표시된 상태는 ${hhmmss(new Date(conn.lastHeartbeat).toISOString())} 기준이며 현재 상태는 알 수 없습니다.`;
    else if (!S.totalEvents) {
      msg = '아직 수신된 Hook 이벤트가 없습니다. Hook이 활성화되지 않았거나 Claude Code가 실행 중이 아닙니다. (실제 연동은 사용자 승인 후 활성화)';
      note.classList.add('info');
    }
    const defs = (config.agentDefinitions || []).map((d) => d.name);
    const missing = AGENTS.filter((a) => a.key !== 'orchestrator' && defs.length && !defs.includes(a.key)).map((a) => a.key);
    if (missing.length) msg = `프로젝트 에이전트 정의 파일과 다릅니다: ${missing.join(', ')} 없음`;
  }
  note.hidden = !msg;
  note.textContent = msg;
}

function renderProgress() {
  const plan = config.plan;
  if (!plan || plan.error) {
    put['p-progress'] = `<div class="empty">프로젝트 계획 파일(config/project-plan.json)을 읽지 못했습니다.</div>`;
    put['p-modules'] = '';
    return;
  }
  const p = planProgress(plan.stages);
  const LABEL = { done: '완료', in_progress: '진행 중', waiting: '승인 대기', blocked: '막힘', todo: '시작 전' };
  put['p-progress'] = `
    <div class="progress-head"><span class="big">${p.pct}%</span><span class="lbl">명시된 단계 ${p.total}개 중 ${p.done}개 완료</span></div>
    <div class="bar"><i style="width:${p.pct}%"></i></div>
    <ul class="stages">${plan.stages
      .map((s) => `<li title="완료 기준: ${esc(s.criteria)}"><span class="sid">${esc(s.id)}</span><span>${esc(s.name)}</span><span class="st ${esc(s.status)}">${LABEL[s.status] || esc(s.status)}</span></li>`)
      .join('')}</ul>
    <div class="src">기준: config/project-plan.json (${esc(plan.updated)} 갱신) · Hook 이벤트로 계산하지 않음</div>`;
  const holo = [];
  put['p-modules'] = plan.modules
    .map((m) => {
      const mp = planProgress(m.steps);
      holo.push(mp);
      return `<div class="module">
        <div class="module-head"><span>${esc(m.name)}</span><span>${mp.done}/${mp.total} · ${mp.pct}%</span></div>
        <div class="steps">${m.steps.map((s) => `<div class="step ${esc(s.status)}" title="${esc(s.name)}: ${LABEL[s.status] || s.status}"></div>`).join('')}</div>
        <div class="step-names">${m.steps.map((s) => `<span>${esc(s.name)}</span>`).join('')}</div>
      </div>`;
    })
    .join('');
  setHologram(stage, holo);
}

function eventDetail(e) {
  const parts = [];
  if (e.tool_name) parts.push(toolLabel(e.tool_name) + (e.tool_name.startsWith('mcp__') ? '' : ` (${e.tool_name})`));
  if (e.description) parts.push(`「${e.description}」`);
  if (e.subagent_type && !e.description) parts.push(`→ ${e.subagent_type}`);
  if (e.file) parts.push(e.file);
  if (e.duration_ms !== undefined) parts.push(`${(e.duration_ms / 1000).toFixed(1)}초`);
  if (e.error) parts.push(e.error);
  if (e.task_subject) parts.push(e.task_subject);
  if (e.source) parts.push(`시작 방식: ${e.source}`);
  if (e.reason) parts.push(e.reason);
  if (e.notification_type) parts.push(e.notification_type);
  return parts.join(' · ');
}

function renderEvents() {
  // 도구 시작 이벤트는 에이전트 호출만 보여 주고 나머지는 완료/실패 이벤트로 대신한다
  const list = S.events.filter((e) => e.event !== 'PreToolUse' || /^(Agent|Task)$/.test(e.tool_name || '')).slice(-60).reverse();
  $('ev-count').textContent = MODE === 'demo' ? `가상 ${S.totalEvents}건` : `수신 ${S.totalEvents}건`;
  if (!list.length) {
    put['p-events'] = `<li class="empty" style="display:block">${MODE === 'demo' ? '가상 이벤트를 준비 중입니다.' : '수신된 Hook 이벤트가 없습니다.'}</li>`;
    return;
  }
  put['p-events'] = list
    .map((e) => {
      const cls = /Failure|Denied/.test(e.event) ? 'fail' : e.event === 'PermissionRequest' ? 'perm' : /Stop$|Completed/.test(e.event) && e.event !== 'StopFailure' ? 'ok' : '';
      const c = STATUS_COLOR[agentStatus(S, e.agentKey)];
      return `<li class="${cls}"><time>${hhmmss(e.at)}</time><div>
        <span class="who"><i class="tag" style="background:${c};box-shadow:0 0 6px ${c}"></i>${esc(nameOf(e.agentKey))}</span>
        <span class="what"> ${esc(EVENT_LABEL[e.event] || e.event)}</span>
        <span class="detail">${esc(eventDetail(e)) || '&nbsp;'}</span></div></li>`;
    })
    .join('');
}

function renderAgents() {
  const stale = isStale();
  const keys = [...AGENTS.map((a) => a.key)];
  if (S.agents.other.runCount) keys.push('other');
  const defs = (config.agentDefinitions || []).map((d) => d.name);
  put['p-agents'] = keys
    .map((key) => {
      const a = S.agents[key];
      const st = stale ? 'unknown' : agentStatus(S, key);
      const runs = activeRunsOf(S, key);
      const last = a.lastRunId ? S.runs[a.lastRunId] : null;
      let detail;
      if (stale) detail = `마지막 이벤트 ${a.lastEventAt ? hhmmss(a.lastEventAt) : '없음'} · 현재 상태 확인 불가`;
      else if (runs.length) {
        detail = runs
          .map((r) => `<b>${esc(r.description || (key === 'orchestrator' ? '사용자 요청 처리' : '작업 설명 미수신'))}</b> · ${dur(r.start)} 경과 · 도구 ${r.toolCount}회${r.implicit ? ' · <span title="시작 이벤트를 받지 못해 첫 이벤트 시각 기준">시작 미수신</span>' : ''}`)
          .join('<br>');
        if (a.currentTool) detail += `<br>현재 도구: ${esc(toolLabel(a.currentTool.name))}${a.currentTool.file ? ' · ' + esc(a.currentTool.file) : ''}`;
      } else if (last) detail = `최근: ${esc(last.description || '-')} · ${esc(last.result || '')} · ${hhmmss(last.end || last.start)}`;
      else detail = key === 'orchestrator' ? '메인 Claude Code 세션 · 실행 기록 없음' : '이 관제센터에서 확인된 실행 기록 없음';
      const defOk = key === 'orchestrator' || key === 'other' || !defs.length || defs.includes(key);
      return `<div class="agent-row">
        <i class="sdot bg-${st}"></i>
        <span class="aname">${esc(a.name)}<small>${esc(a.id)}</small>${defOk ? '' : ' <small style="color:var(--red)">정의 파일 없음</small>'}</span>
        <span class="astatus c-${st}">${STATUS[st].label}${runs.length > 1 ? ` ×${runs.length}` : ''}${a.runCount ? ` · 누적 ${a.runCount}회` : ''}</span>
        <div class="adetail">${detail}</div>
      </div>`;
    })
    .join('');
}

function renderErrors() {
  const errs = S.errors.slice(-6).reverse();
  $('err-count').textContent = S.errors.length ? `${S.errors.length}건` : '';
  put['p-errors'] = errs.length
    ? errs
        .map((e) => `<div class="alert"><div class="h"><span>${esc(nameOf(e.agentKey))} · ${esc(e.kind)}${e.tool ? ' · ' + esc(toolLabel(e.tool)) : ''}</span><time>${hhmmss(e.at)}</time></div><div class="m">${esc(e.message || '상세 메시지 없음')}</div></div>`)
        .join('')
    : '<div class="empty">확인된 오류가 없습니다.</div>';
}

function renderApprovals() {
  const live = S.permissions.filter((p) => p.status === 'pending');
  const waits = Object.values(S.agents).filter((a) => a.waitingInput && a.activeRuns.length);
  const plan = config.plan;
  let html = `<div class="sub-h">권한 요청 · Claude Code 실시간 <span>PermissionRequest Hook</span></div>`;
  if (isStale()) html += '<div class="empty">연결이 끊겨 현재 권한 요청을 확인할 수 없습니다.</div>';
  else if (!live.length && !waits.length) html += '<div class="empty">대기 중인 권한 요청이 없습니다.</div>';
  else {
    html += live
      .map((p) => `<div class="appr live"><span class="id">권한</span><span>${esc(nameOf(p.agentKey))} · ${esc(toolLabel(p.tool))}${p.file ? ' · ' + esc(p.file) : ''}</span><span class="who">${dur(p.at)} 대기</span></div>`)
      .join('');
    html += waits
      .map((a) => `<div class="appr live"><span class="id">입력</span><span>${esc(a.name)} · 사용자 응답 대기 (${esc(a.waitingInput.type)})</span><span class="who">${dur(a.waitingInput.at)}</span></div>`)
      .join('');
  }
  html += `<div class="sub-h" style="margin-top:0.6rem">프로젝트 의사결정 <span>project-plan.json</span></div><div class="appr-list">`;
  html += plan && plan.decisions
    ? plan.decisions.filter((d) => d.status !== 'done').map((d) => `<div class="appr"><span class="id">${esc(d.id)}</span><span>${esc(d.title)}</span><span class="who">${esc(d.owner)}</span></div>`).join('')
    : '<div class="empty">의사결정 목록 없음</div>';
  html += '</div>';
  const box = $('p-approvals');
  box.style.display = 'flex';
  box.style.flexDirection = 'column';
  box.style.minHeight = '0';
  box.style.flex = '1';
  put['p-approvals'] = html;
}

function renderOutputs() {
  const files = S.files.slice(-12).reverse();
  const live = files.length
    ? files.map((f) => `<div class="out"><span class="ic">✎</span><span class="f" title="${esc(f.file)}">${esc(f.file)}</span><span class="meta">${esc(nameOf(f.agentKey))} · ${esc(toolLabel(f.tool))} · ${hhmmss(f.at)}</span></div>`).join('')
    : `<div class="empty">${MODE === 'demo' ? '가상 파일 변경 대기 중' : 'Hook으로 확인된 파일 변경이 없습니다.'}</div>`;
  const plan = config.plan;
  const docs = plan && plan.deliverables
    ? plan.deliverables.map((d) => `<div class="out"><span class="ic">▣</span><span class="f" title="${esc(d.file)}">${esc(d.file)}</span><span class="meta">${esc(nameOf(d.by))} · ${esc(d.date)}${d.note ? ' · ' + esc(d.note) : ''}</span></div>`).join('')
    : '<div class="empty">없음</div>';
  put['p-outputs'] = `<div><div class="sub-h">파일 변경 <span>Hook 실시간</span></div>${live}</div><div><div class="sub-h">문서 산출물 <span>project-plan.json</span></div>${docs}</div>`;
}

function renderRuns() {
  const runs = recentRuns(S, 14);
  if (!runs.length) {
    put['p-runs'] = `<div class="empty">${MODE === 'demo' ? '가상 실행 기록 대기 중' : 'Hook으로 확인된 에이전트 실행 기록이 없습니다. 지금까지의 작업(0단계 문서, 포상 실적 정리)은 Hook 연동 전이라 기록되지 않았습니다.'}</div>`;
    return;
  }
  put['p-runs'] = `<div class="runs-wrap"><table class="runs">
    <colgroup><col style="width:17%"><col style="width:31%"><col style="width:11%"><col style="width:12%"><col style="width:16%"><col style="width:13%"></colgroup>
    <thead><tr><th>에이전트</th><th>작업</th><th>시작</th><th>소요</th><th>결과</th><th>도구/파일</th></tr></thead>
    <tbody>${runs
      .map((r) => {
        const st = !r.end ? 'working' : r.failed ? 'error' : 'done';
        return `<tr><td><i class="tag" style="background:${STATUS_COLOR[st]}"></i>${esc(nameOf(r.agentKey))}</td>
          <td title="${esc(r.description || '')}">${esc(r.description || (r.agentKey === 'orchestrator' ? '사용자 요청 처리' : '작업 설명 미수신'))}${r.background ? ' <span class="c-idle">(백그라운드)</span>' : ''}</td>
          <td class="mono">${hhmmss(r.start)}</td><td class="mono">${dur(r.start, r.end)}</td>
          <td class="res c-${st}">${esc(r.end ? r.result : '진행 중')}</td>
          <td class="mono">${r.toolCount}회 / ${r.files}개${r.failures ? ` / <span class="c-error">실패 ${r.failures}</span>` : ''}</td></tr>`;
      })
      .join('')}</tbody></table></div>`;
}

function renderTests() {
  if (MODE === 'demo') {
    const qaDone = Object.values(S.runs).some((r) => r.agentKey === 'qa-security-reviewer' && r.end);
    if (!qaDone) {
      put['p-tests'] = '<div class="empty">가상 검증 AI 실행 대기 중</div>';
      return;
    }
    const t = DEMO_TEST;
    put['p-tests'] = `<div class="sub-h">${esc(t.title)} <span>데모 데이터</span></div>
      <div class="test-big"><div><b class="c-done">${t.passed}</b><span>통과</span></div><div><b class="c-error">${t.failed}</b><span>실패</span></div><div><b class="c-idle">${t.skipped}</b><span>미실행</span></div></div>
      <div class="src">가상 결과입니다. 실제 테스트가 아닙니다.</div>`;
    return;
  }
  const reports = config.testReports || [];
  put['p-tests'] = reports.length
    ? `<div class="sub-h">테스트 보고서 <span>docs/test-reports</span></div>` +
      reports.slice(0, 6).map((r) => `<div class="out"><span class="ic">✔</span><span class="f">${esc(r.file)}</span><span class="meta">${hhmmss(r.modified)} · ${new Date(r.modified).toLocaleDateString('ko-KR')}</span></div>`).join('')
    : '<div class="empty">기록된 테스트 결과가 없습니다.<br>검증 AI가 실행되면 docs/test-reports/ 에 보고서가 생기고 여기에 표시됩니다.</div>';
}

// ---------- 시계 / 주기 갱신 ----------
setInterval(() => {
  const now = new Date();
  $('clock').textContent = `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())}  ${fmtTime(now)}`;
  scheduleRender();
}, 1000);
setInterval(loadConfig, 30_000);

loadConfig();
if (MODE === 'demo') startDemo();
else if (CLOUD) startCloud();
else startReal();
