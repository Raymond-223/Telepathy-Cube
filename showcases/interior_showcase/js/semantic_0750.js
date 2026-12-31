// Official InteriorGS 0750_840887 3D Semantic Bounding Boxes & Projected Micro-Labels
import * as THREE from 'three';

// Convert Z-up [x,y,z] -> Three.js Y-up [x, z, -y]
function zupToThree(p) {
  return new THREE.Vector3(p[0], p[2], -p[1]);
}

export class Semantic0750 {
  constructor(scene, labelsLayer) {
    this.scene = scene;
    this.labelsLayer = labelsLayer;
    this.group = new THREE.Group();
    this.group.visible = false;
    this.scene.add(this.group);
    this.items = [];
    this.visible = false;
    this._proj = new THREE.Vector3();
  }

  init(boxesZup) {
    for (const b of boxesZup) {
      const p0 = zupToThree(b.min);
      const p1 = zupToThree(b.max);
      const minV = new THREE.Vector3(Math.min(p0.x, p1.x), Math.min(p0.y, p1.y), Math.min(p0.z, p1.z));
      const maxV = new THREE.Vector3(Math.max(p0.x, p1.x), Math.max(p0.y, p1.y), Math.max(p0.z, p1.z));
      const size = new THREE.Vector3().subVectors(maxV, minV);
      const ctr = new THREE.Vector3().addVectors(minV, maxV).multiplyScalar(0.5);

      const boxGeo = new THREE.BoxGeometry(size.x, size.y, size.z);
      const edges = new THREE.EdgesGeometry(boxGeo);
      const mat = new THREE.LineBasicMaterial({
        color: new THREE.Color(b.color || '#38bdf8'),
        transparent: true,
        opacity: 0.72,
      });
      const wire = new THREE.LineSegments(edges, mat);
      wire.position.copy(ctr);
      this.group.add(wire);

      const el = document.createElement('div');
      el.className = 'sem-tag';
      el.style.borderColor = b.color || '#38bdf8';
      el.innerHTML = `<span class="sem-dot" style="background:${b.color || '#38bdf8'}"></span>${b.zh} <small>#${b.id}</small>`;
      el.style.display = 'none';
      this.labelsLayer.appendChild(el);

      this.items.push({
        anchor: new THREE.Vector3(ctr.x, maxV.y + 0.04, ctr.z),
        el,
      });
    }
  }

  setVisible(flag) {
    this.visible = flag;
    this.group.visible = flag;
    if (!flag) {
      for (const it of this.items) it.el.style.display = 'none';
    }
  }

  update(camera, width, height) {
    if (!this.visible) return;
    for (const it of this.items) {
      this._proj.copy(it.anchor).project(camera);
      if (this._proj.z < -1 || this._proj.z > 1) {
        it.el.style.display = 'none';
        continue;
      }
      const dist = camera.position.distanceTo(it.anchor);
      if (dist > 14) {
        it.el.style.display = 'none';
        continue;
      }
      const sx = (this._proj.x * 0.5 + 0.5) * width;
      const sy = (-this._proj.y * 0.5 + 0.5) * height;
      if (sx < -40 || sx > width + 40 || sy < -30 || sy > height + 30) {
        it.el.style.display = 'none';
        continue;
      }
      it.el.style.display = 'flex';
      it.el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }
}
