// The two animations on the page, drawn with three.js:
//   #scene  a mesh of agents and clusters, fixed behind the whole page; different on every
//           visit, and changing as systems plug in and out, grow, shrink and move
//   #field  clusters over a floor with agents running between them, in the footer
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, EdgesGeometry,
  Float32BufferAttribute, Fog, Group, InstancedMesh, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, Object3D, PerspectiveCamera, Scene, Vector3, WebGLRenderer
} from './three.module.min.js';

const ACCENT = new Color('#7aa2f7'); // the same blue as --accent in the stylesheet
const BG = new Color('#121212');
const SPEED = 1.5;
// People who ask for less motion get one still frame instead of an animation.
const STILL = matchMedia('(prefers-reduced-motion: reduce)').matches;

const pad = n => String(n).padStart(2, '0');
const pick = list => list[Math.floor(Math.random() * list.length)];
const mix = (a, b, k) => a + (b - a) * k;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
// A unit cube whose faces carry their own shade, so it looks lit without lights.
function shadedBox() {
  const box = new BoxGeometry(1, 1, 1);
  const shade = [0.6, 0.42, 1, 0.3, 0.42, 0.5]; // +x -x +y -y +z -z
  const colors = new Float32Array(72);
  for (let face = 0; face < 6; face++) colors.fill(shade[face], face * 12, face * 12 + 12);
  box.setAttribute('color', new BufferAttribute(colors, 3));
  return box;
}
const BOX = shadedBox();
const BOX_EDGES = new EdgesGeometry(BOX);
const solid = color => new MeshBasicMaterial({ vertexColors: true, color: color.clone(), polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });

// Geometry shared by every build is kept; the rest is freed when a scene is rebuilt.
function dispose(scene) {
  scene.traverse(o => {
    if (o.geometry && o.geometry !== BOX && o.geometry !== BOX_EDGES) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
}

// A set of fading lines whose ends move every frame.
function linkLines(max) {
  const geometry = new BufferGeometry();
  const pos = new Float32Array(max * 6), col = new Float32Array(max * 6);
  geometry.setAttribute('position', new BufferAttribute(pos, 3));
  geometry.setAttribute('color', new BufferAttribute(col, 3));
  const lines = new LineSegments(geometry, new LineBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthTest: false }));
  lines.frustumCulled = false;
  let count = 0;
  return {
    lines,
    begin() { count = 0; },
    add(a, b, strength) {
      if (count >= max || strength <= 0) return;
      const o = count++ * 6;
      pos[o] = a.x; pos[o + 1] = a.y; pos[o + 2] = a.z;
      pos[o + 3] = b.x; pos[o + 4] = b.y; pos[o + 5] = b.z;
      for (let k = o; k < o + 6; k += 3) { col[k] = ACCENT.r * strength; col[k + 1] = ACCENT.g * strength; col[k + 2] = ACCENT.b * strength; }
    },
    end() {
      geometry.setDrawRange(0, count * 2);
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    }
  };
}

/* A cluster: cubes on a small grid with gaps, sliding into free neighbouring slots.
   It shuffles fast and glows while it is busy, and barely stirs when idle.
   grow() adds a cube in a free slot and shrink() takes one away. */
const CUBE = new Color('#343434'), CUBE_EDGE = new Color('#646464'), FRAME = new Color('#4a4a4a');
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const ease = x => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;

