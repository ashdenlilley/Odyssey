import * as T from 'three';

// Orthographic clinical model. Measurements are in centimetres, soles at y=0,
// looking along +Z. Skin and skeleton are separate indexed surfaces so they
// can be imaged together without sorting hundreds of translucent meshes.
class Surface {
  positions = [];
  indices = [];
  get next() {
    return this.positions.length / 3;
  }
  mirror(firstVertex, firstIndex) {
    const { positions: p, indices } = this;
    const count = this.next - firstVertex;
    for (let i = firstVertex * 3, end = p.length; i < end; i += 3) p.push(-p[i], p[i + 1], p[i + 2]);
    for (let i = firstIndex, end = indices.length; i < end; i += 3)
      indices.push(indices[i] + count, indices[i + 2] + count, indices[i + 1] + count);
  }
  paired(draw) {
    const v = this.next,
      i = this.indices.length;
    draw(this);
    this.mirror(v, i);
  }
  // Stitch rings with shared vertices for a smooth silhouette. Separate cap
  // fans close the ends of each bone without introducing redundant geometry.
  rings(rows, sides, point) {
    const base = this.next;
    for (let row = 0; row < rows; row++) {
      for (let i = 0; i < sides; i++) {
        const angle = (2 * Math.PI * i) / sides;
        this.positions.push(...point(row, Math.sin(angle), Math.cos(angle)));
        const n = base + row * sides + i,
          m = n - i + ((i + 1) % sides);
        if (row) this.indices.push(n - sides, m - sides, n, m - sides, m, n);
        if (i >= 2 && !row) this.indices.push(base, n, n - 1);
        if (i >= 2 && row === rows - 1) this.indices.push(n - i, n - 1, n);
      }
    }
  }
  // Axial profiles are [height, half width, half depth, front offset, lateral offset].
  contour(rows, sides = 24, shape) {
    this.rings(rows.length, sides, (i, s, c) => {
      const [y, w, d, z = 0, x = 0] = rows[i];
      const p = [x + s * w, y, z + c * d];
      return shape ? shape(p, s, c) : p;
    });
  }
  oval(x, y, z, w, h, d, sides = 10) {
    this.rings(8, sides, (i, s, c) => {
      const t = (i / 7 - 0.5) * 3.08;
      const r = Math.cos(t);
      return [x + w * r * s, y + h * Math.sin(t), z + d * r * c];
    });
  }
  // Tapered paths are [x, y, z, radius] with a continuous moving frame.
  path(rows, steps = (rows.length - 1) * 2, sides = 8) {
    const curve = new T.CatmullRomCurve3(rows.map(([x, y, z]) => new T.Vector3(x, y, z)));
    const points = curve.getPoints(steps);
    const frames = curve.computeFrenetFrames(steps, false);
    this.rings(steps + 1, sides, (i, s, c) => {
      const t = (i * (rows.length - 1)) / steps,
        j = Math.min(Math.floor(t), rows.length - 2);
      const r = T.MathUtils.lerp(rows[j][3], rows[j + 1][3], t - j);
      const n = frames.normals[i],
        b = frames.binormals[i],
        p = points[i];
      return [p.x + (b.x * s + n.x * c) * r, p.y + (b.y * s + n.y * c) * r, p.z + (b.z * s + n.z * c) * r];
    });
  }
  geometry() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    return g;
  }
}

