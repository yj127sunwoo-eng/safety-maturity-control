// 중앙 무대: 로봇 5대, 연결선, 데이터 패킷, 홀로그램 (SVG)
const NS = 'http://www.w3.org/2000/svg';

export const STATUS_COLOR = {
  idle: '#6f7f99',
  working: '#3aa2ff',
  approval: '#ff9f3a',
  done: '#2fe08a',
  error: '#ff4f64',
  unknown: '#4b5568',
};

// viewBox 1000 x 640 기준 배치
export const LAYOUT = {
  orchestrator: { x: 500, y: 118, s: 1.08, monitors: ['left', 'right'], anchor: [500, 160] },
  'safety-process-planner': { x: 165, y: 228, s: 0.95, monitors: ['right'], anchor: [240, 222] },
  'database-architect': { x: 165, y: 458, s: 0.95, monitors: ['right'], anchor: [240, 452] },
  'fullstack-developer': { x: 835, y: 228, s: 0.95, monitors: ['left'], anchor: [760, 222] },
  'qa-security-reviewer': { x: 835, y: 458, s: 0.95, monitors: ['left'], anchor: [760, 452] },
  other: { x: 690, y: 62, anchor: [690, 62] },
  hologram: { x: 500, y: 470, anchor: [500, 345] },
};

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) e.setAttribute(k, v);
  }
  if (parent) parent.appendChild(e);
  return e;
}

function defs(svg) {
  const d = el('defs', {}, svg);
  d.innerHTML = `
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="3.2" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="glowStrong" x="-100%" y="-100%" width="300%" height="300%">
      <feGaussianBlur stdDeviation="6" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <linearGradient id="gBody" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2a4a7d"/><stop offset="1" stop-color="#122746"/>
    </linearGradient>
    <linearGradient id="gHead" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3a62a0"/><stop offset="1" stop-color="#1a3561"/>
    </linearGradient>
    <linearGradient id="gDesk" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#16325c"/><stop offset="1" stop-color="#081830"/>
    </linearGradient>
    <linearGradient id="gCone" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="#3aa2ff" stop-opacity="0.42"/>
      <stop offset="0.55" stop-color="#3aa2ff" stop-opacity="0.12"/>
      <stop offset="1" stop-color="#3aa2ff" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="gFloor" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#3aa2ff" stop-opacity="0.35"/>
      <stop offset="1" stop-color="#3aa2ff" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
      <path d="M40 0H0V40" fill="none" stroke="#1d3b6b" stroke-width="0.6" opacity="0.45"/>
    </pattern>
    <clipPath id="clipScreen"><rect x="-22" y="-24" width="44" height="30" rx="2"/></clipPath>
  `;
}

function monitor(parent, side) {
  const s = side === 'left' ? -1 : 1;
  const g = el('g', { class: `monitor monitor-${side}`, transform: `translate(${s * 66},-4)` }, parent);
  el('rect', { x: -3, y: 6, width: 6, height: 24, fill: '#1c3a66' }, g);
  el('rect', { x: -12, y: 28, width: 24, height: 4, rx: 2, fill: '#1c3a66' }, g);
  el('rect', { class: 'screen-glow', x: -26, y: -28, width: 52, height: 38, rx: 4, fill: 'var(--c)', opacity: 0.18, filter: 'url(#glowStrong)' }, g);
  el('rect', { x: -26, y: -28, width: 52, height: 38, rx: 4, fill: '#051427', stroke: 'var(--c)', 'stroke-width': 1.6 }, g);
  const clip = el('g', { 'clip-path': 'url(#clipScreen)' }, g);
  const lines = el('g', { class: 'code' }, clip);
  for (let i = 0; i < 12; i++) {
    const w = 10 + ((i * 37) % 26);
    el('rect', { x: -19 + (i % 3 === 0 ? 0 : 5), y: -22 + i * 5, width: w, height: 2.2, rx: 1, fill: 'var(--c)', opacity: 0.75 }, lines);
  }
  el('rect', { class: 'scan', x: -22, y: -24, width: 44, height: 3, fill: '#ffffff', opacity: 0.25 }, clip);
  return g;
}