function makeCluster([nx, ny, nz], step, cube) {
  const group = new Group();
  const key = (x, y, z) => x + ',' + y + ',' + z;
  const place = (c, out) => out.set((c[0] - (nx - 1) / 2) * step, (c[1] - (ny - 1) / 2) * step, (c[2] - (nz - 1) / 2) * step);
  const inside = c => c[0] >= 0 && c[0] < nx && c[1] >= 0 && c[1] < ny && c[2] >= 0 && c[2] < nz;
  const slots = new Map(), cubes = [];
  const fill = nx * ny * nz <= 8 ? 0.62 : 0.5;
  // size: 0 to 1, how far a cube has grown in (or, once it is leaving, shrunk away)
  function add(x, y, z, size) {
    const mat = solid(CUBE), edgeMat = new LineBasicMaterial({ color: CUBE_EDGE.clone() });
    const mesh = new Mesh(BOX, mat);
    mesh.scale.setScalar(Math.max(1e-4, cube * size));
    mesh.add(new LineSegments(BOX_EDGES, edgeMat));
    const c = { mesh, mat, edgeMat, cell: [x, y, z], heat: 0, move: null, size, leaving: false };
    place(c.cell, mesh.position);
    group.add(mesh);
    slots.set(key(x, y, z), c);
    cubes.push(c);
    return c;
  }
  for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) {
    if (Math.random() <= fill) add(x, y, z, 1);
  }
  // The faint outer frame that makes the cubes read as one system.
  const size = new Vector3(nx, ny, nz).multiplyScalar(step).addScalar(0.18);
  const frameMat = new LineBasicMaterial({ color: FRAME.clone() });
  const frame = new LineSegments(BOX_EDGES, frameMat);
  frame.scale.copy(size);
  group.add(frame);

  let moving = 0, since = Math.random();
  function slide() {
    if (!cubes.length || moving >= 3) return;
    const c = pick(cubes);
    if (c.move || c.leaving) return;
    for (const d of SIDES.slice().sort(() => Math.random() - 0.5)) {
      const to = [c.cell[0] + d[0], c.cell[1] + d[1], c.cell[2] + d[2]];
      if (!inside(to) || slots.has(key(...to))) continue;
      slots.set(key(...to), c); // reserve the slot
      c.move = { from: c.mesh.position.clone(), to: place(to, new Vector3()), cell: to, left: key(...c.cell), t: 0, time: 0.55 + Math.random() * 0.35 };
      moving++;
      return;
    }
  }

  const cluster = {
    group, size, heat: 0, busy: 0,
    grow() {
      const free = [];
      for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) if (!slots.has(key(x, y, z))) free.push([x, y, z]);
      if (!free.length) return false;
      add(...pick(free), 0).heat = 1;
      return true;
    },
    shrink() {
      const still = cubes.filter(c => !c.move && !c.leaving);
      if (still.length < 3) return false;
      pick(still).leaving = true;
      return true;
    },
    update(dt) {
      if (cluster.busy > 0) cluster.heat = Math.min(1, cluster.heat + dt * 4);
      else cluster.heat *= Math.exp(-1.5 * dt);
      const heat = cluster.heat, every = mix(1.1, 0.07, heat);
      since += dt;
      while (since > every) { since -= every; slide(); }
      for (let i = cubes.length - 1; i >= 0; i--) {
        const c = cubes[i];
        if (c.leaving || c.size < 1) {
          c.size = clamp(c.size + (c.leaving ? -dt : dt) * 2.2, 0, 1);
          c.mesh.scale.setScalar(Math.max(1e-4, cube * ease(c.size)));
          if (c.leaving && c.size === 0) {
            slots.delete(key(...c.cell));
            group.remove(c.mesh);
            c.mat.dispose();
            c.edgeMat.dispose();
            cubes.splice(i, 1);
            continue;
          }
        }
        if (c.move) {
          const m = c.move;
          m.t += dt / m.time;
          c.mesh.position.lerpVectors(m.from, m.to, ease(Math.min(1, m.t)));
          if (m.t >= 1) {
            // Docked: this cube flashes, and so do the cubes it now touches.
            slots.delete(m.left);
            c.cell = m.cell;
            c.move = null;
            moving--;
            c.heat = 0.25 + 0.75 * heat;
            for (const d of SIDES) {
              const n = slots.get(key(c.cell[0] + d[0], c.cell[1] + d[1], c.cell[2] + d[2]));
              if (n && n !== c && !n.move) n.heat = Math.max(n.heat, c.heat * 0.45);
            }
          }
        }
        c.heat *= Math.exp(-1.3 * dt);
        const glow = Math.max(c.heat, heat * 0.28);
        c.mat.color.copy(CUBE).lerp(ACCENT, glow * 0.9);
        c.edgeMat.color.copy(CUBE_EDGE).lerp(ACCENT, Math.min(1, glow * 1.8));
      }
      frameMat.color.copy(FRAME).lerp(ACCENT, heat * 0.85);
    }
  };
  return cluster;
}

/* ---------- #scene: single agents and clusters, joined by right-angle links ---------- */
const labelsEl = document.getElementById('labels');
const logEl = document.getElementById('log');
const pointer = { x: 0, y: 0 };
addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse') return; // a finger scrolling the page should not swing the scene
  pointer.x = (e.clientX / innerWidth) * 2 - 1;
  pointer.y = (e.clientY / innerHeight) * 2 - 1;
}, { passive: true });

let lastLog = 0;
function log(text, always) {
  const now = performance.now();
  if (!always && now - lastLog < 700) return;
  lastLog = now;
  const line = document.createElement('div');
  line.textContent = text;
  logEl.append(line);
  if (logEl.children.length > 6) logEl.firstChild.remove();
}

// How far back the camera stands, and how many cells of mesh it takes to fill the screen.
const FOV = 40, CELL = 4.4;
function meshView(aspect) {
  const z = Math.max(24, 17.9 / aspect); // further back on narrow screens, so they still show a few columns
  const high = 2 * z * Math.tan(FOV * Math.PI / 360);
  // Wider and taller than the screen, so the edges stay out of sight as the mesh turns.
  return {
    z,
    cols: Math.max(3, Math.round((high * aspect * 1.25 + 4) / CELL)),
    rows: Math.max(3, Math.round((high * 1.1 + 2) / CELL))
  };
}