function dome(skin, bone) {
  // The orbits and the nasal cavity recede into the face of the skull.
  const hollow = ([x, y, z], s, c) => {
    if (c <= 0) return [x, y, z];
    const orbit = ((Math.abs(x) - 3.2) / 2.15) ** 2 + ((y - 169.5) / 1.95) ** 2;
    const nose = (x / 1.1) ** 2 + ((y - 167.4) / 1.9) ** 2;
    return [x, y, z - 4.8 * Math.exp(-orbit * orbit) - 2.6 * Math.exp(-nose)];
  };
  bone.contour(
    [
      [162.2, 3.04, 1.6, 6.3],
      [163.6, 3.25, 2.4, 5.9],
      [164.8, 3.7, 4.2, 4.1],
      [166, 5.9, 6.9, 1],
      [167, 6.6, 7.8, 0.5],
      [167.6, 6.5, 8.5, 0.3],
      [168.5, 6.3, 8.8],
      [169.5, 6.45, 9.1],
      [170.5, 6.65, 9.25],
      [171.6, 6.7, 9.35],
      [172.3, 6.95, 9.3],
      [173.6, 7.15, 9.1],
      [175.6, 7.3, 8.7, -0.35],
      [177.5, 6.6, 7.8, -0.6],
      [179.3, 5.4, 6.35, -0.8],
      [180.7, 3.3, 4.1, -1],
      [181.25, 0.65, 0.9, -1],
    ],
    44,
    hollow,
  );
  bone.paired((b) => {
    b.path([
      [0, 159.56, 7.4, 1.44],
      [2.8, 159.94, 6.9, 1.49],
      [5.1, 161.6, 3.9, 1.34],
      [5.55, 162.7, 1.2, 1.05],
      [5.6, 164.3, 0.6, 0.69],
      [5.7, 166.05, 0.55, 0.9],
    ]);
    b.path([
      [4.65, 166.6, 6.9, 0.72],
      [6.1, 166.2, 5.3, 1.1],
      [6.9, 166.7, 3.4, 0.7],
      [6.7, 167.1, 0.65, 0.6],
    ]);
    b.path([
      [0.8, 171.8, 8.7, 0.36],
      [2.7, 172.1, 8.5, 0.51],
      [5.1, 171.7, 6.25, 0.32],
    ]);
    for (let i = 0; i < 5; i++) {
      const angle = 0.18 + i * 0.29;
      b.oval(3.12 * Math.sin(angle), 161.52, 5.35 + 2.4 * Math.cos(angle), 0.43, 0.91, 0.49, 6);
    }
  });
  skin.contour(
    [
      [157.1, 2.4, 3.1, 5.4],
      [158.6, 4.4, 5.7, 3.3],
      [161, 5.95, 6.7, 2.15],
      [164, 6.55, 8.9, 0.55],
      [166.9, 7.1, 9.5, 0.22],
      [169.8, 7.3, 9.9],
      [172.1, 7.6, 10.3],
      [175.3, 7.9, 9.8, -0.35],
      [177.8, 7.25, 8.6, -0.45],
      [180.3, 5.5, 6.3, -0.7],
      [181.6, 3.4, 4.15, -0.9],
      [182.1, 0.5, 0.75, -0.95],
    ],
    36,
    ([x, y, z], s, c) => [x, y, z + Math.max(c, 0) ** 28 * 1.87 * Math.exp(-(((y - 166.9) / 2.24) ** 2))],
  );
  skin.paired((b) => b.oval(7.2, 166.6, 0.4, 1.24, 2.8, 1.68));
}

