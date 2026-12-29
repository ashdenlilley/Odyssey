import * as T from 'three';

// A sealed exploration suit in centimetres, facing +Z. All relief is modeled
// so the pilot can rotate through a full turn under the normal/depth shader.
// The named visor lets the projection distinguish glass from the pressure shell.
export function makeSuit() {
  const suit = new T.Group();
  const surface = new T.MeshNormalMaterial({ side: T.DoubleSide });
  const sphere = new T.SphereGeometry(1, 20, 14);
  const v = (a) => new T.Vector3(...a);
  const put = (parent, object, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    object.position.set(x, y, z);
    object.rotation.set(rx, ry, rz);
    parent.add(object);
    return object;
  };
  const group = (parent, ...pose) => put(parent, new T.Group(), ...pose);
  const mesh = (parent, geometry, ...pose) => put(parent, new T.Mesh(geometry, surface), ...pose);
  function ball(parent, x, y, z, w, h, d, rx, ry, rz) {
    const obj = mesh(parent, sphere, x, y, z, rx, ry, rz);
    obj.scale.set(w, h, d);
    return obj;
  }
  function line(parent, r, points, steps = 20) {
    const path = new T.CatmullRomCurve3(points.map(v));
    mesh(parent, new T.TubeGeometry(path, steps, r, 8, false));
  }
  // Cross sections run bottom to top. The power parameter squares off a
  // section without the hard normals of a box, e.g. at the toe or a cuff.
  function loft(parent, rows, power = 1, n = 24, warp) {
    const points = [],
      indices = [];
    const round = (t) => Math.sign(t) * Math.pow(Math.abs(t), power);
    rows.forEach(([y, w, d, z = 0, x = 0], row) => {
      for (let j = 0; j < n; j++) {
        const angle = (2 * Math.PI * j) / n,
          s = Math.sin(angle),
          c = Math.cos(angle);
        const i = row * n + j,
          k = row * n + ((j + 1) % n);
        points.push(x + w * round(s), y + (warp?.(s, c, row) ?? 0), z + d * round(c));
        if (row) indices.push(i - n, k - n, i, k - n, k, i);
        if (j >= 2 && row === 0) indices.push(0, j, j - 1);
        if (j >= 2 && row === rows.length - 1) indices.push(i - j, i - 1, i);
      }
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return mesh(parent, g);
  }
  // Fabric creases cluster at flexion points. Each diagonally pitched crease
  // tapers out towards the side seams and joins the smooth shell at both ends.
  function fabric(parent, rows, folds, phase) {
    const sections = [];
    for (let j = 0; j < rows.length - 1; j++) {
      const a = rows[j],
        b = rows[j + 1],
        count = Math.ceil((b[0] - a[0]) / 0.72);
      for (let k = 0; k < count; k++) {
        sections.push([0, 1, 2, 3].map((i) => (a[i] ?? 0) + (k / count) * ((b[i] ?? 0) - (a[i] ?? 0))));
      }
    }
    sections.push(rows.at(-1));
    const obj = loft(parent, sections, 0.91, 28);
    const pos = obj.geometry.attributes.position;
    for (let j = 0; j < pos.count; j++) {
      const [y, w, d, z = 0] = sections[Math.floor(j / 28)];
      const x = pos.getX(j),
        t = pos.getZ(j) - z;
      let amount = 0;
      for (const [height, slope, strength] of folds) {
        const v = y - height - slope * x - 0.75 * Math.sin(x * 0.41 + y * 0.09 + phase);
        const c = (strength * t) / d;
        amount += c * c * (0.43 * Math.exp(-v * v * 0.49) - 0.56 * Math.exp(-((v + 1.07) ** 2) * 1.45));
      }
      pos.setXYZ(j, x * (1 + amount / w), y, z + t * (1 + amount / d));
    }
    obj.geometry.computeVertexNormals();
  }
  function seal(parent, y, w, d, height, z = 0, edge = 0.26, power = 0.8) {
    const low = y - height / 2,
      high = y + height / 2;
    const h = Math.min(height * 0.3, edge);
    return loft(
      parent,
      [
        [low, w - edge, d - edge, z],
        [low + h, w, d, z],
        [high - h, w, d, z],
        [high, w - edge, d - edge, z],
      ],
      power,
    );
  }
  // The XY outline is pressed forward and beveled. A depth function seats the
  // metal against the compound curvature of the underlying body part.
  function plate(parent, outline, depth, thickness = 1, bevel = 0.28) {
    const path = new T.Shape(outline.map(([x, y]) => new T.Vector2(x, y)));
    const geometry = new T.ExtrudeGeometry(path, {
      depth: thickness,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 1,
    });
    const attr = geometry.attributes.position,
      normal = geometry.attributes.normal;
    const n = new T.Vector3();
    for (let i = 0; i < attr.count; i++) {
      const x = attr.getX(i),
        y = attr.getY(i);
      let z = depth;
      if (typeof depth === 'function') {
        z = depth(x, y);
        // Bend the normal by the gradient, keeping the bevel's sharp edges.
        n.fromBufferAttribute(normal, i);
        n.x -= n.z * (depth(x + 0.01, y) - z) * 100;
        n.y -= n.z * (depth(x, y + 0.01) - z) * 100;
        n.normalize();
        normal.setXYZ(i, n.x, n.y, n.z);
      }
      attr.setZ(i, z + attr.getZ(i) - thickness);
    }
    return mesh(parent, geometry);
  }
  function panel(parent, x, y, z, w, h, d, bevel = 0.25, corner = 0.45) {
    const left = x - w / 2,
      right = x + w / 2,
      bot = y - h / 2,
      top = y + h / 2;
    const c = Math.min(w * 0.33, h * 0.33, corner);
    return plate(
      parent,
      [
        [left + c, bot],
        [right - c, bot],
        [right, bot + c],
        [right, top - c],
        [right - c, top],
        [left + c, top],
        [left, top - c],
        [left, bot + c],
      ],
      z,
      d,
      bevel,
    );
  }
  function cap(parent, x, y, z, r, d, segments = 12) {
    return mesh(parent, new T.CylinderGeometry(r * 0.9, r, d, segments), x, y, z, Math.PI / 2);
  }

  // A small counter-turn over the weight-bearing leg keeps the shoulders
  // and hips from sitting on the same axis. The feet stay flat at Y = 0.
  const spine = group(suit, 0, 100, 0, 0.022, -0.044, -0.029);
  const torso = group(spine, 0, -100, 0);
  bodyShell();
  helmetShell();
  lifeSupport();
  for (const side of [-1, 1]) {
    const body = group(torso);
    body.scale.x = side;
    harness(body);
    belt(body);
    arm(body, side);
    const hip = group(suit);
    hip.scale.x = side;
    leg(hip, side);
  }
  return suit;

  function bodyShell() {
    // Rib cage and the soft abdominal joint under the rigid breast plates.
    loft(
      torso,
      [
        [94, 13, 9],
        [100, 17, 11],
        [106, 15.6, 11],
        [115, 14.3, 10.3],
        [122, 15.8, 11],
        [132, 19, 12.3],
        [141, 21.2, 13.7],
        [150, 22, 12.5],
        [155, 20, 10.9],
        [160, 10, 8],
      ],
      0.78,
    );
    for (let i = 0; i < 3; i++) {
      const y = 106 + i * 4;
      const g = group(torso, 0, y, 0);
      plate(
        g,
        [
          [-11, 1],
          [-9, -2],
          [-5, -3.2],
          [5, -3.2],
          [9, -2],
          [11, 1],
          [10, 4],
          [-10, 4],
        ],
        (x, y) => 11.9 + i * 0.41 - 0.022 * x * x + 0.16 * y,
        1.7,
        0.36,
      );
    }
    const collar = group(torso, 0, 159.6, -0.8, 0.13);
    seal(collar, -1, 15.2, 13, 3, 0, 0.55);
    seal(collar, 1.2, 14, 12.6, 1.1);
    seal(collar, 2.6, 13.4, 12, 1.6, 0, 0.42);
    seal(collar, 4.6, 11, 10.9, 2.2);
    // Pelvis, flex belt, and integrated abdominal buckle.
    loft(
      torso,
      [
        [84.4, 7.4, 6.5],
        [88, 14.2, 10],
        [94, 18.8, 12, -0.7],
        [101, 17.4, 11.6],
        [106, 15.3, 10.8],
      ],
      0.76,
    );
    seal(torso, 101, 17.6, 11, 3, 0, 0.31, 0.62);

    plate(
      torso,
      [
        [-8, 100],
        [-7, 95],
        [-3.5, 87.2],
        [3.5, 87.2],
        [7, 95],
        [8, 100],
      ],
      (x, y) => 12.6 - 0.034 * x * x + 0.25 * (y - 100),
      2,
      0.48,
    );
    plate(
      torso,
      [
        [-5, 130],
        [5, 130],
        [9.6, 141],
        [6.3, 147.9],
        [-6.3, 147.9],
        [-9.6, 141],
      ],
      (x, y) => 16.6 - 0.03 * x * x - 0.007 * (y - 141) ** 2,
      3,
      0.5,
    );
    panel(torso, 0, 142.6, 17.6, 8.2, 5.1, 1.77, 0.32, 1.7);
    panel(torso, 0, 142.6, 18.1, 5.5, 2.7, 1.21, 0.15);
    panel(torso, 0, 135.4, 17.6, 6.6, 2.6, 1.6, 0.15);
    plate(
      torso,
      [
        [-5.2, 131.5],
        [5.2, 131.5],
        [6.2, 129.5],
        [6.1, 119],
        [3.9, 116.5],
        [-3.9, 116.5],
        [-6.1, 119],
        [-6.2, 129.5],
      ],
      (x, y) => 19 - 0.026 * x * x - 0.04 * (y - 124) ** 2,
      5.3,
      0.51,
    );
    panel(torso, 0, 125, 19.4, 4.3, 8.1, 1.3, 0.31);
    panel(torso, 0, 126.5, 19.95, 3, 1.4, 0.8, 0.13);
    for (let i = 0; i < 3; i++) panel(torso, 0, 123.99 - i * 1.1, 19.72, 2.81, 0.45, 0.57, 0.08);
    panel(torso, 0, 112, 13.38, 5.3, 3.2, 1.62, 0.22);
    panel(torso, 0, 112, 13.94, 3.8, 1.3, 0.8, 0.18);
  }
  function helmetShell() {
    const head = group(torso, 0, 175.3, 1.6, 0.057, 0.146, 0.056);
    loft(
      head,
      [
        [-14, 6.6, 7.2, 1],
        [-11, 10.5, 10.6, 1],
        [-5, 11.8, 12.2, 0.5],
        [4, 12.4, 12.8],
        [8.6, 11.4, 11.7],
        [12, 9.7, 9.7],
        [14, 6.6, 7.1],
        [15.1, 2.9, 3],
      ],
      0.88,
      32,
    );
    // The faceplate is a bowed volume. The high temples sweep back into the
    // helmet and the lower edge drops towards the chin at the centre.
    const browSlope = [2.7, 2.7, 1.9, 0.8, -1.15, -3.9, -3.9];
    const visorWarp = (s, c, row) => browSlope[row] * s * s;
    loft(
      head,
      [
        [-9.7, 6.9, 8.8, 5.2],
        [-7.8, 9.1, 9.8, 4.9],
        [-3.4, 11.3, 10.8, 4.6],
        [0.5, 11.9, 11.4, 4.2],
        [4.6, 12.2, 11.6, 3.7],
        [7.7, 11.8, 11.4, 3.1],
        [8.3, 11.2, 10.5, 3.2],
      ],
      0.89,
      36,
      visorWarp,
    ).name = 'Visor';
    loft(
      head,
      [
        [7.1, 12.6, 12.9, 2.45],
        [7.9, 12.9, 13.3, 2.45],
        [8.6, 12.45, 12.7, 2],
        [9.4, 11.4, 11.9, 1.6],
        [12.6, 9, 9.6, 0.5],
        [15, 5.7, 5.8],
        [15.4, 2.5, 3],
      ],
      0.94,
      32,
      (s, c, row) => (row < 3 ? -4.15 * Math.pow(Math.abs(s), 5) : 0),
    );
    plate(
      head,
      [
        [-2.15, 3.7],
        [2.15, 3.7],
        [3.3, 7.4],
        [4.4, 10.6],
        [3.9, 13.2],
        [3.4, 15.25],
        [-3.4, 15.25],
        [-3.9, 13.2],
        [-4.4, 10.6],
        [-3.3, 7.4],
      ],
      (x, y) => 17.1 - 0.068 * x * x - 0.137 * (y - 5.7) ** 2,
      3.1,
      0.28,
    );
    panel(head, 0, 5.3, 17.45, 1.7, 1.23, 1, 0.1, 0.26);
    const skull = group(head, 0, 0, 0, 0, Math.PI);
    plate(
      skull,
      [
        [-8, 4],
        [-6, 8],
        [-2.9, 11],
        [2.9, 11],
        [6, 8],
        [8, 4],
        [4, 3.2],
        [-4, 3.2],
      ],
      (x, y) => 13.3 - 0.04 * x * x - 0.073 * (y - 3) ** 2,
      1.5,
      0.23,
    );
    panel(skull, 0, 0, 13.4, 15.6, 6.3, 4, 0.26, 1.3);
    cap(skull, 0, 0, 13.9, 1.85, 1.3);
    cap(skull, 0, 0, 14.6, 0.78, 0.5);
    for (let i = 0; i < 3; i++) panel(skull, 0, -4.2 - 1.6 * i, 12.1 - 0.61 * i, 12.7, 0.66, 3, 0.14);

    plate(
      head,
      [
        [-4, -11],
        [-3, -13.2],
        [3, -13.2],
        [4, -11],
        [3, -8.6],
        [-3, -8.6],
      ],
      (x, y) => 15.3 + 0.24 * (y + 9) - 0.08 * x * x,
      3,
      0.4,
    );
    panel(head, 0, -10.4, 15.3, 4.1, 1.8, 0.8, 0.13);
    for (const side of [-1, 1]) {
      const helmet = group(head);

      helmet.scale.x = side;
      line(helmet, 0.67, [
        [0, 7, 15.3],
        [5, 7.2, 14.7],
        [9, 6.5, 12.2],
        [11.9, 4.4, 7.1],
        [12.5, 3.1, 2],
      ]);
      line(helmet, 0.61, [
        [0, -9.7, 14],
        [4.9, -8.7, 13.1],
        [9.8, -4, 10],
        [11.1, -2.1, 6],
      ]);
      plate(
        helmet,
        [
          [3, -11.8],
          [7.3, -11.3],
          [10.8, -7.9],
          [12.3, -2],
          [10, -2.8],
          [7.7, -6.4],
          [3, -8.4],
        ],
        (x, y) => 15.6 - 0.048 * x * x + 0.08 * (y + 9),
        3,
        0.35,
      );
      const ear = group(helmet, 11, 0, -0.6, 0, Math.PI / 2);
      panel(ear, 0.4, 0.2, 1.45, 12.8, 13.2, 3, 0.48, 3);
      cap(ear, 0, 0.2, 2.2, 4.2, 1.9);
      cap(ear, 0, 0.2, 3.42, 3.2, 1.4);
      panel(ear, 0, 0.2, 4.4, 4.6, 2.9, 0.85, 0.2, 1);
      panel(ear, 6, -2.2, 0.75, 2.2, 7.6, 3, 0.2);
      line(
        ear,
        0.65,
        [
          [-7.3, -0.8, 1.2],
          [-3.7, 6.5, 1.2],
          [2, 8.75, 0.11],
          [8.5, 6.6, -3.2],
        ],
        14,
      );
      const valve = group(helmet, 8.9, -8, 11.8, -0.12, 0.63);
      cap(valve, 0, 0, 0.3, 2.35, 1.7);
      cap(valve, 0, 0, 1.43, 1.52, 1);
      line(helmet, 0.46, [
        [3.7, 9, 14.4],
        [4.4, 13.5, 8.5],
        [4.6, 15.3, 3.2],
        [4.1, 14.9, -4.1],
        [4.4, 12, -10],
      ]);
    }
  }
  function lifeSupport() {
    // Compact life-support unit and recessed radiator between the shoulders.
    const pack = group(torso, 0, 0, -11, 0, Math.PI);
    plate(
      pack,
      [
        [-7, 157],
        [7, 157],
        [15, 149],
        [15, 140],
        [10, 133],
        [6.5, 129],
        [4, 121],
        [-4, 121],
        [-6.5, 129],
        [-10, 133],
        [-15, 140],
        [-15, 149],
      ],
      (x, y) => 6.6 - 0.022 * x * x - 0.009 * (y - 140) ** 2,
      7,
      0.89,
    );
    panel(pack, 0, 151.2, 6.8, 13, 8, 4, 0.4, 2);
    for (let i = 0; i < 3; i++) panel(pack, 0, 147.1 - i * 2.8, 7.3, 6.9 - i, 0.92, 1, 0.14);
    plate(
      pack,
      [
        [-4.5, 136],
        [4.5, 136],
        [7, 132],
        [3.8, 124],
        [-3.8, 124],
        [-7, 132],
      ],
      (x, y) => 7.4 + 0.13 * (y - 136),
      3,
      0.56,
    );
    panel(pack, 0, 132.2, 8, 3.7, 3.2, 1.91, 0.19);
    plate(
      pack,
      [
        [-5.5, 119],
        [5.5, 119],
        [11.5, 114],
        [10.6, 92],
        [6.3, 88],
        [-6.3, 88],
        [-10.6, 92],
        [-11.5, 114],
      ],
      (x, y) => 1.8 - 0.023 * x * x - 0.17 * Math.max(0, y - 107),
      3.7,
      0.48,
    );
    for (let i = 0; i < 3; i++) panel(pack, 0, 98 + i * 6, 2.3, 12.8 - i, 4.5, 2, 0.19, 1.8);
    for (const side of [-1, 1]) {
      const body = group(torso);
      body.scale.x = side;
      const saddle = group(body, 0, 0, -14.4, 0, Math.PI);
      panel(saddle, -4.4, 151.3, 4, 3.3, 4.54, 2, 0.21);
      line(
        saddle,
        0.45,
        [
          [-3.6, 129.4, 4.8],
          [-1, 127.2, 4.1],
          [-1.3, 129.6, 4.1],
        ],
        6,
      );
      line(
        saddle,
        0.32,
        [
          [-4.1, 137.1, 3.1],
          [-6.9, 140.25, 3.11],
          [-7.1, 142.1, 3.09],
        ],
        10,
      );
      const tank = group(body, 0, 0, -11, 0, Math.PI);
      plate(
        tank,
        [
          [-6, 135],
          [-11, 133],
          [-15, 136],
          [-16.7, 143],
          [-14, 148],
          [-7, 147],
          [-5.6, 141],
        ],
        (x, y) => 8 - 0.025 * x * x - 0.02 * (y - 140) ** 2,
        4,
        0.4,
      );
      cap(tank, -12, 140.6, 5.22, 3.1, 1.5);
      cap(tank, -12, 140.6, 6.2, 2.1, 1.5);
      panel(tank, -11, 149.8, 3.8, 4.5, 10, 3, 0.29);
      line(
        body,
        0.5,
        [
          [2.6, 151, -17.5],
          [2.8, 153, -17.6],
          [7.6, 154.5, -14.9],
          [9.6, 158.5, -9.6],
        ],
        12,
      );
      const suspender = group(body, 12, 110, -8.5, 0, Math.PI - 0.56, 0.01);
      panel(suspender, 0, -6.2, 2.2, 3.7, 18.5, 2.3, 0.21);
      panel(suspender, 0, -1.2, 2.9, 5.3, 3.3, 1.4, 0.22);
      cap(suspender, 0, -5.3, 3.31, 0.82, 1);
    }
  }
  function harness(body) {
    // Load-bearing webbing over each shoulder reaches both the filter and
    // the chest lock. The air lines are independently routed front-to-back.
    const yoke = group(body);
    line(
      yoke,
      2.9,
      [
        [7.2, 130, 15],
        [12.3, 140.4, 12.9],
        [16.1, 152, 9.6],
        [16.4, 157.4, 2],
        [16.9, 153, -8],
        [14.6, 144, -13],
        [11.2, 134.2, -14],
      ],
      25,
    );
    line(
      yoke,
      0.81,
      [
        [7, 132.1, 17.2],
        [12.3, 141, 15.4],
        [16.7, 154, 11.6],
        [17.1, 159.7, 2],
        [17.7, 155, -8],
        [15.8, 145, -15],
      ],
      25,
    );
    const lock = group(body, 13.9, 145.1, 14.9, -0.25, 0.47, -0.35);
    panel(lock, 0, 0, 1.61, 5.9, 9, 2.9, 0.37, 1.25);
    cap(lock, 0, -1.1, 2.3, 2.14, 1.6);
    cap(lock, 0, -1.1, 3.28, 1.15, 0.65);
    panel(lock, 0, 2.8, 2.41, 3, 1.2, 1.4, 0.21);
    plate(
      body,
      [
        [0.61, 145],
        [0.9, 133],
        [5, 131],
        [13.3, 134.5],
        [18.1, 145.1],
        [14.8, 151.3],
        [3.5, 149.6],
      ],
      (x, y) => 15.2 - 0.021 * x * x - 0.012 * (y - 139) ** 2,
      2.5,
      0.37,
    );
    plate(
      body,
      [
        [7.5, 134.3],
        [15.7, 142],
        [17, 137],
        [13.2, 130],
        [10.4, 130.9],
      ],
      (x, y) => 17.6 - 0.023 * x * x - 0.011 * (y - 140) ** 2,
      3.7,
      0.39,
    );
    const lamp = group(body, 11, 155.9, 9.8, -0.73, 0.62, -0.13);
    panel(lamp, 0, 0, 1.55, 5, 6.2, 2.7, 0.31);
    for (let i = -1; i < 2; i++) panel(lamp, i * 1.15, 0, 1.83, 0.62, 3.2, 1, 0.15);
    for (let i = 0; i < 2; i++) {
      const y = 120.9 + 6 * i;
      const hose = group(body, 0, y, 0);
      line(
        hose,
        2.5,
        [
          [5, 0, 16],
          [9.9, -0.25, 15],
          [15.4, -1.9, 10.6],
          [18.1, -2.5, 4.7],
          [18.2, -2.2, -3.4],
          [15.4, -1.6, -9.2],
          [11.3, 0.3, -13.8],
          [5.6, 1.5, -15],
        ],
        28,
      );
      const jack = group(hose, 8.1, -0.21, 15.53, 0, 1.74);
      cap(jack, 0, 0, 0, 3, 2.7);
      cap(jack, 0, 0, 1.2, 2.8, 0.88);
      const vent = group(hose, 8.1, 0.9, -14.52, 0, 1.08);
      cap(vent, 0, 0, 0, 3.3, 3.7);
      cap(vent, 0, 0, 1.9, 2.8, 0.6);
    }
  }
  function belt(body) {
    const support = group(body);
    line(
      body,
      0.49,
      [
        [10, 111, 9.1],
        [15.6, 107, 3.2],
        [15.6, 105, -4.1],
        [10, 101, -10.09],
      ],
      12,
    );
    line(
      body,
      0.33,
      [
        [8.2, 129, 13.6],
        [14.4, 131.4, 11.8],
        [18.4, 134, 8.4],
      ],
      10,
    );
    plate(
      support,
      [
        [0.4, 101],
        [0.5, 91],
        [4.3, 90.6],
        [9.7, 95.3],
        [8.6, 104.8],
        [8.9, 112],
        [12.7, 115],
        [10.2, 118],
        [7.4, 118],
        [3, 115],
        [0.3, 115],
      ],
      (x, y) => 13.5 - 0.023 * x * x - 0.009 * (y - 101) ** 2,
      2.9,
      0.33,
    );
    cap(support, 5.5, 104.6, 13.24, 0.74, 0.39);
    cap(support, 4.7, 92.8, 12.45, 0.74, 0.39);
    for (let i = 0; i < 2; i++) {
      const pouch = group(body, 13.1 + i * 4.2, 99 - i * 3, 9.3 - i * 4, 0, 0.55 + i * 0.48, -0.24);
      panel(pouch, 0, -0.9, 1.9, 4.7, 7.4, 3, 0.31, 0.9);
      panel(pouch, 0, 1, 2.85, 4.5, 2.6, 1.2, 0.18);
      panel(pouch, 0, 0.1, 3.2, 1.9, 3.1, 0.6, 0.15);
    }
  }
  function arm(root, side) {
    const bent = side === 1;
    const upper = group(root, 22.7, 147.8, bent ? -1.4 : 1.6, bent ? 0.14 : 0.067, 0, bent ? 0.185 : 0.16);
    fabric(
      upper,
      [
        [-33, 4.7, 5],
        [-29, 5.7, 6],
        [-23, 6.8, 7.5],
        [-17, 7.1, 8.4],
        [-9, 7, 8],
        [-4, 8.6, 9],
        [2, 8.6, 8.6],
        [6, 5, 6],
        [7.6, 2.4, 3],
      ],
      [
        [-24, 0.22, 1],
        [-21.5, -0.24, 0.9],
        [-17, 0.3, 0.8],
        [-12.8, -0.14, 0.85],
      ],
      side,
    );
    // Floating pauldron over the upper arm.
    const shoulder = group(upper, 1, -1.5, -0.3, 0.16, 0.5, -0.07);
    shoulder.scale.set(0.86, 0.96, 0.9);
    loft(
      shoulder,
      [
        [-8, 8.6, 9.3],
        [-6.6, 9.8, 10.4],
        [1.1, 10.3, 10.6],
        [5.8, 8.8, 9.7],
        [8.1, 6.8, 7.7],
        [9.3, 4.6, 6.4],
        [9.7, 2.8, 3.6],
      ],
      0.79,
      24,
      (s, c, row) => (row < 2 ? -1.3 * s : 0),
    );
    plate(
      shoulder,
      [
        [-5.8, -5.1],
        [-0.8, -6.4],
        [6, -5],
        [9.2, -1.6],
        [7.9, 4.4],
        [4.5, 7],
        [-2.5, 7.1],
        [-6.5, 2.5],
      ],
      (x, y) => 11.3 - 0.036 * x * x - 0.038 * (y - 1) ** 2,
      2,
      0.44,
    );
    const badge = group(shoulder, 9.4, 0.4, 1.8, 0, 1.24);
    panel(badge, 0, 0, 1.2, 8.8, 8, 3, 0.31, 1.6);
    for (let i = 0; i < 3; i++) panel(badge, 0, 2.2 - i * 2, 1.7, 5, 0.8, 0.67, 0.1);
    seal(upper, -10.7, 7.9, 8.5, 2.5);
    line(
      upper,
      0.34,
      [
        [4, -10, 6.9],
        [5.5, -16.8, 5.6],
        [4.5, -22, 5.61],
        [3.5, -26, 5.48],
      ],
      12,
    );
    line(
      upper,
      0.32,
      [
        [2, -10, -7.1],
        [3.5, -16.8, -7.8],
        [4.2, -23, -5.9],
        [3.5, -26, -5.63],
      ],
      12,
    );
    line(
      shoulder,
      0.52,
      [
        [0.6, 4, 10.94],
        [4, -0.1, 10.9],
        [5.5, 3.6, 10.2],
        [0.6, 4, 10.94],
      ],
      9,
    );
    for (let j = 0; j < 3; j++) seal(upper, -25.6 - j * 1.6, 6.8 - j * 0.2, 7.2 - j * 0.33, 1.12);
    ball(upper, 0, -31, -0.6, 6.3, 6.1, 7);
    const elbow = group(upper, 5, -31, -1.4, 0, Math.PI / 2);
    cap(elbow, 0, 0, 0.8, 4.2, 2.3);
    cap(elbow, 0, 0, 2.2, 2.5, 1.1);
    const tricep = group(upper, 0, 0, 0, 0, Math.PI);
    plate(
      tricep,
      [
        [-4.1, -13],
        [-0.7, -11.8],
        [1.85, -14],
        [0.1, -18],
        [-3.2, -23],
        [-5.5, -21.2],
      ],
      (x, y) => 8.8 - 0.083 * x * x - 0.021 * (y + 16.5) ** 2,
      1.9,
      0.2,
    );
    const lower = group(upper, 0, -31, 0, bent ? -0.54 : -0.25, bent ? -0.42 : -0.25, bent ? -0.143 : -0.1);
    loft(
      lower,
      [
        [-26.6, 4.5, 4.3],
        [-21, 4.7, 5],
        [-16, 5.4, 6.3],
        [-9, 6.3, 7.1],
        [-3, 6.8, 6.7],
        [0, 5, 5],
      ],
      0.84,
    );
    seal(lower, -4.9, 7, 7.4, 1.6);
    plate(
      lower,
      [
        [-4.3, -6.7],
        [4.8, -6.8],
        [6.4, -10.1],
        [4.7, -20.2],
        [2.2, -22.7],
        [-3.6, -21.8],
        [-5.5, -12.4],
      ],
      (x, y) => 8.2 - 0.08 * x * x + 0.15 * (y + 8),
      2.2,
      0.39,
    );
    line(
      lower,
      0.41,
      [
        [-2.7, -9.8, 7.5],
        [-0.36, -13.5, 7.87],
        [2.9, -10, 7.58],
      ],
      9,
    );
    const gauntlet = group(lower, 0, 0, 0, 0, Math.PI);
    plate(
      gauntlet,
      [
        [-5.5, -9.6],
        [-2.7, -6],
        [3.1, -6],
        [5, -9.5],
        [3.43, -21.3],
        [-3, -20],
      ],
      (x, y) => 7.81 - 0.061 * x * x + 0.138 * (y + 8),
      1.8,
      0.31,
    );
    for (let j = 0; j < 3; j++)
      panel(gauntlet, 0, -11.3 - j * 2.1, 7.74 - 0.29 * j, 5.2 - j * 0.47, 0.88, 1.82, 0.13);
    const port = group(lower, 5.4, -14, 0.7, 0, 1.34, -0.11);
    panel(port, 0, 0, 1.5, 7.5, 13.5, 2.6, 0.31, 1.8);
    if (bent) {
      panel(port, 0, 0.5, 2.6, 5.9, 8, 1.45, 0.16);
      for (let i = 0; i < 3; i++) cap(port, -1.8 + i * 1.75, -4.69, 1.6, 0.48, 0.86, 8);
    } else {
      for (let i = 0; i < 3; i++) panel(port, 0, 3.5 - i * 2, 2, 5, 1, 1, 0.12);
    }
    seal(lower, -22.8, 5.8, 5.9, 2);
    seal(lower, -25, 5.4, 5.3, 1.25);
    seal(lower, -26.9, 5.7, 5.6, 1.75);
    const glove = group(lower, 0, -27, 0, 0.04, 0.9, -0.14);
    loft(
      glove,
      [
        [-9, 4.3, 2.4],
        [-7, 4.9, 3.4],
        [-2.8, 4.7, 3.5],
        [0, 4, 3.2],
      ],
      0.65,
      16,
    );
    panel(glove, 0, -5.2, 3.8, 7.4, 5.2, 1.2, 0.22, 1.25);
    // Slight flex in each gloved finger and an opposed thumb.
    for (const [i, length] of [7.6, 8.1, 7.5, 5.8].entries()) {
      const hand = group(glove, -3.29 + 2.2 * i, -8.7, 0, 0.11, 0, 0.04 * (i - 1.5));
      ball(hand, 0, 0.25, 2, 1.04, 1.36, 1.5);
      line(
        hand,
        1.04,
        [
          [0, 1.3, 0.7],
          [0, -length * 0.46, 0.45],
          [0, -length * 0.86, -1.2],
          [0, -length, -3.2],
        ],
        8,
      );
      ball(hand, 0, -length, -3.2, 1.02, 1.03, 1.1);
    }
    line(
      glove,
      1.61,
      [
        [-2.4, -3, -0.8],
        [-4.8, -5.2, -2.3],
        [-5.9, -8.4, -3.7],
        [-5.4, -10.9, -5.2],
      ],
      10,
    );
    ball(glove, -5.4, -10.9, -5.2, 1.44, 1.51, 1.48);
  }

  function leg(root, side) {
    const forward = side === -1;
    const thigh = group(root, 9.5, 92, 0.1, forward ? -0.153 : 0.011, 0, forward ? 0.147 : 0.11);
    fabric(
      thigh,
      [
        [-42, 5.5, 6],
        [-38, 6.6, 7.1],
        [-32, 7.5, 8.3],
        [-22, 8.6, 10.2],
        [-13, 9.5, 10.9],
        [-4, 9.8, 10.9, -0.8],
        [0, 9.5, 10, -0.7],
        [5, 8.1, 8.4, -1],
        [7.8, 5.2, 6],
      ],
      [
        [-35.5, 0.19, 1],
        [-32.6, -0.11, 1],
        [-28.4, 0.28, 1.15],
        [-24, 0.2, 0.86],
        [-16, -0.39, 1.07],
        [-12, 0.2, 1],
        [-3, -0.22, 0.9],
      ],
      side,
    );
    line(
      thigh,
      0.34,
      [
        [5.5, -5, 8.6],
        [6.8, -17, 7.1],
        [5.8, -23, 7.67],
        [5.6, -31, 6.16],
      ],
      18,
    );
    line(
      thigh,
      0.32,
      [
        [6, -7, -9.2],
        [6.9, -18, -7.4],
        [5.8, -24, -7.5],
        [5.3, -31, -6.4],
      ],
      18,
    );
    const pad = group(thigh, 0, 0, 0, 0, -0.64);
    plate(
      pad,
      [
        [-2, -15],
        [1, -13],
        [3, -16],
        [2.4, -25],
        [-1.4, -27],
        [-3, -22],
      ],
      (x, y) => 10.91 + 0.124 * (y + 15) - 0.036 * x * x,
      1.87,
      0.26,
    );
    for (let i = 0; i < 4; i++) {
      const seam = group(pad, 0, -16.7 - i * 2.15, 11.01 - i * 0.29, 0, 0, 0.14);
      panel(seam, 0, 0, 0, 3.48, 0.46, 0.63, 0.05);
    }
    const cuisse = group(thigh, 0, 0, 0, 0, 0.19);
    const legBelt = group(cuisse, 0, -9, 0, 0.15, 0.15, 0.22);
    seal(legBelt, 0, 10.3, 12.15, 4.45, 0, 0.36);
    panel(legBelt, 2, 0, 12.55, 4.1, 3.6, 1.2, 0.21);
    panel(legBelt, 2, 0, 13.03, 2.4, 1.3, 0.6, 0.11);
    plate(
      cuisse,
      [
        [-4, 1.2],
        [-7, -6.5],
        [-5.4, -12.6],
        [-3.1, -11.2],
        [-1.3, -2.3],
        [3.8, 2],
      ],
      (x, y) => 11.9 - 0.042 * x * x - 0.025 * (y + 6) ** 2,
      2,
      0.21,
    );
    const rig = group(thigh, 8.5, -10, -0.1, 0, 1.31);
    rig.scale.set(0.8, 0.68, 0.82);
    panel(rig, 0, 0, 2.8, 12.3, 20.3, 4.6, 0.53, 2.6);
    panel(rig, 0, 2, 3.74, 9.8, 13, 1.4, 0.39, 1.6);
    if (!forward) {
      panel(rig, 0, 4.1, 4.38, 9.2, 5, 1, 0.28);
      panel(rig, 0, 1.2, 4.82, 3.5, 4, 1, 0.24);
    } else {
      for (let j = 0; j < 2; j++) panel(rig, -2.7 + j * 5.4, 1.3, 4.3, 2.2, 11, 1, 0.2);
    }
    seal(thigh, -30.7, 8.1, 9.1, 2.1);
    for (let i = 0; i < 3; i++) seal(thigh, -34 - i * 1.6, 7.1, 8.3, 1.1);
    const knee = group(thigh, 0, -40, 0);
    ball(knee, 0, 0, 0, 7.3, 7.2, 8);
    const kneeGuard = group(knee, 0, 0.5, 0, 0.11, 0.35);
    kneeGuard.scale.set(0.84, 0.79, 0.88);
    loft(
      kneeGuard,
      [
        [-8, 4.8, 3.8, 4.2],
        [-3, 7, 6.4, 4.3],
        [2.9, 7.4, 7.3, 4],
        [7, 5.7, 5.3, 4.9],
        [7.5, 5.4, 4.1, 5.2],
      ],
      0.65,
    );
    plate(
      kneeGuard,
      [
        [-5.6, 4.4],
        [-3.8, 6],
        [3.7, 6],
        [5.7, 4.4],
        [5, -2.6],
        [3, -5.8],
        [-3, -5.8],
        [-5, -2.6],
      ],
      (x, y) => 12.48 - 0.062 * x * x - 0.04 * (y - 1.3) ** 2,
      2.2,
      0.47,
    );
    const pivot = group(knee, 6.6, 0, 0.2, 0, Math.PI / 2);
    cap(pivot, 0, 0, 0.35, 3.7, 1.62);
    cap(pivot, 0, 0, 1.46, 2.5, 1.1);
    const shin = group(knee, 0, 0, 0, forward ? 0.235 : 0.124, 0, forward ? -0.069 : -0.007);
    loft(
      shin,
      [
        [-40, 5.1, 5.1],
        [-33, 5.3, 5.8],
        [-28, 5.7, 6.4, -0.2],
        [-18, 7.6, 8.1, -0.8],
        [-12, 7.9, 8.7, -1.7],
        [-8, 7.4, 8, -1.3],
        [-4, 6.7, 7],
        [0, 6, 6],
      ],
      0.83,
    );
    seal(shin, -8.4, 7.9, 8.4, 2, -0.8);
    const achilles = group(shin, 0, 0, 0, 0, Math.PI);
    plate(
      achilles,
      [
        [-4.7, -8.8],
        [4.7, -8.8],
        [5.1, -14.4],
        [3, -26],
        [0.6, -29],
        [-3, -27],
        [-5, -16.2],
      ],
      (x, y) => 10.91 - 0.064 * x * x - 0.012 * (y + 11) ** 2,
      2.2,
      0.29,
    );
    for (let j = 0; j < 3; j++)
      panel(achilles, 0, -11.4 - j * 2.25, 11.22 - j * 0.11, 6 - j * 0.5, 0.8, 1.2, 0.12);
    seal(shin, -13.5, 8.3, 9, 2, -1.4);
    plate(
      shin,
      [
        [-5.6, -8.8],
        [-2, -10.2],
        [2, -10.2],
        [6, -8.8],
        [7, -13],
        [4.2, -29.4],
        [1, -32],
        [-3.5, -30.4],
        [-6.9, -15],
      ],
      (x, y) => 9.2 - 0.068 * x * x + 0.088 * (y + 12),
      2.7,
      0.46,
    );
    plate(
      shin,
      [
        [-2.7, -12.3],
        [2.8, -12.3],
        [2.4, -17.1],
        [1, -26.9],
        [-1, -27.8],
        [-2.3, -18.4],
      ],
      (x, y) => 9.86 - 0.08 * x * x + 0.08 * (y + 12),
      1.2,
      0.25,
    );
    for (const side of [-1, 1]) {
      const spar = group(shin, side * 6.2, -21, -0.9, 0, side * 1.17, -0.087);
      panel(spar, 0.1, 0.2, 1.3, 7.1, 16, 2.9, 0.33, 1.4);
      panel(spar, 0.1, 2, 1.9, 3.6, 6.4, 1.3, 0.17);
    }
    for (let j = 0; j < 3; j++) seal(shin, -31 - j * 1.8, 6.6, 7.1, 1.3);
    const boot = group(root, forward ? 18.4 : 18.1, 0, forward ? 3.25 : -4.5, 0, forward ? 0.395 : 0.264);
    loft(
      boot,
      [
        [2, 6.4, 13.6, 5.2],
        [5.8, 7.1, 14, 5.7],
        [8, 6.9, 13.5, 5.4],
        [10.5, 6.7, 11.8, 3.7],
        [13.6, 6.2, 8.6, 1.8],
        [16, 6, 7.1],
        [20.2, 6, 6.6],
      ],
      0.57,
    );
    seal(boot, 1.8, 7.7, 15.1, 3.6, 5.2, 0.53, 0.46);
    seal(boot, 4.3, 7.44, 14.85, 1.1, 5.2, 0.22, 0.47);
    seal(boot, 17.1, 7.2, 7.9, 2.7, 0, 0.46);
    loft(
      boot,
      [
        [5, 7.4, 5.9, 14.3],
        [6.7, 7.2, 6.3, 14.4],
        [9, 6.4, 5.4, 14.2],
        [10.6, 4.5, 4.6, 13.2],
      ],
      0.52,
    );
    for (let i = 0; i < 3; i++) {
      const strap = group(boot, 0, 11.3 + i * 1.7, 11.9 - i * 2.55, -0.63);
      panel(strap, 0, 0, 1, 11.4, 1.6, 2, 0.16);
    }
    for (let j = 0; j < 3; j++) {
      panel(boot, -4 + j * 4, 1.48, 20.49, 2.91, 1.8, 1, 0.17);
      panel(boot, -4 + j * 4, 1.48, -9.18, 2.91, 1.8, 1, 0.17);
    }
    const clamp = group(boot, 6, 11, 0.5, 0, 1.57);
    cap(clamp, 0, 0, 0.8, 4.2, 2.2);
    cap(clamp, 0, 0, 2, 2.7, 1.1);
  }
}