function robot(parent, key, def, meta) {
  const L = LAYOUT[key];
  const root = el('g', { class: 'robot', id: `robot-${key}`, 'data-status': 'idle', 'data-activity': 'idle', transform: `translate(${L.x},${L.y})` }, parent);
  root.style.setProperty('--c', STATUS_COLOR.idle);
  root.setAttribute('data-look', L.monitors.length === 1 ? L.monitors[0] : 'right');
  const rig = el('g', { transform: `scale(${L.s})` }, root);

  // 바닥 조명과 상태 링
  el('ellipse', { class: 'floor', cx: 0, cy: 60, rx: 92, ry: 16, fill: 'var(--c)', opacity: 0.16, filter: 'url(#glowStrong)' }, rig);
  el('ellipse', { class: 'ring', cx: 0, cy: 60, rx: 74, ry: 11, fill: 'none', stroke: 'var(--c)', 'stroke-width': 1.6, 'stroke-dasharray': '10 7' }, rig);
  el('ellipse', { cx: 0, cy: 60, rx: 88, ry: 14, fill: 'none', stroke: 'var(--c)', 'stroke-width': 0.6, opacity: 0.5 }, rig);

  const bot = el('g', { class: 'bot' }, rig);

  // 몸통
  el('rect', { x: -31, y: -24, width: 62, height: 54, rx: 15, fill: 'url(#gBody)', stroke: '#6d9fe6', 'stroke-width': 1.3 }, bot);
  el('path', { d: 'M-20 -12 H20 M-20 18 H20', stroke: '#3d6aa8', 'stroke-width': 1 }, bot);
  el('circle', { class: 'core', cx: 0, cy: 3, r: 7.5, fill: 'var(--c)', filter: 'url(#glow)' }, bot);
  el('circle', { cx: 0, cy: 3, r: 11.5, fill: 'none', stroke: 'var(--c)', 'stroke-width': 1, opacity: 0.6 }, bot);

  // 팔 (어깨 기준 회전)
  for (const side of ['l', 'r']) {
    const s = side === 'l' ? -1 : 1;
    const sh = el('g', { transform: `translate(${s * 33},-13)` }, bot);
    const arm = el('g', { class: `arm arm-${side}` }, sh);
    el('path', { d: `M0 0 C ${s * 12} 10, ${s * 10} 24, ${s * -12} 37`, stroke: '#4f82c9', 'stroke-width': 7, 'stroke-linecap': 'round', fill: 'none' }, arm);
    el('circle', { class: 'hand', cx: s * -12, cy: 37, r: 5.6, fill: '#8bb9ff', stroke: 'var(--c)', 'stroke-width': 1.2 }, arm);
    el('circle', { cx: 0, cy: 0, r: 7.5, fill: '#2b4f86', stroke: '#6d9fe6', 'stroke-width': 1.2 }, sh);
  }

  // 머리 (목 기준 회전)
  const neck = el('g', { transform: 'translate(0,-25)' }, bot);
  el('rect', { x: -6, y: -9, width: 12, height: 10, fill: '#1d3a66' }, neck);
  const head = el('g', { class: 'head' }, neck);
  el('rect', { x: -32, y: -55, width: 64, height: 47, rx: 17, fill: 'url(#gHead)', stroke: '#86b6ff', 'stroke-width': 1.4 }, head);
  el('rect', { x: -36, y: -40, width: 5, height: 16, rx: 2, fill: '#2b4f86' }, head);
  el('rect', { x: 31, y: -40, width: 5, height: 16, rx: 2, fill: '#2b4f86' }, head);
  el('rect', { x: -24, y: -45, width: 48, height: 22, rx: 11, fill: '#030c1a', stroke: 'var(--c)', 'stroke-opacity': 0.7, 'stroke-width': 1.2 }, head);
  const eyes = el('g', { class: 'eyes', filter: 'url(#glow)' }, head);
  el('rect', { class: 'eye', x: -15, y: -39, width: 10, height: 9, rx: 3.5, fill: 'var(--c)' }, eyes);
  el('rect', { class: 'eye', x: 5, y: -39, width: 10, height: 9, rx: 3.5, fill: 'var(--c)' }, eyes);
  el('line', { x1: 0, y1: -55, x2: 0, y2: -67, stroke: '#86b6ff', 'stroke-width': 2 }, head);
  el('circle', { class: 'beacon', cx: 0, cy: -70, r: 4.2, fill: 'var(--c)', filter: 'url(#glow)' }, head);

  // 책상, 키보드, 모니터
  for (const side of L.monitors) monitor(rig, side);
  el('path', { d: 'M-90 30 H90 L80 46 H-80 Z', fill: 'url(#gDesk)', stroke: 'var(--c)', 'stroke-opacity': 0.55, 'stroke-width': 1.2 }, rig);
  el('line', { class: 'desk-led', x1: -70, y1: 41, x2: 70, y2: 41, stroke: 'var(--c)', 'stroke-width': 1.6, opacity: 0.8, filter: 'url(#glow)' }, rig);
  const kb = el('g', { class: 'keyboard' }, rig);
  el('rect', { x: -32, y: 23, width: 64, height: 8, rx: 2, fill: '#10294d', stroke: '#3f72b8', 'stroke-width': 0.8 }, kb);
  for (let i = 0; i < 9; i++) el('rect', { class: 'key', x: -28 + i * 6.5, y: 25.5, width: 4.5, height: 3, rx: 0.8, fill: '#3f72b8' }, kb);

  // 말풍선 (승인 대기 !, 완료 ✓, 오류 ⚠)
  const bubbleOuter = el('g', { class: 'bubble', transform: 'translate(44,-96)' }, rig);
  const bubble = el('g', { class: 'bubble-in' }, bubbleOuter);
  el('circle', { r: 13, fill: '#061428', stroke: 'var(--c)', 'stroke-width': 2, filter: 'url(#glow)' }, bubble);
  el('text', { class: 'bubble-text', y: 5.5, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 800, fill: 'var(--c)' }, bubble).textContent = '';

  // 동시 실행 배지
  const badge = el('g', { class: 'badge', transform: 'translate(-46,-96)' }, rig);
  el('rect', { x: -19, y: -11, width: 38, height: 22, rx: 11, fill: '#3aa2ff', filter: 'url(#glow)' }, badge);
  el('text', { class: 'badge-text', y: 5, 'text-anchor': 'middle', 'font-size': 12.5, 'font-weight': 800, fill: '#03101f' }, badge).textContent = '×2';

  // 이름표
  const label = el('g', { class: 'label', transform: `translate(0,${key === 'orchestrator' ? 76 : 80})` }, root);
  el('text', { class: 'name', y: 0, 'text-anchor': 'middle' }, label).textContent = def.name;
  el('text', { class: 'agent-id', y: 16, 'text-anchor': 'middle' }, label).textContent = def.id;
  const pill = el('g', { class: 'pill', transform: 'translate(0,34)' }, label);
  el('rect', { class: 'pill-bg', x: -44, y: -11, width: 88, height: 22, rx: 11 }, pill);
  el('text', { class: 'pill-text', y: 4.5, 'text-anchor': 'middle' }, pill).textContent = '대기';
  el('text', { class: 'task', y: 62, 'text-anchor': 'middle' }, label).textContent = meta?.task || '';
  el('text', { class: 'tool', y: 79, 'text-anchor': 'middle' }, label).textContent = '';
  return root;
}

