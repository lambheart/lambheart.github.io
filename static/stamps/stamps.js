const paper = document.querySelector('#paper');
const stage = document.querySelector('main');
const sound = document.querySelector('#sound');
const footer = document.querySelector('footer');
const zh = new URLSearchParams(location.search).get('lang') === 'zh';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

if (zh) {
  document.documentElement.lang = 'zh-CN';
  document.title = '印谱 · 李琬瑜';
  document.querySelector('#home').href = '/zh/';
  paper.ariaLabel = '在此盖印';
  sound.ariaLabel = '声音';
  for (const [id, label] of [['clear', '换张纸'], ['undo', '撤销']]) {
    const button = document.getElementById(id);
    button.ariaLabel = button.title = label;
  }
}

let audio, thud, peel;
function prepareSound() {
  if (sound.ariaPressed !== 'true' || !window.AudioContext) return;
  try {
    audio ??= new AudioContext();
  } catch {
    sound.hidden = true;
    return;
  }
  if (audio.state === 'suspended') audio.resume();
  if (thud) return;

  // A cushioned attack with a short downward pitch sweep as the paper gives.
  const rate = audio.sampleRate;
  thud = audio.createBuffer(1, Math.ceil(rate * .32), rate);
  const body = thud.getChannelData(0);
  let low = 0;
  const soften = 1 - Math.exp(-2 * Math.PI * 240 / rate);
  for (let i = 0; i < body.length; i++) {
    const t = i / rate;
    low += soften * (Math.random() * 2 - 1 - low);
    const phase = 2 * Math.PI * (76 * t + .65 * (1 - Math.exp(-t / .018)));
    body[i] = (1 - Math.exp(-t / .005)) * (
      .38 * Math.sin(phase) * Math.exp(-t / .040)
      + .20 * Math.sin(phase * 1.93) * Math.exp(-t / .030)
      + low * Math.exp(-t / .03)
    );
  }

  // A few overlapping, softly filtered bursts imitate fibres letting go.
  peel = audio.createBuffer(1, Math.ceil(rate * .15), rate);
  const paperNoise = peel.getChannelData(0);
  const fast = 1 - Math.exp(-2 * Math.PI * 1050 / rate);
  const muffle = 1 - Math.exp(-2 * Math.PI * 1600 / rate);
  let high = 0, filtered = 0;
  low = 0;
  for (let i = 0; i < paperNoise.length; i++) {
    const t = i / rate;
    const noise = Math.random() * 2 - 1;
    high += fast * (noise - high);
    low += soften * (noise - low);
    filtered += muffle * (high - low - filtered);
    const pulse = (at, width) => Math.exp(-(((t - at) / width) ** 2));
    paperNoise[i] = filtered * (
      .075 * pulse(.023, .015) + .12 * pulse(.054, .014)
      + .055 * pulse(.073, .009) + .045 * pulse(.092, .02)
    );
  }
}

sound.onclick = () => {
  sound.ariaPressed = String(sound.ariaPressed !== 'true');
  prepareSound();
};

function play(buffer) {
  if (!buffer || sound.ariaPressed !== 'true') return;
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = .96 + Math.random() * .08;
  const gain = audio.createGain();
  gain.gain.value = buffer === peel ? .55 : .69;
  source.connect(gain).connect(audio.destination);
  source.start();
}

const tools = Array.from(stage.querySelectorAll('.tool'), el => {
  const button = el.querySelector('.seal');
  const {name, print, size, ratio, aspect} = el.dataset;
  button.ariaLabel = zh ? `选择${name}印章` : `Select the ${name} seal`;
  return {
    el, button, name, print, size: Number(size), ratio: Number(ratio), aspect: Number(aspect),
    stone: el.querySelector('.stone'), shadow: el.querySelector('.shadow')
  };
});
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));
const smooth = t => t * t * (3 - 2 * t);
let selected, drag, pressing, ready;

function between(from, to, t) {
  const p = {};
  for (const key in from) p[key] = from[key] + t * (to[key] - from[key]);
  return p;
}

// x and y locate the shadow. Lift is measured in multiples of the seal's height.
function place(tool, pose) {
  tool.pose = pose;
  const {x, y, lift, zoom} = pose;
  const {el, button, stone, shadow, height} = tool;
  el.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
  button.style.transform = `translate(-50%, -98%) translateY(${-lift * height}px)`;
  stone.style.transform = `perspective(680px) translateZ(${lift * height * 1.5}px)`;
  shadow.style.transform = `translate(-50%, -50%) scale(${1 + lift}, ${.72 + 3 * lift})`;
  shadow.style.filter = `blur(${height * (.012 + lift * .24)}px)`;
  shadow.style.opacity = .52 / (1 + 11 * lift);
}

function resting(tool, x, y, zoom = 1) {
  const lift = tool === selected && ready ? .18 : .12;
  return {x, y: y + .6 * tool.height * zoom, zoom, lift};
}