function trunk(skin, bone) {
  // The outer contour is a single neutral scan surface from pelvis to neck.
  skin.contour(
    [
      [85.2, 6.2, 5.8, -1],
      [87, 12, 8.8, -1],
      [90, 15.7, 10.1, -1],
      [94, 17.6, 11, -1.3],
      [99, 17.45, 10.9, -1.2],
      [104.4, 16.7, 10.4, -0.35],
      [108, 15.85, 10.2],
      [113, 15.1, 10.42, 0.5],
      [117, 15.3, 10.75, 0.48],
      [121.4, 16.35, 10.94, 0.17],
      [127, 17.9, 11.53, -0.2],
      [132, 19.35, 12.04, -0.3],
      [137, 20.05, 12.2, -0.75],
      [140.8, 20.45, 11.9, -0.75],
      [144, 21, 11.3, -0.75],
      [146, 21.5, 10.35, -0.6],
      [149, 20.9, 8.65, -0.85],
      [151, 18.8, 7.12, -1.12],
      [152.7, 13.55, 6.72, -1.3],
      [154.4, 9.15, 6.56, -1.4],
      [156.4, 6.5, 6.33, -1.29],
      [159.8, 5.87, 6.25, -1.3],
      [163, 5.9, 6.69, -1.4],
      [165, 5.35, 6.3, -1],
    ],
    44,
    ([x, y, z], s, c) => {
      const chest = Math.exp(-(((y - 138.3) / 6.8) ** 2));
      return [x, y, z + chest * Math.max(c, 0) * (1.4 - 0.95 * Math.exp((-x * x) / 7))];
    },
  );
  // Five lumbar, twelve thoracic and seven cervical vertebrae.
  let y = 100.2;
  for (let i = 0; i < 24; i++) {
    const h = i < 5 ? 3.47 : i < 17 ? 2.75 : 1.94;
    const w = i < 5 ? 2.27 : i < 17 ? 1.89 - 0.045 * (i - 5) : 1.24;
    const z = -4.6 + 1.55 * Math.sin((i + 1) * 0.344) + Math.max(0, i - 14) * 0.24;
    bone.contour(
      [
        [y, w * 0.84, w * 0.83, z],
        [y + h * 0.09, w, w * 0.92, z],
        [y + h * 0.44, w * 0.88, w * 0.8, z],
        [y + h * 0.79, w, w * 0.91, z],
        [y + h * 0.86, w * 0.87, w * 0.85, z],
      ],
      12,
    );
    bone.path(
      [
        [0, y + h * 0.5, z - 0.5, 0.95],
        [0, y + h * 0.4, z - w - 0.8, 0.9],
        [0, y - 0.27, z - w - 2.4, 0.38],
      ],
      4,
    );
    bone.paired((b) =>
      b.path(
        [
          [w * 0.54, y + h * 0.5, z - w * 0.54, 0.67],
          [w * 1.09, y + h * 0.6, z - w * 0.7, 0.57],
          [w * 1.58, y + h * 0.76, z - w * 0.84, 0.29],
        ],
        3,
        6,
      ),
    );
    y += h;
  }
  bone.contour(
    [
      [124.9, 0.35, 0.43, 9.2],
      [128, 1.18, 0.63, 10.3],
      [137, 1.34, 0.67, 10.73],
      [141, 1.12, 0.53, 10.32],
      [144, 2.75, 0.91, 9.7],
      [146.6, 2.18, 0.79, 8.4],
    ],
    12,
  );
  bone.paired((b) => {
    // Each rib turns from its vertebra, around the flank and down towards
    // the anterior costal arch. The final two terminate free of the sternum.
    const widths = [7.35, 9.65, 11.78, 13.5, 14.46, 15.13, 15.38, 15.4, 15, 14.53, 13.2, 11.2];
    widths.forEach((w, i) => {
      const y = 148.95 - i * 2.71;
      const z = Math.min(10.55, 5.65 + i * 0.95) - Math.max(0, i - 7) * 0.66;
      const r = i === 0 ? 0.79 : i > 9 ? 0.55 : 0.69;
      const rear = -8.9 - 1.5 * Math.sin(i * 0.26);
      const points = [
        [1.2, y, -5.5, 0.54],
        [w * 0.46, y + 0.2, rear + 0.72, r],
        [w * 0.75, y - 0.36, rear + 2.4, r],
        [w, y - 2.6, -1.42, r],
        [w * 0.92, y - 4.55, z * 0.45, r],
        [w * 0.66, y - 6.5, z * 0.88, r],
        [w * 0.36, y - 6.3 + Math.max(0, i - 5) * 0.74, z, r * 0.88],
        [1.18 + Math.max(0, i - 6) * 1.25, y - 4.7 + Math.max(0, i - 5) * 1.69, z + 0.16, r * 0.75],
      ];
      b.path(i > 9 ? points.slice(0, i === 11 ? 4 : 5) : points, 20);
    });
    // Clavicle and shoulder blade.
    b.path([
      [1, 146.3, 8.53, 1.27],
      [6, 147, 8.34, 1.11],
      [13, 148.4, 5.8, 0.84],
      [16.4, 149.74, 3.6, 0.92],
      [20.4, 149.2, 1.4, 1.21],
    ]);
    b.contour(
      [
        [129.7, 0.6, 0.65, -9.77, 9.82],
        [132, 1.61, 0.92, -9.5, 10.25],
        [138.5, 4.3, 1.41, -8.9, 11.6],
        [144, 6.5, 2.3, -7.3, 12.6],
        [146.5, 6.34, 1.9, -6.8, 12.9],
        [148.7, 3.72, 1.1, -7.42, 10.4],
      ],
      12,
      ([x, y, z], s, c) => [x, y, z + 2.92 * s],
    );
    b.path([
      [6.72, 143.82, -11.75, 0.45],
      [13.66, 145.9, -9.71, 0.86],
      [18.2, 148.1, -5.7, 1.23],
      [20.75, 149, 0.5, 1.1],
    ]);
  });
}