function buildMesh(w, h) {
  const { cols, rows } = meshView(w / h);
  const scene = new Scene();
  scene.fog = new Fog(BG, 16, 38);
  const camera = new PerspectiveCamera(FOV, w / h, 0.1, 140);
  const world = new Group();
  scene.add(world);

  const BODY = new Color('#2a2a2a'), EDGE = new Color('#6e6e6e'), HOT = ACCENT.clone().multiplyScalar(0.5);
  const WIRE = new Color('#3a3a3a');
  const SIZES = [[3, 3, 3], [3, 3, 3], [2, 2, 2], [3, 2, 3], [2, 3, 2]];
  const VERBS = ['plan', 'search', 'read', 'tool_call', 'write', 'review', 'test', 'retrieve', 'summarize', 'merge', 'deploy', 'ok'];

  // The mesh lives on a grid of cells, one system to a cell at most, which keeps it spread
  // evenly over the screen. Some cells stay empty, so systems have room to move and join.
  const cells = [];
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) cells.push({ c, r, node: null });
  const jitter = () => Math.round((Math.random() * 2 - 1) * 1.2);
  const spot = cell => new Vector3(
    (cell.c - (cols - 1) / 2) * CELL + jitter(),
    (cell.r - (rows - 1) / 2) * CELL + jitter(),
    Math.round((Math.random() * 2 - 1) * 5));
  const most = Math.round(cells.length * 0.93), fewest = Math.round(cells.length * 0.7);
  const mostClusters = Math.round(cells.length * 0.3), fewestClusters = Math.round(cells.length * 0.14);

  const nodes = [], links = [], packets = [];
  const name = n => (n.cluster && n.big === 1 ? 'cluster-' : 'agent-') + pad(n.id);

  // A system is a single agent cube that can grow into a cluster and shrink back.
  //   shown: 0 while plugging in or out, 1 once it is there
  //   form: 0 a single cube, 1 a cluster; big is the form it is heading for
  function spawn(cell, asCluster, shown) {
    let id = 1;
    while (nodes.some(n => n.id === id)) id++;
    const node = { id, cell, pos: spot(cell), size: 0.6 + Math.random() * 0.5, shown, form: 0, big: 0, heat: 0, busy: 0, links: [], move: null, cluster: null, leaving: false };
    node.holder = new Group();
    node.body = solid(BODY);
    node.edge = new LineBasicMaterial({ color: EDGE.clone() });
    node.cube = new Mesh(BOX, node.body);
    node.cube.add(new LineSegments(BOX_EDGES, node.edge));
    node.holder.add(node.cube);
    world.add(node.holder);
    cell.node = node;
    nodes.push(node);
    if (asCluster) { enlarge(node); node.form = 1; }
    return node;
  }
  function enlarge(node) {
    node.cluster = makeCluster(pick(SIZES), 0.7, 0.58);
    node.holder.add(node.cluster.group);
    node.big = 1;
  }

  // Every system links to its two nearest neighbours, routed along the axes like a circuit.
  // Called whenever the mesh changes: links that are no longer wanted pull back, new ones reach out.
  const pair = (a, b) => Math.min(a.id, b.id) + '-' + Math.max(a.id, b.id);
  function relink() {
    const staying = nodes.filter(n => !n.leaving), wanted = new Map();
    for (const a of staying) {
      const near = staying.filter(n => n !== a).sort((p, q) => a.pos.distanceToSquared(p.pos) - a.pos.distanceToSquared(q.pos)).slice(0, 2);
      for (const b of near) wanted.set(pair(a, b), [a, b]);
    }
    for (const link of links) {
      const id = pair(link.a, link.b);
      if (wanted.has(id)) { link.dying = false; wanted.delete(id); }
      else if (!link.dying) {
        link.dying = true;
        // It pulls back toward the end that is staying.
        if (link.a.leaving) link.from = link.b;
        else if (link.b.leaving) link.from = link.a;
      }
    }
    for (const [a, b] of wanted.values()) {
      // A new link reaches out from the newer of its two ends.
      const link = { a, b, from: b.shown < a.shown ? b : a, reach: 0, dying: false, flash: 0, pts: [a.pos, new Vector3(), new Vector3(), b.pos], legs: [0, 0, 0], length: 0 };
      links.push(link);
      a.links.push(link);
      b.links.push(link);
    }
  }
  function along(link, d, out) {
    d = clamp(d, 0, link.length);
    for (let i = 0; i < 3; i++) {
      if (link.legs[i] < 1e-6) continue;
      if (d <= link.legs[i]) return out.lerpVectors(link.pts[i], link.pts[i + 1], d / link.legs[i]);
      d -= link.legs[i];
    }
    return out.copy(link.pts[3]);
  }

  // A different mesh on every visit: about four cells in five filled, a third of those clusters.
  const order = cells.slice().sort(() => Math.random() - 0.5).slice(0, Math.round(cells.length * 0.82));
  order.forEach((cell, i) => spawn(cell, i < order.length * 0.3, 1));
  relink();
  for (const link of links) link.reach = 1;

  // The links are redrawn every frame, since their ends move and they grow and pull back.
  const MAX_LEGS = 480;
  const wirePos = new Float32Array(MAX_LEGS * 6), wireCol = new Float32Array(MAX_LEGS * 6);
  const wireGeo = new BufferGeometry();
  wireGeo.setAttribute('position', new BufferAttribute(wirePos, 3));
  wireGeo.setAttribute('color', new BufferAttribute(wireCol, 3));
  const wires = new LineSegments(wireGeo, new LineBasicMaterial({ vertexColors: true }));
  wires.frustumCulled = false;
  world.add(wires);

  // Packets: a head and a short tail that travel a link, then rest at the node while it works.
  const packetGeo = new BoxGeometry(1, 1, 1), packetMat = new MeshBasicMaterial({ color: ACCENT, fog: false });
  for (let i = 0; i < Math.round(nodes.length * 0.45); i++) {
    const parts = [0, 1, 2, 3].map(k => {
      const m = new Mesh(packetGeo, packetMat);
      m.scale.setScalar(0.22 - k * 0.045);
      m.visible = false;
      world.add(m);
      return m;
    });
    const node = pick(nodes);
    node.busy++;
    packets.push({ parts, node, link: null, last: null, d: 0, speed: 5 + Math.random() * 3, wait: Math.random() * 2.5 });
  }

  // Every so often the mesh changes: a system plugs in or out, grows or shrinks, or moves.
  let untilChange = 2;
  function change() {
    const settled = nodes.filter(n => !n.leaving && !n.move && n.shown === 1 && n.form === n.big);
    const clusters = settled.filter(n => n.cluster), agents = settled.filter(n => !n.cluster);
    const staying = nodes.filter(n => !n.leaving).length;
    const clusterCount = nodes.filter(n => n.big === 1 && !n.leaving).length;
    const free = cells.filter(cell => !cell.node);
    const idle = settled.filter(n => n.busy === 0 && !packets.some(p => p.link && (p.link.a === n || p.link.b === n)));
    const movable = settled.map(n => [n, free.filter(cell => Math.abs(cell.c - n.cell.c) + Math.abs(cell.r - n.cell.r) === 1)]).filter(([, to]) => to.length);
    const options = [];
    if (free.length && staying < most) options.push(() => {
      const node = spawn(pick(free), clusterCount < mostClusters && Math.random() < 0.3, 0);
      relink();
      log(`${name(node)}  plug in`, true);
    });
    if (idle.length && staying > fewest) options.push(() => {
      const node = pick(idle);
      log(`${name(node)}  plug out`, true);
      node.leaving = true;
      relink();
    });
    if (agents.length && clusterCount < mostClusters) options.push(() => {
      const node = pick(agents);
      log(`${name(node)}  scale up`, true);
      enlarge(node);
    });
    if (clusters.length && clusterCount > fewestClusters) options.push(() => {
      const node = pick(clusters);
      log(`${name(node)}  scale down`, true);
      node.big = 0;
    });
    if (clusters.length) options.push(() => {
      const node = pick(clusters), grow = Math.random() < 0.5;
      let done = false;
      for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) done = (grow ? node.cluster.grow() : node.cluster.shrink()) || done;
      if (done) log(`${name(node)}  ${grow ? 'grow' : 'shrink'}`, true);
    });
    if (movable.length) options.push(() => {
      const [node, to] = pick(movable), cell = pick(to);
      cell.node = node; // hold the cell it is heading for
      node.move = { from: node.pos.clone(), to: spot(cell), cell, t: 0, time: 1.3 + Math.random() };
      log(`${name(node)}  move`, true);
    });
    if (options.length) pick(options)();
  }

  function remove(node) {
    world.remove(node.holder);
    dispose(node.holder);
    if (node.cell.node === node) node.cell.node = null;
    nodes.splice(nodes.indexOf(node), 1);
    node.gone = true;
  }

  const labels = [], at = new Vector3();
  let width = w, height = h, turn = 0, tilt = 0;

  return {
    scene, camera, layout: buildMesh.layout(w, h),
    clear() { labelsEl.replaceChildren(); logEl.replaceChildren(); },
    resize(nw, nh) {
      width = nw; height = nh;
      camera.aspect = nw / nh;
      const z = meshView(camera.aspect).z;
      camera.position.z = z;
      scene.fog.near = z - 6;
      scene.fog.far = z + 16;
      camera.updateProjectionMatrix();
    },
    update(t, dt) {
      const k = Math.min(1, dt * 3);
      turn += (Math.sin(t * 0.09) * 0.32 + pointer.x * 0.14 - turn) * k;
      tilt += (0.05 + pointer.y * 0.07 - tilt) * k;
      world.rotation.set(tilt, turn, 0);

      untilChange -= dt;
      if (untilChange <= 0) { untilChange = 1.6 + Math.random() * 1.8; change(); }

      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        n.shown = clamp(n.shown + (n.leaving ? -dt : dt) / 0.8, 0, 1);
        if (n.leaving && n.shown === 0 && !n.links.length) { remove(n); continue; }
        n.form = n.form < n.big ? Math.min(n.big, n.form + dt / 0.9) : Math.max(n.big, n.form - dt / 0.9);
        if (n.cluster && n.form === 0 && n.big === 0) {
          // Shrunk all the way back to a single cube.
          n.holder.remove(n.cluster.group);
          dispose(n.cluster.group);
          n.cluster = null;
        }
        if (n.move) {
          const m = n.move;
          m.t += dt / m.time;
          n.pos.lerpVectors(m.from, m.to, ease(Math.min(1, m.t)));
          if (m.t >= 1) {
            n.cell.node = null;
            n.cell = m.cell;
            n.move = null;
            relink();
          }
        }
        const form = ease(n.form);
        n.holder.position.copy(n.pos);
        n.holder.scale.setScalar(Math.max(1e-4, ease(n.shown)));
        n.cube.visible = form < 0.999;
        n.cube.scale.setScalar(Math.max(1e-4, n.size * (1 - form)));
        n.height = n.cluster ? mix(n.size, n.cluster.size.y, form) : n.size;
        if (n.cluster) {
          n.cluster.group.scale.setScalar(Math.max(1e-4, form));
          n.cluster.busy = n.busy;
          if (n.heat === 1) n.cluster.heat = 1;
          n.cluster.update(dt);
        }
        if (n.busy > 0) n.heat = Math.min(1, n.heat + dt * 4);
        else n.heat *= Math.exp(-1.5 * dt);
        n.edge.color.copy(EDGE).lerp(ACCENT, n.heat);
        n.body.color.copy(BODY).lerp(HOT, n.heat * 0.8);
      }

      let legs = 0;
      for (let i = links.length - 1; i >= 0; i--) {
        const l = links[i];
        l.pts[1].set(l.b.pos.x, l.a.pos.y, l.a.pos.z);
        l.pts[2].set(l.b.pos.x, l.b.pos.y, l.a.pos.z);
        l.length = 0;
        for (let j = 0; j < 3; j++) l.length += l.legs[j] = l.pts[j].distanceTo(l.pts[j + 1]);
        if (l.dying) {
          // A packet still on its way is allowed to finish first.
          if (!packets.some(p => p.link === l)) l.reach -= dt * 1.4;
          if (l.reach <= 0) {
            links.splice(i, 1);
            l.a.links.splice(l.a.links.indexOf(l), 1);
            l.b.links.splice(l.b.links.indexOf(l), 1);
            continue;
          }
        } else if (l.reach < 1) {
          l.reach = Math.min(1, l.reach + dt * 1.1);
          // Plugged in: the link and both its ends flash.
          if (l.reach === 1) { l.flash = 1; l.a.heat = l.b.heat = 1; }
        }
        l.flash *= Math.exp(-1.6 * dt);
        // Draw as much of the link as has reached out, starting from the end it grows from.
        const back = l.from === l.b;
        let left = l.length * l.reach;
        for (let j = 0; j < 3 && left > 0 && legs < MAX_LEGS; j++) {
          const leg = back ? 2 - j : j;
          if (l.legs[leg] < 1e-6) continue;
          const p = l.pts[back ? leg + 1 : leg], q = l.pts[back ? leg : leg + 1];
          const part = Math.min(1, left / l.legs[leg]);
          left -= l.legs[leg];
          const o = legs++ * 6;
          wirePos[o] = p.x; wirePos[o + 1] = p.y; wirePos[o + 2] = p.z;
          wirePos[o + 3] = mix(p.x, q.x, part); wirePos[o + 4] = mix(p.y, q.y, part); wirePos[o + 5] = mix(p.z, q.z, part);
          for (let v = o; v < o + 6; v += 3) {
            wireCol[v] = mix(WIRE.r, ACCENT.r, l.flash); wireCol[v + 1] = mix(WIRE.g, ACCENT.g, l.flash); wireCol[v + 2] = mix(WIRE.b, ACCENT.b, l.flash);
          }
        }
      }
      wireGeo.setDrawRange(0, legs * 2);
      wireGeo.attributes.position.needsUpdate = true;
      wireGeo.attributes.color.needsUpdate = true;

      for (const p of packets) {
        if (!p.link) {
          p.wait -= dt;
          if (p.wait > 0) continue;
          // Set off down a link that is fully plugged in, preferring not to go straight back.
          const open = p.node.links.filter(l => l.reach === 1 && !l.dying);
          if (!open.length) { p.wait = 0.4; continue; }
          const onward = open.filter(l => l !== p.last);
          p.link = pick(onward.length ? onward : open);
          p.from = p.node;
          p.to = p.link.a === p.node ? p.link.b : p.link.a;
          p.d = 0;
          p.node.busy--;
          p.verb = pick(VERBS);
          log(`${name(p.from)} → ${name(p.to)}  ${p.verb}`);
        }
        p.d += p.speed * dt;
        const forward = p.from === p.link.a;
        p.parts.forEach((m, i) => {
          const d = p.d - i * 0.3;
          m.visible = d >= 0 && d <= p.link.length;
          along(p.link, forward ? d : p.link.length - d, m.position);
        });
        if (p.d >= p.link.length) p.to.heat = 1;
        if (p.d >= p.link.length + 0.9) {
          // The tail has arrived too: rest here. Clusters hold the work longer than single agents.
          p.node = p.to;
          p.node.busy++;
          p.last = p.link;
          p.link = null;
          p.wait = p.node.cluster ? 1.4 + Math.random() * 2.2 : 0.4 + Math.random() * 1.6;
          // One label per node: a second arrival takes over the label that is already there.
          let label = labels.find(l => l.node === p.node);
          if (!label && labels.length < 7) {
            label = { el: document.createElement('span'), node: p.node };
            labelsEl.append(label.el);
            labels.push(label);
          }
          if (label) { label.el.textContent = '> ' + p.verb; label.life = 1.8; }
        }
      }

      for (let i = labels.length - 1; i >= 0; i--) {
        const l = labels[i];
        l.life -= dt;
        if (l.life <= 0 || l.node.gone) { l.el.remove(); labels.splice(i, 1); continue; }
        at.copy(l.node.pos);
        at.y += l.node.height * 0.5 + 0.35;
        world.localToWorld(at).project(camera);
        l.el.style.transform = `translate(${(at.x * 0.5 + 0.5) * width}px, ${(0.5 - at.y * 0.5) * height}px) translate(-50%, -100%)`;
        l.el.style.opacity = at.z > 1 ? 0 : Math.min(1, l.life * 2, (1.8 - l.life) * 6);
      }
    }
  };
}
// Rebuilt only when the screen's shape calls for a different number of cells.
buildMesh.layout = (w, h) => { const view = meshView(w / h); return view.cols + 'x' + view.rows; };