function link(parent, id, d, cls = '') {
  const g = el('g', { class: `link ${cls}`, id: `link-${id}`, 'data-state': 'idle' }, parent);
  el('path', { class: 'link-base', d }, g);
  const flow = el('path', { class: 'link-flow', d }, g);
  return { g, path: flow };
}

function curve(a, b, bend = 90) {
  const [x1, y1] = a;
  const [x2, y2] = b;
  const dir = x2 < x1 ? 1 : -1;
  return `M${x1} ${y1} C ${x1} ${y1 + bend}, ${x2 + dir * 130} ${y2}, ${x2} ${y2}`;
}

function hologram(parent, modules) {
  const L = LAYOUT.hologram;
  const g = el('g', { class: 'holo', transform: `translate(${L.x},${L.y})` }, parent);
  el('ellipse', { cx: 0, cy: 92, rx: 230, ry: 46, fill: 'url(#gFloor)' }, g);
  el('polygon', { class: 'cone', points: '-160,92 160,92 108,-128 -108,-128', fill: 'url(#gCone)' }, g);
  el('ellipse', { cx: 0, cy: 92, rx: 175, ry: 31, fill: 'rgba(20,70,140,0.25)', stroke: '#3aa2ff', 'stroke-width': 1.8, filter: 'url(#glow)' }, g);
  el('ellipse', { class: 'holo-ring', cx: 0, cy: 92, rx: 140, ry: 24, fill: 'none', stroke: '#7cc4ff', 'stroke-width': 1.4, 'stroke-dasharray': '18 10' }, g);
  el('ellipse', { class: 'holo-ring rev', cx: 0, cy: 92, rx: 200, ry: 38, fill: 'none', stroke: '#3aa2ff', 'stroke-width': 0.8, 'stroke-dasharray': '4 9', opacity: 0.7 }, g);
  el('rect', { class: 'holo-scan', x: -120, y: 80, width: 240, height: 2, fill: '#bfe6ff', opacity: 0.45 }, g);
  for (let i = 0; i < 14; i++) {
    const x = -120 + ((i * 53) % 240);
    el('circle', { class: 'spark', cx: x, cy: 80, r: 1.6, fill: '#9fd8ff', style: `animation-delay:${(i * 0.37) % 4}s` }, g);
  }
  const title = el('g', { class: 'holo-title', filter: 'url(#glow)' }, g);
  el('text', { y: -104, 'text-anchor': 'middle', class: 'holo-t1' }, title).textContent = '안전성숙도 통합관리 시스템';
  el('text', { y: -86, 'text-anchor': 'middle', class: 'holo-t2' }, title).textContent = 'SAFETY MATURITY INTEGRATED PLATFORM';

  const nodes = [];
  modules.forEach((m, i) => {
    const x = i === 0 ? -72 : 72;
    const outer = el('g', { transform: `translate(${x},-18)` }, g);
    const n = el('g', { class: 'holo-node' }, outer);
    el('circle', { r: 40, fill: 'rgba(8,30,60,0.55)', stroke: '#2f6fb8', 'stroke-width': 1 }, n);
    el('circle', { r: 33, fill: 'none', stroke: '#1d4278', 'stroke-width': 6 }, n);
    const arc = el('circle', { class: 'holo-arc', r: 33, fill: 'none', stroke: '#3aa2ff', 'stroke-width': 6, 'stroke-linecap': 'round', transform: 'rotate(-90)', 'stroke-dasharray': `0 ${2 * Math.PI * 33}`, filter: 'url(#glow)' }, n);
    const pct = el('text', { class: 'holo-pct', y: 2, 'text-anchor': 'middle' }, n);
    const sub = el('text', { class: 'holo-sub', y: 17, 'text-anchor': 'middle' }, n);
    el('text', { class: 'holo-name', y: 60, 'text-anchor': 'middle' }, n).textContent = m.short;
    nodes.push({ arc, pct, sub });
  });
  return { g, nodes };
}