function pelvis(bone) {
  bone.contour(
    [
      [90, 0.61, 0.6, -5.9],
      [94.1, 2.6, 1.5, -7.4],
      [98.7, 4.6, 2.2, -5.93],
      [101.6, 3.6, 2.14, -4.92],
    ],
    16,
  );
  bone.paired((b) => {
    b.contour(
      [
        [91, 1.5, 1.92, -0.3, 8.54],
        [94, 2.24, 3.9, -0.8, 8.71],
        [96.4, 2.38, 5.2, -1.94, 8.6],
        [99, 4.2, 5.74, -2.92, 8.78],
        [101.55, 5.58, 6.24, -2.6, 9.85],
        [104.8, 5.41, 5.33, -2.7, 10.42],
        [106.9, 4.5, 3.85, -3.5, 10.04],
        [107.8, 3.36, 2.6, -4.52, 10],
        [108.5, 1.04, 1.15, -4.5, 9.22],
      ],
      24,
      ([x, y, z], s, c) => [x, y - 1.1 * c - 1.04 * s, z + 3.25 * s - 1.32 * s * s],
    );
    b.path(
      [
        [0.25, 89.65, 6.05, 1.5],
        [3.4, 90.53, 5.84, 1.31],
        [6.52, 92, 3.84, 1.3],
        [8.9, 92.42, 0, 2.13],
        [7.3, 88.13, -1.93, 1.5],
        [5.51, 84.75, -2.91, 1.74],
        [3.61, 86.41, 1.6, 0.84],
        [1.35, 88.63, 5.66, 0.95],
      ],
      18,
    );
  });
}

