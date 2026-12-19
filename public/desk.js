import { t } from './i18n.js';
// The viewport extends under the sheets. Only automatic framing consults
// this rectangle. Pan, zoom under the pointer and drops use the whole desk.
const clamp = (n,max) => Math.max(0,Math.min(n,max));

export function clearWorkspace(width, height, papers) {
  const full = {x:0,y:0,width,height};
  const boxes = papers.filter(r => r.width > 0 && r.height > 0).map(r => ({
    l:clamp(r.x-6,width), t:clamp(r.y-6,height),
    r:clamp(r.x+r.width+6,width), b:clamp(r.y+r.height+6,height),
  }));
  // With three sheets, checking every pair of vertical edges is inexpensive.
  const edges = [...new Set([0,width,...boxes.flatMap(r => [r.l,r.r])])].sort((a,b) => a-b);
  let best = full, score = 0;
  const consider = (x,y,w,h) => {
    if (w < 88 || h < 76) return;
    const area = w*h;
    const weight = area * Math.min(1,w/h*2.2,h/w*3.3);
    if (weight > score) { score = weight; best = {x,y,width:w,height:h}; }
  };
  for (const left of edges) {
    for (const right of edges) {
      if (right <= left) continue;
      const across = boxes.filter(r => r.r > left && r.l < right).sort((a,b) => a.t-b.t);
      let y = 0;
      for (const r of across) {
        consider(left,y,right-left,r.t-y);
        y = Math.max(y,r.b);
      }
      consider(left,y,right-left,height-y);
    }
  }
  return best;
}

export function placePaper(width, height, paper, pos, margin) {
  const spanX = Math.max(0,width-paper.width-2*margin);
  const spanY = Math.max(0,height-paper.height-2*margin);
  return {
    x: Math.round(margin+clamp(pos.x,1)*spanX),
    // Anchor to the title so folding a sheet does not move it down the desk.
    y: Math.round(margin+clamp(pos.y*(height-2*margin),spanY)),
  };
}

