// The skills mind map. Draws the right-angle links from the logo to each group and from each
// group to its skills, then sends packets along them, like the ones in the scene.
// On wide screens it also moves the map out of its section into the space above the name
// on the opening screen. Without this script the map still reads as headings and lists in
// its own section; it only has no links.
const map = document.querySelector('.map');
const svg = map.querySelector('.map-links');
const core = map.querySelector('.map-core');
const groups = [...map.querySelectorAll('.group')];
const section = map.parentNode;
const slot = document.getElementById('hero-map');
const tree = matchMedia('(max-width: 1160px)'); // the same width at which the stylesheet stacks the map
const SMALLEST = 0.7; // shrunk further than this to fit the opening screen, the map is too small to read
const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SVG = 'http://www.w3.org/2000/svg';
const SPEED = 330;       // pixels a second
const TAIL = [8, 6, 4];  // a packet is a square with two smaller ones trailing it

// One route per skill: the corners a packet passes on its way there from the logo.
let routes = [];

function link(points, name) {
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M' + points.map(p => p.join(' ')).join('L'));
  path.setAttribute('pathLength', 1); // lets the stylesheet draw every link in, whatever its length
  if (name) path.setAttribute('class', name);
  svg.prepend(path);
  return path;
}

// The map goes above the name when it is laid out as a map and fits there; otherwise it
// stays in its own section further down.
function place() {
  let up = !tree.matches;
  if (up) {
    if (map.parentNode !== slot) slot.append(map);
    const fit = Math.min(1, slot.clientWidth / map.offsetWidth, slot.clientHeight / map.offsetHeight);
    if (fit < SMALLEST) up = false;
    else map.style.setProperty('--fit', fit);
  }
  if (!up) {
    if (map.parentNode !== section) section.append(map);
    map.style.removeProperty('--fit');
  }
  section.hidden = up;
  draw();
}

function draw() {
  const frame = map.getBoundingClientRect();
  const scale = frame.width / map.offsetWidth || 1; // the links are drawn in the map's own, unshrunk, measure
  const box = el => {
    const r = el.getBoundingClientRect();
    const left = (r.left - frame.left) / scale, right = (r.right - frame.left) / scale;
    const top = (r.top - frame.top) / scale, bottom = (r.bottom - frame.top) / scale;
    return { left, right, bottom, x: (left + right) / 2, y: (top + bottom) / 2 };
  };
  for (const packet of packets) land(packet);
  svg.querySelectorAll('path').forEach(path => path.remove());
  routes = [];
  const c = box(core);
  for (const group of groups) {
    const node = box(group.querySelector('h3'));
    const skills = [...group.querySelectorAll('li')];
    if (tree.matches) {
      // Stacked: each group hangs off a trunk that runs down from the logo.
      const trunk = [[c.x, c.bottom], [c.x, node.y], [node.left, node.y]];
      const path = link(trunk);
      for (const skill of skills) routes.push({ points: trunk, group, skill, paths: [path] });
      continue;
    }
    // Side by side: out of the logo, along to the group, through it, and on to each skill.
    const side = node.x < c.x ? -1 : 1;
    const out = side > 0 ? c.right : c.left;
    const near = side > 0 ? node.left : node.right;
    const far = side > 0 ? node.right : node.left;
    const trunk = [[out, c.y], [out + side * 28, c.y], [out + side * 28, node.y], [near, node.y]];
    const trunkPath = link(trunk);
    for (const skill of skills) {
      const b = box(skill);
      const end = (side > 0 ? b.left : b.right) - side * 8;
      const branch = [[far, node.y], [far + side * 16, node.y], [far + side * 16, b.y], [end, b.y]];
      routes.push({ points: [...trunk, ...branch], group, skill, paths: [trunkPath, link(branch, 'to-skill')] });
    }
  }
  for (const route of routes) {
    route.length = 0;
    for (let i = 1; i < route.points.length; i++) {
      route.length += Math.abs(route.points[i][0] - route.points[i - 1][0]) + Math.abs(route.points[i][1] - route.points[i - 1][1]);
    }
  }
}

// Where a packet is after travelling d pixels along a route.
function along(route, d) {
  for (let i = 1; i < route.points.length; i++) {
    const [ax, ay] = route.points[i - 1], [bx, by] = route.points[i];
    const step = Math.abs(bx - ax) + Math.abs(by - ay);
    if (d <= step) return [ax + (bx - ax) * (d / step || 0), ay + (by - ay) * (d / step || 0)];
    d -= step;
  }
  return route.points[route.points.length - 1];
}

const packets = STILL ? [] : [1.4, 2.5, 3.7].map(wait => ({
  route: null, travelled: 0, wait,
  dots: TAIL.map((size, i) => {
    const dot = document.createElementNS(SVG, 'rect');
    dot.setAttribute('width', size);
    dot.setAttribute('height', size);
    dot.setAttribute('opacity', 1 - i * 0.3);
    dot.setAttribute('visibility', 'hidden');
    svg.append(dot);
    return dot;
  })
}));

// The links and group a packet is travelling light up, unless another packet still needs them.
function light(route, on) {
  const busy = thing => packets.some(p => p.route && p.route !== route && (p.route.group === thing || p.route.paths.includes(thing)));
  for (const thing of [route.group, ...route.paths]) if (on || !busy(thing)) thing.classList.toggle('live', on);
}

function land(packet) {
  if (!packet.route) return;
  const route = packet.route;
  packet.route = null;
  packet.wait = 0.5 + Math.random() * 1.6;
  for (const dot of packet.dots) dot.setAttribute('visibility', 'hidden');
  light(route, false);
}

function move(packet, dt) {
  if (!packet.route) {
    packet.wait -= dt;
    if (packet.wait > 0) return;
    packet.route = routes[Math.floor(Math.random() * routes.length)];
    packet.travelled = 0;
    packet.arrived = false;
    light(packet.route, true);
  }
  const route = packet.route;
  packet.travelled += SPEED * dt;
  packet.dots.forEach((dot, i) => {
    const d = packet.travelled - i * 11;
    const on = d >= 0 && d <= route.length;
    dot.setAttribute('visibility', on ? 'visible' : 'hidden');
    if (!on) return;
    const [x, y] = along(route, d);
    dot.setAttribute('x', x - TAIL[i] / 2);
    dot.setAttribute('y', y - TAIL[i] / 2);
  });
  if (!packet.arrived && packet.travelled >= route.length) {
    // The skill it reached glows for a moment.
    packet.arrived = true;
    route.skill.classList.add('lit');
    setTimeout(() => route.skill.classList.remove('lit'), 1600);
  }
  if (packet.travelled - 22 > route.length) land(packet);
}

new ResizeObserver(draw).observe(map);
addEventListener('resize', place);
if (document.fonts) document.fonts.ready.then(place);
place();

if (!STILL) {
  let shown = false, last = performance.now();
  new IntersectionObserver(entries => { shown = entries[0].isIntersecting; }).observe(map);
  requestAnimationFrame(function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    // Nothing moves while the map is off screen, or before it has been revealed.
    if (!shown || !routes.length || !map.classList.contains('in')) return;
    for (const packet of packets) move(packet, dt);
  });
}