/* ---------- #field: stationary clusters over a floor, agents running between them ---------- */
// Where clusters stand: [across the view, depth: 0 far, 1 near]. Narrow screens use fewer.
const SPOTS = [
  [-0.82, 0.08], [-0.46, 0.2], [-0.1, 0.06], [0.28, 0.22], [0.66, 0.1], [0.9, 0.3],
  [-0.66, 0.46], [-0.26, 0.58], [0.14, 0.44], [0.52, 0.56], [0.84, 0.62],
  [-0.86, 0.76], [-0.42, 0.88], [0.04, 0.8], [0.44, 0.9], [0.8, 0.92]
];
const SHAPES = [[3, 3, 3], [2, 2, 2], [4, 2, 2], [2, 4, 2], [3, 2, 3], [2, 2, 4], [3, 3, 2]];
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function buildField(w, h) {
  // The floor runs from near the viewer (NEAR) into the distance (FAR), seen from above.
  const CELL = 0.75, NEAR = 3, FAR = -40, CAM = new Vector3(0, 9, 16), LOOK = new Vector3(0, 0, -8);
  const aspect = w / h;
  const scene = new Scene();
  const camera = new PerspectiveCamera(aspect < 1.8 ? 30 : 24, aspect, 0.1, 200);
  camera.position.copy(CAM);
  camera.lookAt(LOOK);
  camera.updateMatrixWorld(true);

  const rows = Math.round((NEAR - FAR) / CELL) + 1;
  const spread = Math.tan(camera.fov * Math.PI / 360) * aspect; // half the view's width per unit of distance
  const cols = Math.min(260, Math.ceil(2 * Math.hypot(CAM.y, CAM.z - FAR) * spread / CELL) + 8);
  const cells = cols * rows;
  const X = x => (x - (cols - 1) / 2) * CELL, Z = r => FAR + r * CELL;
  const p = new Vector3();

  // The floor: one layer of cubes, tops at height 0, fading out into the distance.
  const floor = new InstancedMesh(BOX, new MeshBasicMaterial({ vertexColors: true }), cells);
  floor.frustumCulled = false;
  const base = [], open = new Uint8Array(cells), across = new Float32Array(cells);
  const slot = new Object3D();
  slot.scale.setScalar(CELL * 0.9);
  const dark = new Color('#222222'), light = new Color('#303030');
  let farRow = rows, nearRow = 0;
  for (let r = 0; r < rows; r++) for (let x = 0; x < cols; x++) {
    const i = r * cols + x;
    slot.position.set(X(x), -CELL / 2, Z(r));
    slot.updateMatrix();
    floor.setMatrixAt(i, slot.matrix);
    const fade = clamp((Z(r) - FAR) / 20, 0, 1);
    base.push(BG.clone().lerp(dark.clone().lerp(light, hash(x, r)), fade * fade));
    // Floor that is on screen and not lost in the distance: where things may stand and run.
    p.set(X(x), 0, Z(r)).project(camera);
    across[i] = p.x;
    open[i] = Math.abs(p.x) < 0.96 && p.y > -0.9 && p.y < 0.62 && Z(r) > FAR + 9 ? 1 : 0;
    if (open[i]) { farRow = Math.min(farRow, r); nearRow = Math.max(nearRow, r); }
  }
  scene.add(floor);

  // Clusters hover over the floor on thin tethers and never move.
  const spots = aspect > 2.4 ? SPOTS : SPOTS.filter((_, i) => (aspect > 1.6 ? i % 3 !== 1 : i % 2 === 0));
  const clusters = [], tethers = [];
  spots.forEach(([sx, depth], k) => {
    let r = Math.round(mix(farRow, nearRow, depth)), x = -1, best = 9;
    for (let c = 0; c < cols; c++) {
      const off = Math.abs(across[r * cols + c] - sx);
      if (open[r * cols + c] && off < best) { best = off; x = c; }
    }
    if (x < 0) return;
    const cluster = makeCluster(SHAPES[k % SHAPES.length], 0.64, 0.52);
    const pos = cluster.group.position.set(X(x), 0.7 + hash(k, 3) * 1.5 + cluster.size.y / 2, Z(r));
    // Bring a far cluster nearer until its top is inside the footer.
    while (r < nearRow && p.set(pos.x, pos.y + cluster.size.y / 2, pos.z).project(camera).y > 0.9) pos.z = Z(++r);
    scene.add(cluster.group);
    tethers.push(pos.x, pos.y - cluster.size.y / 2, pos.z, pos.x, 0, pos.z);
    clusters.push(Object.assign(cluster, { x, r, pos }));
  });
  const tetherGeo = new BufferGeometry();
  tetherGeo.setAttribute('position', new Float32BufferAttribute(tethers, 3));
  scene.add(new LineSegments(tetherGeo, new LineBasicMaterial({ color: 0x5a5a5a })));

  // Agents always run with a purpose, in straight lines with at most one turn:
  // from one cluster to another, out of the field for good, or in from an edge to a cluster.
  const heat = new Float32Array(cells);
  const agentGeo = new BoxGeometry(CELL * 0.6, CELL * 0.6, CELL * 0.6), agentMat = new MeshBasicMaterial({ color: ACCENT });
  const other = c => pick(clusters.filter(k => k !== c));
  const onFloor = a => a.x >= 0 && a.x < cols && a.r >= 0 && a.r < rows;
  const spot = (a, out) => out.set(X(a.x), CELL * 0.4, Z(a.r));
  // Come in from an edge, already in line with the cluster, so the run in is one straight line.
  function enter(a) {
    const c = a.target = pick(clusters), [dx, dr] = pick(STEPS);
    a.x = dx ? (dx > 0 ? 0 : cols - 1) : c.x;
    a.r = dr ? (dr > 0 ? 0 : rows - 1) : c.r;
    a.path = [[c.x, c.r]];
    spot(a, a.mesh.position);
  }
  // Leave a cluster: usually for another cluster, sometimes straight off the field.
  function depart(a, from) {
    if (Math.random() < 0.3) {
      const [dx, dr] = pick(STEPS);
      a.target = null;
      a.path = [[dx ? (dx > 0 ? cols : -1) : a.x, dr ? (dr > 0 ? rows : -1) : a.r]];
    } else {
      const c = a.target = other(from);
      a.path = Math.random() < 0.5 ? [[c.x, a.r], [c.x, c.r]] : [[a.x, c.r], [c.x, c.r]];
    }
  }
  const agents = [];
  for (let i = 0; clusters.length > 1 && i < Math.round(clusters.length * 1.25); i++) {
    const mesh = new Mesh(agentGeo, agentMat);
    scene.add(mesh);
    const a = { x: 0, r: 0, target: null, at: null, path: [], wait: 0, away: 0, since: 0, pace: 0.085 + Math.random() * 0.045, mesh, goal: new Vector3() };
    if (i % 2) {
      // Half begin somewhere along their way in from an edge.
      enter(a);
      const k = Math.random() * 0.8;
      a.x = Math.round(mix(a.x, a.target.x, k));
      a.r = Math.round(mix(a.r, a.target.r, k));
    } else {
      // The other half begin at a cluster, and set off one after another.
      a.at = pick(clusters);
      a.at.busy++;
      a.x = a.at.x + 1;
      a.r = a.at.r;
      a.wait = 0.2 + Math.random() * 3;
    }
    spot(a, a.mesh.position);
    agents.push(a);
  }

  const links = linkLines(agents.length);
  scene.add(links.lines);
  const REACH = 8;
  // Each handover sends a ring out over the floor from the cluster that received it.
  const rings = [], RING = new Color('#8a8a8a'), color = new Color();

  return {
    scene, camera, layout: buildField.layout(w, h),
    resize(nw, nh) {
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
    },
    update(t, dt) {
      // A slow drift sideways on its own; the footer does not follow the mouse.
      camera.position.x = CAM.x + Math.sin(t * 0.07) * 0.7;
      camera.lookAt(LOOK);

      for (const a of agents) {
        if (a.at) {
          // Handing over: wait while the cluster works, then set off again.
          a.wait -= dt;
          if (a.wait > 0) continue;
          a.at.busy--;
          depart(a, a.at);
          a.at = null;
        }
        if (a.away > 0) {
          // Gone from the field: after a pause, a new run starts from an edge.
          a.away -= dt;
          if (a.away <= 0) enter(a);
          continue;
        }
        a.since += dt;
        while (a.since > a.pace && !a.at && a.away <= 0) {
          a.since -= a.pace;
          const c = a.target;
          if (c && a.path.length === 1 && Math.max(Math.abs(c.x - a.x), Math.abs(c.r - a.r)) <= 1) {
            // Arrived: hand over, and stay a moment while the cluster works.
            a.at = c;
            c.busy++;
            a.wait = 0.8 + Math.random() * 1.8;
            if (rings.length < 5) rings.push({ x: c.pos.x, z: c.pos.z, radius: 0 });
            break;
          }
          if (a.x === a.path[0][0] && a.r === a.path[0][1]) a.path.shift(); // the corner of the route: turn
          const [gx, gr] = a.path[0];
          if (a.x !== gx) a.x += Math.sign(gx - a.x);
          else a.r += Math.sign(gr - a.r);
          if (onFloor(a)) heat[a.r * cols + a.x] = 1;
          else a.away = 0.5 + Math.random() * 2;
        }
        a.mesh.visible = a.away <= 0;
        a.mesh.position.lerp(spot(a, a.goal), Math.min(1, dt * 12));
      }
      for (const c of clusters) c.update(dt);

      for (let i = rings.length - 1; i >= 0; i--) {
        rings[i].radius += dt * 9;
        if (rings[i].radius > 12) rings.splice(i, 1);
      }
      // Floor colours: the trail an agent leaves, and any ring passing over.
      const fade = Math.exp(-1.8 * dt);
      for (let c = 0; c < cells; c++) {
        heat[c] *= fade;
        color.copy(base[c]);
        if (rings.length) {
          const x = X(c % cols), z = Z(Math.floor(c / cols));
          let lift = 0;
          for (const g of rings) lift = Math.max(lift, (1 - Math.abs(Math.hypot(x - g.x, z - g.z) - g.radius) / 1.2) * (1 - g.radius / 12) * 0.5);
          if (lift > 0) color.lerp(RING, lift);
        }
        if (heat[c] > 0.01) color.lerp(ACCENT, Math.pow(heat[c], 1.3));
        floor.setColorAt(c, color);
      }
      floor.instanceColor.needsUpdate = true;

      // A line joins an agent to its cluster as it closes in, and while it hands over.
      links.begin();
      for (const a of agents) {
        const c = a.at || a.target;
        if (c && a.away <= 0) links.add(a.mesh.position, c.pos, a.at ? 1 : 1 - a.mesh.position.distanceTo(c.pos) / REACH);
      }
      links.end();
    }
  };
}
// The floor is laid out for a given shape of footer; rebuild when that shape changes much.
buildField.layout = (w, h) => Math.round(w / h * 8);