export function installDesk({ boardKey, beforeDrag, onLayout }) {
  const $ = id => document.getElementById(id);
  const frame = $('viewport').parentElement;
  const brief = $('brief-paper'), library = $('library-paper');
  const papers = [...frame.querySelectorAll('.desk-paper')];
  const order = [...papers];
  let drag, compact, memory = {}, key;
  const inset = () => frame.clientWidth < 710 ? 8 : Math.min(26, Math.round(frame.clientWidth * .014));
  const titleRow = paper => frame.clientWidth <= 450 && !memory[paper.id].folded ? 55 : 0;
  function bringForward(paper) {
    order.splice(order.indexOf(paper),1);
    order.push(paper);
    order.forEach((node,i) => node.style.zIndex = String(i+3));
  }
  function save() {
    try { localStorage.setItem(key,JSON.stringify(memory)); } catch { /* Session-only in a private window. */ }
  }
  function readLayout() {
    key = 'mdb.desk.1:' + (boardKey || location.pathname) + (compact ? ':small' : ':wide');
    let data;
    try { data = JSON.parse(localStorage.getItem(key)); } catch { /* Use the paper margins. */ }
    memory = {};
    for (const paper of papers) {
      const prev = data?.[paper.id];
      const pos = prev?.position;
      memory[paper.id] = {
        folded:typeof prev?.folded === 'boolean' ? prev.folded : compact,
        position:Number.isFinite(pos?.x) && Number.isFinite(pos?.y) ? pos : null,
      };
    }
  }
  function fold(paper,folded) {
    const button = paper.querySelector('.paper-fold');
    const label = (folded ? t('展开', 'Expand ') : t('收起', 'Collapse ')) + paper.getAttribute('aria-label');
    button.title = label;
    button.setAttribute('aria-label',label);
    button.setAttribute('aria-expanded',String(!folded));
    paper.classList.toggle('is-folded',folded);
    $(button.getAttribute('aria-controls')).hidden = folded;
  }
  function put(paper,x,y) {
    paper.style.left = Math.round(x)+'px';
    paper.style.top = Math.round(y)+'px';
  }
  function layout() {
    const w = frame.clientWidth, h = frame.clientHeight;
    if (!w || !h || $('viewport').inert || drag) return;
    const small = w < 840 || h < 420;
    if (small !== compact) {
      compact = small;
      readLayout();
      for (const paper of papers) fold(paper,memory[paper.id].folded);
    }
    const gap = h < 640 ? 16 : 22, edge = inset(), usable = h-edge*2;
    // On a narrow surface keep all collapsed titles reachable above the open page.
    if (w <= 450) {
      for (const [i,paper] of papers.entries()) {
        const {position} = memory[paper.id];
        const start = titleRow(paper);
        paper.style.maxHeight = Math.max(48,usable-start)+'px';
        const size = {width:paper.offsetWidth,height:paper.offsetHeight};
        const pos = position || {x:i/2,y:0};
        const point = placePaper(w,h-start,size,pos,edge);
        put(paper,point.x,start+point.y);
      }
      return;
    }
    const stacked = !memory[library.id].position;
    const libraryMin = memory[library.id].folded ? 52 : Math.min(190, Math.round(usable*.37));
    brief.style.maxHeight = Math.max(62,stacked ? usable-gap-libraryMin : usable)+'px';
    $('context-paper').style.maxHeight = Math.max(58,usable)+'px';
    const top = edge+brief.offsetHeight+gap;
    // A short stack can grow when carried to a taller space, without jumping
    // upward at the moment the pointer is released.
    const available = stacked ? h-edge-top : Math.max(libraryMin,usable*(1-memory[library.id].position.y));
    library.style.maxHeight = Math.max(54,available)+'px';
    for (const paper of papers) {
      const pos = memory[paper.id].position;
      const size = {width:paper.offsetWidth,height:paper.offsetHeight};
      if (pos) {
        const point = placePaper(w,h,size,pos,edge);
        put(paper,point.x,point.y);
      } else if (paper === library) {
        put(paper, edge, top);
      } else put(paper, paper === brief ? edge : w-edge-size.width, edge);
    }
  }
  function workspace() {
    return clearWorkspace(frame.clientWidth,frame.clientHeight,papers.map(node => ({
      x:node.offsetLeft, y:node.offsetTop, width:node.offsetWidth, height:node.offsetHeight,
    })));
  }
  function remember(paper,x,y) {
    const margin = inset();
    const start = titleRow(paper);
    memory[paper.id].position = {
      x:clamp((x-margin) / Math.max(1,frame.clientWidth - paper.offsetWidth - margin*2),1),
      y:clamp((y-margin-start) / Math.max(1,frame.clientHeight - start - margin*2),1),
    };
    save();
    layout();
  }
  function toggle(paper) {
    const item = memory[paper.id];
    if (compact && item.folded) {
      for (const other of papers) if (other !== paper) {
        memory[other.id].folded = true;
        fold(other,true);
      }
    }
    item.folded = !item.folded;
    fold(paper,item.folded);
    bringForward(paper);
    save();
    layout();
  }
  function end(cancel) {
    if (!drag) return;
    const {paper,handle,id,moved} = drag;
    drag = null;
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
    paper.classList.remove('is-moving');
    if (moved && !cancel) remember(paper,paper.offsetLeft,paper.offsetTop);
    else layout();
  }
  for (const paper of papers) {
    const handle = paper.querySelector('.paper-grip');
    handle.title = t('拖动或用方向键移动，双击归位', 'Drag or use the arrow keys to move. Double-click to reset.');
    const reset = () => { memory[paper.id].position = null; save(); layout(); };
    const foldButton = paper.querySelector('.paper-fold');
    foldButton.onclick = () => toggle(paper);
    paper.addEventListener('pointerdown',() => bringForward(paper),true);
    paper.addEventListener('focusin',() => bringForward(paper));
    handle.ondblclick = reset;
    handle.onkeydown = e => {
      if (e.key === 'Home') { e.preventDefault(); reset(); return; }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(paper); return; }
      const step = {ArrowUp:[0,-18],ArrowDown:[0,18],ArrowLeft:[-18,0],ArrowRight:[18,0]}[e.key];
      if (!step) return;
      e.preventDefault();
      remember(paper,paper.offsetLeft+step[0],paper.offsetTop+step[1]);
    };
    handle.onpointerdown = e => {
      if (drag || !e.isPrimary || e.button !== 0) return;
      beforeDrag();
      handle.setPointerCapture(e.pointerId);
      drag = { paper, handle, id:e.pointerId, left:paper.offsetLeft, top:paper.offsetTop, x:e.clientX,y:e.clientY };
    };
    handle.onpointermove = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
      if (!drag.moved && Math.hypot(dx,dy) < 4) return;
      drag.moved = true;
      paper.classList.add('is-moving');
      const m = inset(), top = m+titleRow(paper);
      put(paper,m+clamp(drag.left+dx-m,frame.clientWidth-paper.offsetWidth-2*m),
        top+clamp(drag.top+dy-top,frame.clientHeight-paper.offsetHeight-top-m));
    };
    handle.onpointerup = e => {
      if (drag?.id !== e.pointerId) return;
      const expand = !drag.moved && memory[paper.id].folded;
      end(false);
      if (expand) toggle(paper);
    };
    handle.onpointercancel = handle.onlostpointercapture = e => { if (drag?.id === e.pointerId) end(true); };
  }
  window.addEventListener('blur', () => end(true));
  window.addEventListener('keydown', e => {
    if (drag && e.key === 'Escape') {
      e.stopImmediatePropagation();
      e.preventDefault();
      end(true);
    }
  },true);
  function reset() {
    end(true);
    for (const paper of papers) {
      memory[paper.id] = {folded:compact,position:null};
      fold(paper,compact);
    }
    save();
    layout();
  }
  layout();
  let raf;
  const observer = new ResizeObserver(() => {
    if (drag || $('viewport').inert) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { layout(); if (!drag && !$('viewport').inert) onLayout(); });
  });
  observer.observe(frame);
  for (const paper of papers) observer.observe(paper);
  return { layout,reset,workspace,get dragging(){ return !!drag; } };
}