// Each seal owns a stable slot even while it is out on the paper.
function layout() {
  const w = innerWidth, h = innerHeight;
  const unit = Math.min(174, Math.max(112, h * .2), h * .32, w * .4);
  const largest = unit * Math.max(...tools.map(tool => tool.size));
  const side = w >= 760 && w > h * 1.1;
  const rack = !!selected;
  const available = w - 64;
  const room = h - (w > 768 && h > 520 ? 240 : 128);
  const scale = rack ? .72 : 1;
  const pitchX = Math.max(70, largest * .78 * scale);
  const pitchY = largest * 1.44 * scale;
  // Compact the collection before wrapping it, preserving space to stamp.
  const across = Math.max(1, Math.floor(available / (rack ? 60 : pitchX)));
  const columns = rack && side
    ? Math.ceil(tools.length / Math.max(1, Math.floor(room / 120)))
    : Math.min(tools.length, across);
  const rows = Math.ceil(tools.length / columns);
  const maxHeight = rack && !side ? h * .26 : Math.max(100, room);
  const fit = Math.min(1, available / (columns * pitchX), maxHeight / (rows * pitchY));
  const gapX = pitchX * fit, gapY = pitchY * fit;

  tools.forEach((tool, i) => {
    tool.height = unit * tool.size;
    tool.width = tool.height * tool.ratio;
    tool.el.style.setProperty('--height', tool.height + 'px');
    tool.el.style.setProperty('--width', tool.width + 'px');
    const row = Math.floor(i / columns), col = i % columns;
    const count = Math.min(columns, tools.length - row * columns);
    let x = w / 2 + (col - (count - 1) / 2) * gapX;
    let y = h * .49 + (row - (rows - 1) / 2) * gapY;
    if (rack && side) x = Math.min(w * .1, 100) + col * gapX;
    if (rack && !side) y = (w <= 768 ? 58 : 77) + (row + .5) * gapY;
    if (tool === selected && tool.home) {
      tool.rest = customRest(tool, tool.home.x * w, tool.home.y * h);
    } else if (tool === selected && ready) {
      tool.rest = resting(tool, w / 2, h * .49);
    } else {
      tool.rest = resting(tool, x, y, scale * fit);
    }
  });
}

function customRest(tool, x, y) {
  const margin = tool.height * .62;
  const side = Math.max(32, tool.width * .56);
  return resting(tool, clamp(x, side, innerWidth - side), clamp(y, margin, innerHeight - margin));
}

function settle(tool) {
  tool.frame = null;
  place(tool, tool.rest);
  tool.el.classList.add('idle');
}

function glide(tool, returnTime = 0) {
  cancelAnimationFrame(tool.frame);
  if (reduced.matches || !tool.pose) return settle(tool);
  tool.el.classList.remove('idle');
  const start = tool.pose;
  const began = performance.now();
  function tick(now) {
    const t = clamp((now - began - (returnTime ? 45 : 0)) / (returnTime || 300), 0, 1);
    if (t === 1) return settle(tool);
    place(tool, between(start, tool.rest, returnTime ? smooth(t) : 1 - (1 - t) ** 3));
    tool.frame = requestAnimationFrame(tick);
  }
  tool.frame = requestAnimationFrame(tick);
}

function select(tool) {
  selected = tool;
  ready = !!tool && !tool.home;
  paper.ariaDisabled = String(!tool);
  paper.tabIndex = tool ? 0 : -1;
  layout();
  for (const item of tools) {
    item.button.ariaPressed = String(item === tool);
    item.el.classList.toggle('selected', item === tool);
    item.el.style.zIndex = item === tool ? 1 : 0;
    glide(item);
  }
}

function impress(tool, print) {
  const mark = new Image();
  mark.src = tool.print;
  mark.alt = zh ? `${tool.name}印记` : `${tool.name} seal impression`;
  mark.className = 'print';
  mark.classList.toggle('from-black', tool.el.dataset.paper === 'black');
  mark.style.height = tool.width + 'px';
  mark.style.width = tool.width * tool.aspect + 'px';
  mark.style.left = 100 * print.x / innerWidth + '%';
  mark.style.top = 100 * print.y / innerHeight + '%';
  mark.style.transform = 'translate(-50%, -50%)';
  mark.style.opacity = .9 + Math.random() * .1;
  paper.append(mark);
  footer.hidden = false;
  play(thud);
}

// Keep the paper's one-pixel give independent of the seal's travel.
function dipPaper(tool, depth) {
  const offset = depth ? `0 ${depth}px` : '';
  paper.style.translate = offset;
  tool.el.style.translate = offset;
}