/* ---------- Running a scene on a canvas ---------- */
function run(canvas, build) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  let view = null, shown = true, t = 0, last = performance.now();
  const draw = () => renderer.render(view.scene, view.camera);

  new ResizeObserver(() => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    if (!view || view.layout !== build.layout(w, h)) {
      if (view) { dispose(view.scene); if (view.clear) view.clear(); }
      view = build(w, h);
      if (STILL) for (let i = 0; i < 80; i++) view.update(t += 0.05, 0.05); // let it settle into a typical moment
    }
    view.resize(w, h);
    if (STILL) draw();
  }).observe(canvas);
  if (STILL) return;

  // Nothing is drawn while the canvas is off screen.
  new IntersectionObserver(entries => { shown = entries[0].isIntersecting; }).observe(canvas);
  requestAnimationFrame(function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05) * SPEED;
    last = now;
    if (!shown || !view) return;
    view.update(t += dt, dt);
    draw();
  });
}

try {
  run(document.getElementById('scene'), buildMesh);
  // The footer scene is only set up once the footer is nearly in view.
  const field = document.getElementById('field');
  const near = new IntersectionObserver(entries => {
    if (!entries[0].isIntersecting) return;
    near.disconnect();
    run(field, buildField);
  }, { rootMargin: '400px' });
  near.observe(field);
} catch (error) {
  // No WebGL: the page reads fine without the animations.
  console.warn('Animations are off:', error);
}
