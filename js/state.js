// 이벤트 → 화면 상태 계산 (순수 함수, 브라우저·Node 공용)
// 원칙: Hook 이벤트로 확인된 사실만 상태로 만든다. 추정 진행률·가짜 작업 내용은 만들지 않는다.

export const AGENTS = [
  { key: 'orchestrator', id: 'project-orchestrator', name: '총괄 AI', role: '업무 분배 · 승인 관리 · 결과 보고', note: '메인 Claude Code 세션' },
  { key: 'safety-process-planner', id: 'safety-process-planner', name: '안전업무 기획 AI', role: '업무 절차 · 요구사항 · 미확정 기준' },
  { key: 'database-architect', id: 'database-architect', name: '데이터베이스 설계 AI', role: 'DB · 권한 · 증빙 구조 설계' },
  { key: 'fullstack-developer', id: 'fullstack-developer', name: '개발 AI', role: '화면 · API · 기능 구현' },
  { key: 'qa-security-reviewer', id: 'qa-security-reviewer', name: '검증 AI', role: '테스트 · 보안 · 데이터 검증' },
];
export const OTHER = { key: 'other', id: '(기타 서브에이전트)', name: '기타 에이전트', role: '프로젝트에 정의되지 않은 서브에이전트 (Explore 등)' };

const KNOWN = new Set(AGENTS.map((a) => a.key).filter((k) => k !== 'orchestrator'));

export const STATUS = {
  idle: { label: '대기', color: 'gray' },
  working: { label: '진행 중', color: 'blue' },
  approval: { label: '승인 대기', color: 'orange' },
  done: { label: '완료', color: 'green' },
  error: { label: '오류', color: 'red' },
  unknown: { label: '알 수 없음', color: 'unknown' },
};

export const EVENT_LABEL = {
  SessionStart: '세션 시작',
  SessionEnd: '세션 종료',
  UserPromptSubmit: '사용자 요청 수신',
  SubagentStart: '에이전트 작업 시작',
  SubagentStop: '에이전트 작업 종료',
  PreToolUse: '도구 사용 시작',
  PostToolUse: '도구 사용 완료',
  PostToolUseFailure: '도구 실행 실패',
  PermissionRequest: '권한 승인 요청',
  PermissionDenied: '권한 거부',
  Notification: '알림',
  TaskCreated: '할 일 생성',
  TaskCompleted: '할 일 완료',
  Stop: '응답 완료',
  StopFailure: '응답 실패',
};

const READ_TOOLS = /^(Read|Grep|Glob|WebFetch|WebSearch|LS|NotebookRead|ToolSearch)$|read|get_|list|search|find/i;
const WRITE_TOOLS = /^(Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell)$/;
const AGENT_TOOLS = /^(Agent|Task)$/;

export function toolLabel(name) {
  if (!name) return '';
  const map = {
    Read: '파일 읽기', Write: '파일 작성', Edit: '파일 수정', MultiEdit: '파일 수정', NotebookEdit: '노트북 수정',
    Bash: '명령 실행', PowerShell: '명령 실행', Grep: '내용 검색', Glob: '파일 찾기',
    Agent: '에이전트 호출', Task: '에이전트 호출', WebFetch: '웹 조회', WebSearch: '웹 검색',
    AskUserQuestion: '사용자 질문', ToolSearch: '도구 검색', Skill: '스킬 실행',
  };
  if (map[name]) return map[name];
  if (name.startsWith('mcp__')) return '외부 도구';
  return name;
}

export function activityOf(toolName) {
  if (!toolName) return 'think';
  if (AGENT_TOOLS.test(toolName)) return 'delegate';
  if (WRITE_TOOLS.test(toolName)) return 'type';
  if (READ_TOOLS.test(toolName)) return 'read';
  return 'type';
}

function newAgent(def) {
  return {
    ...def,
    activeRuns: [], // run ids
    lastRunId: null,
    currentTool: null, // { name, at, file }
    lastEventAt: null,
    waitingInput: null, // Notification 기반 입력 대기
    errorFlashAt: null,
    runCount: 0,
  };
}

export function createState() {
  const agents = {};
  for (const a of AGENTS) agents[a.key] = newAgent(a);
  agents.other = newAgent(OTHER);
  return {
    agents,
    runs: {}, // id -> run
    runOrder: [],
    events: [],
    permissions: [],
    errors: [],
    files: [],
    tasks: {},
    sessions: {},
    pendingDelegations: [], // Agent 도구 호출 설명 (SubagentStart 와 연결)
    lastEventAt: null,
    totalEvents: 0,
  };
}

export function agentKeyOf(ev) {
  if (ev.agent_type && KNOWN.has(ev.agent_type)) return ev.agent_type;
  if (ev.agent_id || ev.agent_type) return 'other';
  return 'orchestrator';
}

function startRun(s, { id, agentKey, at, sessionId, agentType, description, implicit, background }) {
  const run = {
    id, agentKey, agentType: agentType || null, sessionId: sessionId || null,
    start: at, end: null, result: null, description: description || null,
    implicit: !!implicit, background: !!background, toolCount: 0, files: 0, failures: 0,
  };
  s.runs[id] = run;
  s.runOrder.push(id);
  const ag = s.agents[agentKey];
  ag.activeRuns.push(id);
  ag.lastRunId = id;
  ag.runCount += 1;
  return run;
}

