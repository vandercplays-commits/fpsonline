// Física/colisão básica no servidor: ground + caixas (AABB).
// Mantém o servidor autoritativo: ele resolve colisão e valida tiros.

export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

export function aabbIntersect(a, b) {
  return (
    a.min.x <= b.max.x && a.max.x >= b.min.x &&
    a.min.y <= b.max.y && a.max.y >= b.min.y &&
    a.min.z <= b.max.z && a.max.z >= b.min.z
  );
}

export function pointInAABB(p, box) {
  return p.x >= box.min.x && p.x <= box.max.x &&
         p.y >= box.min.y && p.y <= box.max.y &&
         p.z >= box.min.z && p.z <= box.max.z;
}

// Segmento vs AABB (slab method). Retorna t in [0,1] ou null.
export function segmentAABB(p0, p1, box) {
  const dir = { x: p1.x - p0.x, y: p1.y - p0.y, z: p1.z - p0.z };
  let tmin = 0;
  let tmax = 1;

  for (const axis of ["x","y","z"]) {
    const o = p0[axis], d = dir[axis];
    const min = box.min[axis], max = box.max[axis];
    if (Math.abs(d) < 1e-8) {
      if (o < min || o > max) return null;
    } else {
      const inv = 1 / d;
      let t1 = (min - o) * inv;
      let t2 = (max - o) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin;
}

// “Cápsula” simplificada do player: cilindro vertical.
// Para hitscan: testamos distância do segmento ao eixo vertical do player (aprox).
export function segmentHitsPlayer(p0, p1, playerPos, radius = 0.35, height = 1.7) {
  // Aproximação: reduz para 2D (x,z) e checa distância do segmento no plano.
  const ax = p0.x, az = p0.z;
  const bx = p1.x, bz = p1.z;
  const px = playerPos.x, pz = playerPos.z;

  const abx = bx - ax, abz = bz - az;
  const apx = px - ax, apz = pz - az;
  const abLen2 = abx*abx + abz*abz;
  let t = abLen2 > 1e-8 ? (apx*abx + apz*abz) / abLen2 : 0;
  t = clamp(t, 0, 1);
  const cx = ax + abx * t, cz = az + abz * t;
  const dx = px - cx, dz = pz - cz;
  const dist2 = dx*dx + dz*dz;

  if (dist2 > radius*radius) return null;

  // Checa Y aproximado no ponto t
  const yAtT = p0.y + (p1.y - p0.y) * t;
  const minY = playerPos.y;        // pé
  const maxY = playerPos.y + height; // topo
  if (yAtT < minY || yAtT > maxY) return null;

  return t;
}

// Resolve colisão do player com AABBs (bem simples): empurra para fora no eixo de menor penetração.
export function resolvePlayerVsWorld(pos, halfExtents, worldBoxes) {
  // Player AABB (aprox) para colisão
  const a = {
    min: { x: pos.x - halfExtents.x, y: pos.y, z: pos.z - halfExtents.z },
    max: { x: pos.x + halfExtents.x, y: pos.y + halfExtents.y, z: pos.z + halfExtents.z }
  };

  for (const b of worldBoxes) {
    if (!aabbIntersect(a, b)) continue;

    const overlapX = Math.min(a.max.x - b.min.x, b.max.x - a.min.x);
    const overlapY = Math.min(a.max.y - b.min.y, b.max.y - a.min.y);
    const overlapZ = Math.min(a.max.z - b.min.z, b.max.z - a.min.z);

    // Empurra no menor overlap
    if (overlapX <= overlapY && overlapX <= overlapZ) {
      const dir = (pos.x < (b.min.x + b.max.x) * 0.5) ? -1 : 1;
      pos.x += dir * overlapX;
    } else if (overlapZ <= overlapX && overlapZ <= overlapY) {
      const dir = (pos.z < (b.min.z + b.max.z) * 0.5) ? -1 : 1;
      pos.z += dir * overlapZ;
    } else {
      // eixo Y (evita afundar/atravessar teto)
      const dir = (pos.y < (b.min.y + b.max.y) * 0.5) ? -1 : 1;
      pos.y += dir * overlapY;
    }

    // atualiza AABB do player após ajuste
    a.min.x = pos.x - halfExtents.x; a.max.x = pos.x + halfExtents.x;
    a.min.z = pos.z - halfExtents.z; a.max.z = pos.z + halfExtents.z;
    a.min.y = pos.y;                a.max.y = pos.y + halfExtents.y;
  }

  return pos;
}