function legs(skin, bone) {
  skin.paired((b) => {
    b.contour([
      [3, 2.9, 3.69, -1, 12.8],
      [6.7, 3.69, 4.5, -1.48, 12.71],
      [9.4, 3.4, 3.83, -1, 12.5],
      [12, 3.17, 3.98, -1.11, 12.31],
      [19, 4.47, 5.48, -1.9, 12.05],
      [26, 5.93, 6.62, -2.22, 11.9],
      [31, 6.03, 6.95, -2.31, 11.75],
      [35.7, 5.86, 6.72, -2.1, 11.49],
      [41, 4.86, 5.46, -1.4, 11.36],
      [45.2, 4.56, 5.29, -0.5, 11.27],
      [49.6, 5.26, 5.23, 0.04, 11.1],
      [53.8, 5.34, 5.55, 0.3, 11.03],
      [58.7, 6.12, 6.79, 0.7, 10.91],
      [65.5, 7.29, 8.12, 0.11, 10.6],
      [72.3, 8.2, 8.91, -0.48, 10.31],
      [78.9, 8.75, 9.55, -1, 9.62],
      [85.6, 8.91, 9.63, -1, 9.35],
      [91.1, 8.46, 9.8, -1, 9.27],
      [96.6, 8, 9.2, -1.2, 9.18],
      [100.2, 6.3, 5.43, -1.64, 9.53],
      [102.4, 3.3, 3.2, -1.7, 10.11],
    ]);
    b.contour(
      [
        [0.38, 4.44, 10.2, 5.2, 14.1],
        [1, 5.45, 11.91, 5.33, 14.11],
        [2.3, 5.68, 11.45, 5.15, 14],
        [3.81, 4.9, 10.5, 4.4, 13.91],
        [5.2, 4.1, 9.2, 3.3, 13.1],
        [7.24, 3.52, 5.1, -0.1, 12.76],
        [9.8, 2.91, 3.85, -1, 12.6],
      ],
      24,
      ([x, y, z], s, c) => [x + c * 1.65, y, z],
    );
    for (let i = 0; i < 5; i++)
      b.oval(11.82 + i * 1.91, 2, 15.67 - i * 0.63, 1.39 - i * 0.082, 1.52 - i * 0.1, 2.9 - i * 0.17);
  });
  bone.paired((b) => {
    b.oval(8.33, 93.21, 0, 2.71, 2.75, 2.65);
    b.path(
      [
        [8.5, 93.1, 0, 1.97],
        [12.46, 90.7, -0.6, 2.33],
        [13.53, 88.86, -0.86, 2.23],
        [12.88, 80.7, -0.35, 1.49],
        [11.48, 65.3, 0.54, 1.26],
        [11, 56.6, -0.47, 1.69],
        [11, 53.8, -0.9, 2.73],
        [11.1, 52.6, -1, 2.98],
      ],
      16,
      12,
    );
    b.oval(14.22, 91.24, -0.9, 1.75, 2.8, 1.65);
    for (const x of [9.24, 12.83]) b.oval(x, 52.41, -1, 1.93, 2.07, 2.93);
    b.oval(11.21, 51.26, 3.47, 1.97, 2.31, 1.06);
    b.path(
      [
        [11.25, 49.81, -0.42, 3.24],
        [11.26, 47.73, -0.11, 2.55],
        [11.17, 42.23, 0.21, 1.56],
        [11.34, 30.4, -0.26, 1.27],
        [11.45, 16.77, -0.74, 1.13],
        [11.76, 10.51, -0.45, 1.56],
        [11.7, 8.6, -0.16, 2.02],
      ],
      14,
      10,
    );
    b.path(
      [
        [15, 47.85, -1.32, 1.09],
        [14.55, 42.26, -1.65, 0.63],
        [14.55, 30.67, -1.94, 0.58],
        [14.24, 13.52, -1.11, 0.53],
        [14.71, 7.51, -0.61, 1],
      ],
      10,
    );
    b.oval(12.63, 5.91, -0.2, 2.71, 2.13, 2.58);
    b.oval(12.65, 3.26, -2.7, 2.57, 2.23, 3.48);
    b.oval(13.29, 4.67, 4.53, 3.78, 1.91, 2.38);
    for (let i = 0; i < 5; i++) {
      const x = 10.62 + i * 1.84,
        z = 12.41 - 0.35 * i;
      b.path(
        [
          [11.1 + i * 1.42, 4.33, 6, 0.77],
          [x + 0.4, 3.34, 9, 0.46],
          [x + 0.77, 2.34, z, 0.79],
        ],
        5,
      );
      b.path(
        [
          [x + 0.87, 2.28, z + 0.59, 0.73],
          [x + 1.06, 2.04, z + 2, 0.43],
          [x + 1.36, 1.83, z + 5 - i * 0.45, 0.59],
        ],
        6,
      );
    }
  });
}