function endRun(s, run, at, result, failed = false) {
  if (!run || run.end) return;
  run.end = at;
  run.result = result;
  run.failed = failed;
  const ag = s.agents[run.agentKey];
  ag.activeRuns = ag.activeRuns.filter((r) => r !== run.id);
  if (!ag.activeRuns.length) ag.currentTool = null;
  // 해당 에이전트의 남은 권한 요청은 종료 처리
  for (const p of s.permissions) {
    if (p.status === 'pending' && p.runId === run.id) {
      p.status = 'closed';
      p.resolvedAt = at;
    }
  }
}

function currentRunFor(s, ev, key, at) {
  const ag = s.agents[key];
  if (key === 'orchestrator') {
    const sid = ev.session_id || 'unknown-session';
    const open = ag.activeRuns.map((id) => s.runs[id]).find((r) => r.sessionId === sid);
    if (open) return open;
    const n = (s.sessions[sid]?.mainRuns || 0) + 1;
    s.sessions[sid] = { ...(s.sessions[sid] || { start: at }), mainRuns: n };
    return startRun(s, { id: `${sid}#${n}`, agentKey: key, at, sessionId: sid, implicit: true, description: '사용자 요청 처리' });
  }
  if (ev.agent_id && s.runs[ev.agent_id]) return s.runs[ev.agent_id];
  // 시작 이벤트를 받지 못한 서브에이전트 (서버가 도중에 켜진 경우 등)
  const rid = ev.agent_id || `${key}-unknown-${at}`;
  return startRun(s, { id: rid, agentKey: key, at, sessionId: ev.session_id, agentType: ev.agent_type, implicit: true });
}

/**
 * 이벤트 1건을 반영한다. 화면 애니메이션용 효과 목록을 돌려준다.
 */
