// 데모 모드 전용 가상 이벤트 시나리오.
// 실제 Hook 이벤트와 같은 형식이지만 demo: true 표시가 붙고, 서버에 저장되지 않는다.

const S = 'demo-session-0001';
const P = 'demo-planner-01';
const D = 'demo-db-01';
const V1 = 'demo-dev-01';
const V2 = 'demo-dev-02';
const Q = 'demo-qa-01';

const sub = (agent_id, agent_type) => ({ agent_id, agent_type });

// t: 시작 후 초, label: 화면 하단 진행 설명
export const SCENARIO = [
  { t: 0.0, label: '세션 시작', ev: { event: 'SessionStart', source: 'startup' } },
  { t: 1.0, label: '사용자 요청 수신', ev: { event: 'UserPromptSubmit' } },
  { t: 1.8, ev: { event: 'PreToolUse', tool_name: 'Read', tool_use_id: 'd-t1' } },
  { t: 3.0, ev: { event: 'PostToolUse', tool_name: 'Read', tool_use_id: 'd-t1', duration_ms: 1100 } },
  { t: 3.6, label: '총괄 → 기획 AI 업무 전달', ev: { event: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'd-a1', subagent_type: 'safety-process-planner', description: '포상 실적 업무 절차 정리' } },
  { t: 4.0, ev: { event: 'SubagentStart', ...sub(P, 'safety-process-planner') } },
  { t: 4.8, ev: { event: 'PreToolUse', tool_name: 'Read', tool_use_id: 'd-p1', ...sub(P, 'safety-process-planner') } },
  { t: 6.4, ev: { event: 'PostToolUse', tool_name: 'Read', tool_use_id: 'd-p1', duration_ms: 1500, ...sub(P, 'safety-process-planner') } },
  { t: 6.8, ev: { event: 'PreToolUse', tool_name: 'Edit', tool_use_id: 'd-p2', file: 'docs/requirements.md', ...sub(P, 'safety-process-planner') } },
  { t: 9.0, ev: { event: 'PostToolUse', tool_name: 'Edit', tool_use_id: 'd-p2', file: 'docs/requirements.md', duration_ms: 2100, ...sub(P, 'safety-process-planner') } },
  { t: 9.6, label: '기획 AI 작업 종료', ev: { event: 'SubagentStop', ...sub(P, 'safety-process-planner') } },
  { t: 9.8, ev: { event: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'd-a1', duration_ms: 6200 } },
  { t: 10.6, label: '총괄 → DB 설계 AI 업무 전달', ev: { event: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'd-a2', subagent_type: 'database-architect', description: '현물 지급 컬럼 설계 검토' } },
  { t: 11.0, ev: { event: 'SubagentStart', ...sub(D, 'database-architect') } },
  { t: 11.8, ev: { event: 'PreToolUse', tool_name: 'Grep', tool_use_id: 'd-d1', ...sub(D, 'database-architect') } },
  { t: 13.0, ev: { event: 'PostToolUse', tool_name: 'Grep', tool_use_id: 'd-d1', duration_ms: 900, ...sub(D, 'database-architect') } },
  { t: 13.4, ev: { event: 'PreToolUse', tool_name: 'Write', tool_use_id: 'd-d2', file: 'prisma/schema.prisma', ...sub(D, 'database-architect') } },
  { t: 13.8, label: 'DB 설계 AI 권한 승인 대기', ev: { event: 'PermissionRequest', tool_name: 'Write', file: 'prisma/schema.prisma', ...sub(D, 'database-architect') } },
  { t: 18.5, label: '사용자 승인 → 파일 작성', ev: { event: 'PostToolUse', tool_name: 'Write', tool_use_id: 'd-d2', file: 'prisma/schema.prisma', duration_ms: 4800, ...sub(D, 'database-architect') } },
  { t: 19.4, label: 'DB 설계 AI 작업 종료', ev: { event: 'SubagentStop', ...sub(D, 'database-architect') } },
  { t: 19.6, ev: { event: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'd-a2', duration_ms: 9000 } },
  { t: 20.4, label: '개발 AI · 검증 AI 동시 실행', ev: { event: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'd-a3', subagent_type: 'fullstack-developer', description: '포상 실적 API 구현', background: true } },
  { t: 20.6, ev: { event: 'SubagentStart', ...sub(V1, 'fullstack-developer') } },
  { t: 20.7, ev: { event: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'd-a3', duration_ms: 200 } },
  { t: 21.0, ev: { event: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'd-a4', subagent_type: 'qa-security-reviewer', description: '사업장 권한 우회 시험', background: true } },
  { t: 21.2, ev: { event: 'SubagentStart', ...sub(Q, 'qa-security-reviewer') } },
  { t: 21.3, ev: { event: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'd-a4', duration_ms: 200 } },
  { t: 21.8, ev: { event: 'PreToolUse', tool_name: 'Edit', tool_use_id: 'd-v1', file: 'src/modules/award/service.ts', ...sub(V1, 'fullstack-developer') } },
  { t: 22.2, ev: { event: 'PreToolUse', tool_name: 'Read', tool_use_id: 'd-q1', ...sub(Q, 'qa-security-reviewer') } },
  { t: 23.6, ev: { event: 'PostToolUse', tool_name: 'Read', tool_use_id: 'd-q1', duration_ms: 1300, ...sub(Q, 'qa-security-reviewer') } },
  { t: 24.0, label: '개발 AI 두 번째 실행 (동시 2건)', ev: { event: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'd-a5', subagent_type: 'fullstack-developer', description: '엑셀 다운로드 구현', background: true } },
  { t: 24.2, ev: { event: 'SubagentStart', ...sub(V2, 'fullstack-developer') } },
  { t: 24.3, ev: { event: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'd-a5', duration_ms: 200 } },
  { t: 24.6, ev: { event: 'PostToolUse', tool_name: 'Edit', tool_use_id: 'd-v1', file: 'src/modules/award/service.ts', duration_ms: 2800, ...sub(V1, 'fullstack-developer') } },
  { t: 25.0, ev: { event: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'd-q2', ...sub(Q, 'qa-security-reviewer') } },
  { t: 25.4, ev: { event: 'PreToolUse', tool_name: 'Write', tool_use_id: 'd-v2', file: 'src/core/excel/export.ts', ...sub(V2, 'fullstack-developer') } },
  { t: 27.4, label: '검증 AI 테스트 실패 감지', ev: { event: 'PostToolUseFailure', tool_name: 'Bash', tool_use_id: 'd-q2', error: 'Exit code 1 · 권한 시험 2건 실패', duration_ms: 2400, ...sub(Q, 'qa-security-reviewer') } },
  { t: 28.0, ev: { event: 'TaskCreated', task_id: 'd-task-1', task_subject: '사업장 권한 결함 수정', ...sub(Q, 'qa-security-reviewer') } },
  { t: 28.6, ev: { event: 'PostToolUse', tool_name: 'Write', tool_use_id: 'd-v2', file: 'src/core/excel/export.ts', duration_ms: 3200, ...sub(V2, 'fullstack-developer') } },
  { t: 29.0, ev: { event: 'PreToolUse', tool_name: 'Write', tool_use_id: 'd-q3', file: 'docs/test-reports/demo-report.md', ...sub(Q, 'qa-security-reviewer') } },
  { t: 30.2, ev: { event: 'PostToolUse', tool_name: 'Write', tool_use_id: 'd-q3', file: 'docs/test-reports/demo-report.md', duration_ms: 1200, ...sub(Q, 'qa-security-reviewer') } },
  { t: 30.8, label: '검증 AI 작업 종료', ev: { event: 'SubagentStop', ...sub(Q, 'qa-security-reviewer') } },
  { t: 31.6, ev: { event: 'SubagentStop', ...sub(V2, 'fullstack-developer') } },
  { t: 32.4, ev: { event: 'SubagentStop', ...sub(V1, 'fullstack-developer') } },
  { t: 33.0, ev: { event: 'TaskCompleted', task_id: 'd-task-1', task_subject: '사업장 권한 결함 수정' } },
  { t: 33.6, label: '총괄 응답 완료', ev: { event: 'Stop' } },
  { t: 37.0, label: '새 요청 수신', ev: { event: 'UserPromptSubmit' } },
  { t: 38.0, ev: { event: 'PreToolUse', tool_name: 'Glob', tool_use_id: 'd-t9' } },
  { t: 39.0, ev: { event: 'PostToolUse', tool_name: 'Glob', tool_use_id: 'd-t9', duration_ms: 600 } },
  { t: 40.0, label: '총괄 응답 실패 (오류 표시 시험)', ev: { event: 'StopFailure', error: 'server_error' } },
];