function arms(skin, bone) {
  skin.paired((b) => {
    b.contour(
      [
        [89.91, 2.78, 1.97, 3.9, 40.25],
        [93, 3.11, 2.31, 3.18, 39.36],
        [98, 3.42, 3.39, 1.9, 37.61],
        [104.7, 4.33, 4.51, 0.7, 35.04],
        [110.18, 4.6, 4.86, 0.27, 32.91],
        [113.9, 4.31, 4.4, 0.16, 31.47],
        [117.53, 3.83, 4.3, -0.19, 30.21],
        [122.48, 4.25, 5.11, -0.32, 28.41],
        [128.88, 4.98, 5.71, -0.03, 26.51],
        [134, 5.11, 6.1, 0.15, 24.74],
        [140, 5.66, 6.46, -0.43, 22.65],
        [145.32, 6.1, 6.41, -0.65, 21.18],
        [148.85, 5.61, 5.69, -1.27, 20.05],
        [151, 3.81, 3.66, -1.52, 19.41],
        [151.83, 1.61, 2.39, -1.79, 19.13],
      ],
      20,
    );
    b.contour(
      [
        [81.17, 3.57, 1.46, 4.51, 43.47],
        [83.26, 4.52, 1.8, 4.26, 42.82],
        [87.52, 4.23, 1.91, 4.08, 41.1],
        [91.3, 3, 1.88, 3.73, 39.72],
        [93.12, 2.45, 1.97, 3.2, 39.35],
      ],
      18,
    );
  });
  bone.paired((b) => {
    b.oval(19.39, 146.94, 0, 2.74, 2.62, 2.66);
    b.path(
      [
        [20.31, 146.87, -0.35, 2.61],
        [21.69, 143.52, -0.37, 1.86],
        [24.47, 135.46, -0.23, 1.23],
        [28.95, 121.92, -0.63, 1.04],
        [29.99, 118.48, -1.36, 2.04],
        [30.41, 117.24, -1.33, 2.35],
      ],
      10,
      10,
    );
    b.oval(28.96, 117.19, -0.65, 1.31, 1.78, 1.69);
    b.oval(31.61, 117.23, -0.41, 1.45, 1.38, 1.52);
    b.path(
      [
        [29.36, 116.55, -2.47, 1.27],
        [29.53, 114.61, -0.82, 1.33],
        [32.31, 106, -0.13, 0.89],
        [35.84, 96.81, 2.47, 0.69],
        [38.17, 90.9, 3.37, 0.84],
      ],
      10,
    );
    b.path(
      [
        [32.34, 115.13, 0.21, 1.15],
        [32.8, 113.21, 0.51, 0.83],
        [36.84, 104.62, 1.04, 0.69],
        [40, 95.46, 2.65, 0.97],
        [41.12, 91.21, 3.41, 1.43],
      ],
      10,
    );
    for (let i = 0; i < 3; i++) b.oval(38.95 + 1.5 * i, 89.59, 4, 0.94, 1.17, 1.33, 8);
  });
  // Mirrored paired surfaces retain each knuckle, including a separate thumb.
  for (const surface of [bone, skin]) {
    surface.paired((b) => {
      const shell = surface === skin;
      for (let i = 0; i < 4; i++) {
        const x = 40.72 + i * 1.91,
          y = 82.53 - Math.sin(i) * 0.43,
          len = [6.55, 8.01, 8.41, 7.53][i];
        if (!shell)
          b.path(
            [
              [39.06 + 1.03 * i, 88.68, 4.06, 0.54],
              [x, y + 0.52, 4.21, 0.48],
            ],
            3,
            6,
          );
        const tx = x + 1.28 + i * 0.84;
        b.path(
          [
            [x, y, 4.41, shell ? 1.07 : 0.54],
            [x * 0.56 + tx * 0.44, y - len * 0.48, 4.82, shell ? 0.93 : 0.37],
            [x * 0.26 + tx * 0.74, y - len * 0.78, 5.21, shell ? 0.81 : 0.41],
            [tx, y - len, 5.02, shell ? 0.54 : 0.32],
          ],
          6,
          7,
        );
      }
      b.path(
        [
          [43.09, 88.57, 4.51, shell ? 1.8 : 0.82],
          [47.16, 86.86, 5.33, shell ? 1.28 : 0.52],
          [49.32, 84.34, 5.61, shell ? 1.01 : 0.43],
          [50.71, 81.73, 5.52, shell ? 0.75 : 0.39],
        ],
        6,
      );
    });
  }
}

export function anatomy() {
  const skin = new Surface(),
    bone = new Surface();
  dome(skin, bone);
  trunk(skin, bone);
  pelvis(bone);
  legs(skin, bone);
  arms(skin, bone);
  return { skin: skin.geometry(), bone: bone.geometry() };
}