function press(x, y) {
  if (!selected || pressing || drag) return;
  prepareSound();
  const tool = selected;
  cancelAnimationFrame(tool.frame);
  ready = false;
  layout();
  const half = tool.width / 2;
  const halfWidth = half * Math.max(.6, tool.aspect);
  const print = {
    x: clamp(x, halfWidth, innerWidth - halfWidth),
    y: clamp(y, half, innerHeight - half)
  };
  if (reduced.matches) {
    impress(tool, print);
    settle(tool);
    return;
  }

  const start = tool.pose;
  const target = {...print, y: print.y + half, lift: 0, zoom: 1};
  const raised = {...target, lift: .43};
  const released = {...target, lift: Math.max(.42, tool.ratio + .08)};
  tool.el.classList.remove('idle');
  pressing = tool;

  // Longer reaches take more time. Contact and the slow reveal keep the same rhythm.
  const travel = p => 215 + Math.min(175, Math.hypot(p.x - target.x, p.y - target.y) * .27);
  const approach = travel(start);
  const impact = approach + 145;
  const release = impact + 225;
  const reveal = release + 290;
  const began = performance.now();
  let struck = false;
  let lifted = false;

  function tick(now) {
    const ms = Math.max(0, now - began);
    if (!struck && ms >= impact) {
      struck = true;
      impress(tool, print);
    }
    if (ms < approach) {
      const t = ms / approach;
      const p = between(start, raised, smooth(t));
      p.lift += .07 * Math.sin(Math.PI * t);
      place(tool, p);
    } else if (ms < impact) {
      place(tool, between(raised, target, ((ms - approach) / (impact - approach)) ** 2.6));
    } else if (ms < release) {
      dipPaper(tool, smooth(Math.min(1, (ms - impact) / 55)));
      place(tool, target);
    } else if (ms < reveal) {
      if (!lifted) {
        lifted = true;
        play(peel);
      }
      const t = (ms - release) / (reveal - release);
      dipPaper(tool, 1 - smooth(Math.min(1, t * 2.5)));
      place(tool, between(target, released, smooth(t)));
    } else {
      dipPaper(tool, 0);
      pressing = null;
      // A new press can start as soon as the ink is visible.
      place(tool, released);
      return glide(tool, travel(tool.rest));
    }
    tool.frame = requestAnimationFrame(tick);
  }
  tool.frame = requestAnimationFrame(tick);
}

function activate(tool, x, y) {
  if (pressing) return;
  if (selected !== tool || (!ready && !tool.home)) select(tool);
  else press(x, y);
}

for (const tool of tools) {
  const {button} = tool;
  button.onpointerdown = e => {
    if (pressing || drag || e.button !== 0) return;
    prepareSound();
    button.setPointerCapture(e.pointerId);
    const rect = button.getBoundingClientRect();
    drag = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      dx: rect.left + rect.width / 2 - e.clientX, dy: rect.top + rect.height / 2 - e.clientY
    };
  };
  button.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.moved = true;
      if (tool !== selected) select(tool);
      ready = false;
      cancelAnimationFrame(tool.frame);
      tool.el.classList.remove('idle');
    }
    place(tool, customRest(tool, e.clientX + drag.dx, e.clientY + drag.dy));
  };
  button.onpointerup = e => {
    if (drag?.id !== e.pointerId) return;
    const {moved, dx, dy} = drag;
    drag = null;
    if (moved) {
      tool.home = {x: (e.clientX + dx) / innerWidth, y: (e.clientY + dy) / innerHeight};
      layout();
      settle(tool);
    } else activate(tool, e.clientX, e.clientY);
  };
  button.onlostpointercapture = e => {
    if (drag?.id === e.pointerId) {
      drag = null;
      select(selected);
    }
  };
  button.onclick = e => {
    if (!e.detail) activate(tool, innerWidth / 2, innerHeight / 2);
  };
}

// When a seal moves instantly, a touch can end with a click on the paper
// underneath it. Only stamp for a tap that started on the paper.
let startedOnPaper = false;
stage.onpointerdown = e => { startedOnPaper = e.target === paper; };
paper.onclick = e => {
  if (startedOnPaper || !e.detail) press(e.clientX, e.clientY);
};
paper.onkeydown = e => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    press(innerWidth / 2, innerHeight / 2);
  }
};
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !pressing && !drag) select(null);
});

function stopMotion() {
  if (pressing) dipPaper(pressing, 0);
  pressing = drag = null;
  for (const tool of tools) cancelAnimationFrame(tool.frame);
}

document.querySelector('#clear').onclick = () => {
  stopMotion();
  paper.replaceChildren();
  footer.hidden = true;
  for (const tool of tools) tool.home = null;
  select(null);
};
document.querySelector('#undo').onclick = () => {
  if (pressing) return;
  paper.lastElementChild?.remove();
  footer.hidden = !paper.childElementCount;
};
function resize() {
  stopMotion();
  layout();
  for (const tool of tools) settle(tool);
}
window.addEventListener('resize', resize);
resize();