export function applyEvent(s, ev) {
  const at = ev.ts || ev.received_at || new Date().toISOString();
  const key = agentKeyOf(ev);
  const ag = s.agents[key];
  const fx = [];
  s.totalEvents += 1;
  s.lastEventAt = ev.received_at || at;
  ag.lastEventAt = at;
  if (ev.event !== 'Notification') ag.waitingInput = null;

  const entry = { ...ev, at, agentKey: key };
  s.events.push(entry);
  if (s.events.length > 400) s.events.splice(0, s.events.length - 400);

  switch (ev.event) {
    case 'SessionStart': {
      const sid = ev.session_id || 'unknown-session';
      s.sessions[sid] = { ...(s.sessions[sid] || {}), start: at, source: ev.source, mainRuns: s.sessions[sid]?.mainRuns || 0, ended: null };
      break;
    }
    case 'SessionEnd': {
      const sid = ev.session_id || 'unknown-session';
      if (s.sessions[sid]) s.sessions[sid].ended = at;
      for (const id of [...s.runOrder]) {
        const r = s.runs[id];
        if (!r.end && r.sessionId === sid) endRun(s, r, at, r.agentKey === 'orchestrator' ? '세션 종료' : '세션 종료 (종료 이벤트 미수신)');
      }
      break;
    }
    case 'UserPromptSubmit': {
      if (key !== 'orchestrator') break;
      const sid = ev.session_id || 'unknown-session';
      const open = ag.activeRuns.map((id) => s.runs[id]).find((r) => r.sessionId === sid);
      if (open) endRun(s, open, at, '다음 요청으로 이어짐');
      const n = (s.sessions[sid]?.mainRuns || 0) + 1;
      s.sessions[sid] = { ...(s.sessions[sid] || { start: at }), mainRuns: n };
      startRun(s, { id: `${sid}#${n}`, agentKey: key, at, sessionId: sid, description: '사용자 요청 처리' });
      fx.push({ type: 'pulse', agent: key });
      break;
    }
    case 'PreToolUse': {
      const run = currentRunFor(s, ev, key, at);
      run.toolCount += 1;
      ag.currentTool = { name: ev.tool_name, at, file: ev.file || null, useId: ev.tool_use_id };
      if (ev.tool_name && AGENT_TOOLS.test(ev.tool_name)) {
        s.pendingDelegations.push({ from: key, subagentType: ev.subagent_type || null, description: ev.description || null, background: !!ev.background, at });
        const target = ev.subagent_type && KNOWN.has(ev.subagent_type) ? ev.subagent_type : 'other';
        fx.push({ type: 'handoff', from: key, to: target });
      } else {
        fx.push({ type: 'tool', agent: key });
      }
      break;
    }
    case 'PostToolUse':
    case 'PostToolUseFailure':
    case 'PermissionDenied': {
      const run = currentRunFor(s, ev, key, at);
      if (ag.currentTool && (!ev.tool_use_id || ag.currentTool.useId === ev.tool_use_id || ag.currentTool.name === ev.tool_name)) {
        ag.currentTool = null;
      }
      // 같은 에이전트·같은 도구의 대기 중 권한 요청을 해소
      const p = s.permissions.find((x) => x.status === 'pending' && x.agentKey === key && x.tool === ev.tool_name);
      if (p) {
        p.status = ev.event === 'PermissionDenied' ? 'denied' : 'resolved';
        p.resolvedAt = at;
      }
      if (ev.event === 'PostToolUse' && ev.file) {
        run.files += 1;
        s.files.push({ file: ev.file, tool: ev.tool_name, agentKey: key, at, runId: run.id });
        if (s.files.length > 200) s.files.shift();
        fx.push({ type: 'file', agent: key });
      }
      if (ev.event !== 'PostToolUse') {
        run.failures += 1;
        ag.errorFlashAt = at;
        s.errors.push({
          agentKey: key, at, runId: run.id, tool: ev.tool_name,
          kind: ev.event === 'PermissionDenied' ? '권한 거부' : ev.is_interrupt ? '사용자 중단' : '도구 실패',
          message: ev.error || ev.reason || '',
        });
        fx.push({ type: 'error', agent: key });
      }
      break;
    }
    case 'PermissionRequest': {
      const run = currentRunFor(s, ev, key, at);
      s.permissions.push({ id: `perm-${s.totalEvents}`, agentKey: key, runId: run.id, tool: ev.tool_name, file: ev.file || null, at, status: 'pending' });
      fx.push({ type: 'approval', agent: key });
      break;
    }
    case 'Notification': {
      if (ev.notification_type === 'permission_prompt' || ev.notification_type === 'agent_needs_input' || ev.notification_type === 'elicitation_dialog') {
        ag.waitingInput = { type: ev.notification_type, at };
      }
      break;
    }
    case 'SubagentStart': {
      // 직전 Agent 도구 호출의 설명을 연결 (같은 agent_type 우선)
      let idx = s.pendingDelegations.findIndex((d) => d.subagentType && d.subagentType === ev.agent_type);
      if (idx < 0) idx = s.pendingDelegations.findIndex((d) => !d.subagentType);
      const d = idx >= 0 ? s.pendingDelegations.splice(idx, 1)[0] : null;
      const rid = ev.agent_id || `${key}-${at}`;
      if (s.runs[rid] && !s.runs[rid].end) break; // 중복
      startRun(s, {
        id: rid, agentKey: key, at, sessionId: ev.session_id, agentType: ev.agent_type,
        description: d?.description || null, background: d?.background,
      });
      fx.push({ type: 'handoff', from: d?.from || 'orchestrator', to: key, strong: true });
      break;
    }
    case 'SubagentStop': {
      const run = (ev.agent_id && s.runs[ev.agent_id]) || ag.activeRuns.map((id) => s.runs[id]).find((r) => !r.end);
      if (run) endRun(s, run, at, '완료');
      fx.push({ type: 'handoff', from: key, to: 'orchestrator', back: true });
      break;
    }
    case 'TaskCreated':
    case 'TaskCompleted': {
      const tid = ev.task_id || `task-${s.totalEvents}`;
      const t = s.tasks[tid] || { id: tid, agentKey: key, created: at };
      t.subject = ev.task_subject || t.subject || '(제목 없음)';
      if (ev.event === 'TaskCompleted') t.completed = at;
      s.tasks[tid] = t;
      break;
    }
    case 'Stop': {
      if (key !== 'orchestrator') break;
      const sid = ev.session_id || 'unknown-session';
      const run = ag.activeRuns.map((id) => s.runs[id]).find((r) => r.sessionId === sid);
      if (run) endRun(s, run, at, '응답 완료');
      break;
    }
    case 'StopFailure': {
      const sid = ev.session_id || 'unknown-session';
      const run = ag.activeRuns.map((id) => s.runs[id]).find((r) => r.sessionId === sid) || currentRunFor(s, ev, key, at);
      endRun(s, run, at, `실패 (${ev.error || 'unknown'})`, true);
      ag.errorFlashAt = at;
      s.errors.push({ agentKey: key, at, runId: run.id, kind: '응답 실패', message: ev.error || 'unknown' });
      fx.push({ type: 'error', agent: key });
      break;
    }
    default:
      break;
  }
  return fx;
}

/** 에이전트 상태 (대기/진행 중/승인 대기/완료/오류) */
export function agentStatus(s, key) {
  const ag = s.agents[key];
  const pending = s.permissions.some((p) => p.status === 'pending' && p.agentKey === key);
  if (ag.activeRuns.length) {
    if (pending || ag.waitingInput) return 'approval';
    return 'working';
  }
  if (pending) return 'approval';
  const last = ag.lastRunId ? s.runs[ag.lastRunId] : null;
  if (!last) return 'idle';
  return last.failed ? 'error' : 'done';
}

export function activeRunsOf(s, key) {
  return s.agents[key].activeRuns.map((id) => s.runs[id]);
}

export function recentRuns(s, n = 12) {
  return s.runOrder.slice(-n).reverse().map((id) => s.runs[id]);
}

export function planProgress(items) {
  const total = items.length;
  const done = items.filter((i) => i.status === 'done').length;
  return { total, done, pct: total ? Math.round((done / total) * 100) : 0 };
}