export function buildStage(svg, agents) {
  svg.innerHTML = '';
  defs(svg);
  el('rect', { x: 0, y: 0, width: 1000, height: 640, fill: 'url(#grid)' }, svg);
  // 배경 동심원
  const bg = el('g', { class: 'bg-rings' }, svg);
  for (const r of [120, 210, 300]) el('circle', { cx: 500, cy: 330, r, fill: 'none', stroke: '#1b3a6b', 'stroke-width': 0.8, 'stroke-dasharray': '2 8' }, bg);

  const links = {};
  const linkLayer = el('g', { class: 'links' }, svg);
  const orchA = LAYOUT.orchestrator.anchor;
  for (const k of ['safety-process-planner', 'database-architect', 'fullstack-developer', 'qa-security-reviewer']) {
    links[`orchestrator>${k}`] = link(linkLayer, `orchestrator-${k}`, curve(orchA, LAYOUT[k].anchor, k.includes('planner') || k.includes('fullstack') ? 60 : 210), 'hub');
  }
  // 업무 흐름 체인: 기획 → DB → 개발 → 검증
  links['safety-process-planner>database-architect'] = link(linkLayer, 'chain-1', 'M60 250 C 18 300, 18 400, 60 470', 'chain');
  links['database-architect>fullstack-developer'] = link(linkLayer, 'chain-2', 'M245 500 C 360 640, 640 640, 755 500', 'chain');
  links['fullstack-developer>qa-security-reviewer'] = link(linkLayer, 'chain-3', 'M940 250 C 982 300, 982 400, 940 470', 'chain');
  links['orchestrator>hologram'] = link(linkLayer, 'holo', 'M500 300 L500 345', 'holo-link');
  links['orchestrator>other'] = link(linkLayer, 'other', 'M548 70 L640 62', 'hub');

  const holo = hologram(svg, [
    { short: '안전포상관리' },
    { short: '교육 효과성 관리' },
  ]);

  const robots = {};
  for (const a of agents) robots[a.key] = robot(svg, a.key, a);

  // 기타 에이전트 칩
  const other = el('g', { class: 'other-chip', transform: `translate(${LAYOUT.other.x},${LAYOUT.other.y})` }, svg);
  el('rect', { x: -6, y: -15, width: 190, height: 30, rx: 15, fill: '#0a1d3a', stroke: '#3aa2ff', 'stroke-width': 1 }, other);
  el('circle', { cx: 12, cy: 0, r: 5, fill: '#3aa2ff', filter: 'url(#glow)' }, other);
  el('text', { class: 'other-text', x: 24, y: 5 }, other).textContent = '기타 에이전트';

  const packets = el('g', { class: 'packets' }, svg);
  return { svg, links, robots, holo, other, packets };
}

