// src/services/ConfinementService.js

import * as THREE from "three";

export class ConfinementService {
  constructor(app) {
    this.app = app;
    this.mesh = null;
    this.bvh = null;
    this.debugInfo = {
      cameraInside: false,
      cameraDistance: 0,
      cameraPosition: { x: 0, y: 0, z: 0 },
    };
  }

  setup() {
    if (!this.app.confinementEnabled) {
      // console.log("🔒 Confinement disabled by config");
      return;
    }
    // Only set up listener - mesh loading is handled by AssetService if asset exists
    if (this.app.controls) {
      this.app.controls.addEventListener("change", () => this.check());
    }
    // console.log("🔒 ConfinementService ready (mesh optional)");
  }

  check() {
    const { mesh, bvh } = this;

    if (!mesh) {
      console.warn("🔒 Confinement check skipped - no mesh yet");
      return;
    }
    if (!bvh) {
      console.warn("🔒 Confinement check skipped - no BVH yet");
      return;
    }

    const camPos = this.app.camera.position;
    const worldToMesh = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
    const localCam = camPos.clone().applyMatrix4(worldToMesh);

    const camGeom = new THREE.BufferGeometry();
    camGeom.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array([localCam.x, localCam.y, localCam.z]), 3),
    );
    camGeom.computeBoundingSphere();

    const res1 = { point: new THREE.Vector3(), distance: Infinity };
    const res2 = { point: new THREE.Vector3(), distance: Infinity };
    const found = bvh.closestPointToGeometry(camGeom, new THREE.Matrix4(), res1, res2, 0, Infinity);

    if (!found) {
      console.warn("🔒 BVH closestPointToGeometry returned false");
      return;
    }

    const closestWorld = res1.point.clone().applyMatrix4(mesh.matrixWorld);
    const dist = camPos.distanceTo(closestWorld);
    const ray = new THREE.Ray(localCam, new THREE.Vector3(0, 1, 0));
    const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
    const inside = hit && hit.face.normal.dot(ray.direction) > 0;

    // console.log(
    //   `🔒 Cam pos: ${camPos.x.toFixed(1)}, ${camPos.y.toFixed(1)}, ${camPos.z.toFixed(1)} | Inside: ${inside} | Dist: ${dist.toFixed(2)}`,
    // );

    this.debugInfo.cameraInside = inside;
    this.debugInfo.cameraDistance = dist;
    this.debugInfo.cameraPosition.x = camPos.x;
    this.debugInfo.cameraPosition.y = camPos.y;
    this.debugInfo.cameraPosition.z = camPos.z;

    const isPanning = this.app.controls.state === 2;
    const minDist = 0;
    if (inside && dist < minDist) {
      const push = new THREE.Vector3()
        .subVectors(camPos, closestWorld)
        .normalize()
        .multiplyScalar(dist - minDist);
      // console.log(
      //   `🔒 Pushing camera inside: ${push.x.toFixed(2)}, ${push.y.toFixed(2)}, ${push.z.toFixed(2)}`,
      // );
      this.app.camera.position.sub(push);
      if (isPanning) this.app.controls.target.sub(push);
    } else if (!inside) {
      const push = new THREE.Vector3()
        .subVectors(closestWorld, camPos)
        .normalize()
        .multiplyScalar(minDist + dist);
      // console.log(
      //   `🔒 Pushing camera outside: ${push.x.toFixed(2)}, ${push.y.toFixed(2)}, ${push.z.toFixed(2)}`,
      // );
      this.app.camera.position.add(push);
      if (isPanning) this.app.controls.target.add(push);
    }

    this.app.renderService.requestRender();
  }
}