export const DEMO_END = 46; // 초 (끝나면 처음부터 반복)

// 데모 화면에서만 쓰는 가상 테스트 결과
export const DEMO_TEST = { title: '사업장 권한 시험 (가상)', passed: 18, failed: 2, skipped: 1 };

export class DemoPlayer {
  constructor(onEvent, onReset, onStep) {
    this.onEvent = onEvent;
    this.onReset = onReset;
    this.onStep = onStep;
    this.speed = 1;
    this.playing = false;
    this.t = 0;
    this.idx = 0;
    this.last = 0;
    this.loop = this.loop.bind(this);
  }
  start() {
    this.playing = true;
    this.last = performance.now();
    requestAnimationFrame(this.loop);
  }
  pause() {
    this.playing = false;
  }
  restart() {
    this.t = 0;
    this.idx = 0;
    this.onReset();
  }
  loop(now) {
    if (!this.playing) return;
    const dt = ((now - this.last) / 1000) * this.speed;
    this.last = now;
    this.t += dt;
    while (this.idx < SCENARIO.length && SCENARIO[this.idx].t <= this.t) {
      const step = SCENARIO[this.idx++];
      const ev = { ...step.ev, session_id: S, ts: new Date().toISOString(), demo: true };
      ev.received_at = ev.ts;
      this.onEvent(ev);
      if (step.label) this.onStep(step.label);
    }
    if (this.t >= DEMO_END) this.restart();
    requestAnimationFrame(this.loop);
  }
}