export function updateRobot(stage, key, v) {
  const r = stage.robots[key];
  if (!r) return;
  r.setAttribute('data-status', v.status);
  r.setAttribute('data-activity', v.activity);
  r.style.setProperty('--c', STATUS_COLOR[v.status] || STATUS_COLOR.idle);
  r.querySelector('.pill-text').textContent = v.statusLabel;
  r.querySelector('.task').textContent = v.task || '';
  r.querySelector('.tool').textContent = v.tool || '';
  const badge = r.querySelector('.badge');
  badge.style.display = v.runs > 1 ? '' : 'none';
  r.querySelector('.badge-text').textContent = `×${v.runs}`;
  const b = r.querySelector('.bubble-text');
  b.textContent = { approval: '!', done: '✓', error: '⚠' }[v.status] || '';
  r.querySelector('.bubble').style.display = b.textContent ? '' : 'none';
  r.classList.toggle('flash-error', !!v.flashError);
}

export function setLinkState(stage, id, state) {
  const l = stage.links[id];
  if (l) l.g.setAttribute('data-state', state);
}

export function setOther(stage, count) {
  stage.other.style.display = count > 0 ? '' : 'none';
  stage.other.querySelector('.other-text').textContent = `기타 에이전트 실행 중 ${count}`;
}

export function setHologram(stage, values) {
  values.forEach((v, i) => {
    const n = stage.holo.nodes[i];
    if (!n) return;
    const c = 2 * Math.PI * 33;
    n.arc.setAttribute('stroke-dasharray', `${(c * v.pct) / 100} ${c}`);
    n.pct.textContent = `${v.pct}%`;
    n.sub.textContent = `${v.done}/${v.total} 단계`;
  });
}

/** 연결선을 따라 빛나는 데이터 패킷을 이동시킨다 */
export function firePacket(stage, from, to, color = '#7cc4ff') {
  let id = `${from}>${to}`;
  let reverse = false;
  if (!stage.links[id]) {
    id = `${to}>${from}`;
    reverse = true;
  }
  const l = stage.links[id];
  if (!l) return;
  const path = l.path;
  const len = path.getTotalLength();
  const g = el('g', {}, stage.packets);
  const trail = [];
  for (let i = 0; i < 5; i++) {
    trail.push(el('circle', { r: 5 - i * 0.8, fill: color, opacity: 1 - i * 0.18, filter: i === 0 ? 'url(#glowStrong)' : 'url(#glow)' }, g));
  }
  l.g.classList.add('burst');
  const dur = 1100;
  const t0 = performance.now();
  function step(t) {
    const p = Math.min((t - t0) / dur, 1);
    trail.forEach((c, i) => {
      const q = Math.max(p - i * 0.035, 0);
      const e = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2;
      const pt = path.getPointAtLength((reverse ? 1 - e : e) * len);
      c.setAttribute('cx', pt.x);
      c.setAttribute('cy', pt.y);
    });
    if (p < 1) requestAnimationFrame(step);
    else {
      g.remove();
      l.g.classList.remove('burst');
    }
  }
  requestAnimationFrame(step);
}
