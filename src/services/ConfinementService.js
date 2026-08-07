// src/services/ConfinementService.js

import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";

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
    const app = this.app;

    // Build the server URL for the confinement mesh
    const url = `${app.serverUrl}/stream/${app.project}/camera_confinement.glb`;

    if (!app.gltfLoader) {
      console.warn("GLTFLoader not available, skipping confinement mesh");
      return;
    }

    // Fetch from server with version header (same pattern as other assets)
    fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`Failed to fetch confinement mesh: ${response.status}`);
        return response.arrayBuffer();
      })
      .then((arrayBuffer) => {
        // Parse the GLB using gltfLoader.parse (same as other models)
        app.gltfLoader.parse(
          arrayBuffer,
          "",
          (gltf) => {
            let mesh = gltf.scene.children[0];
            if (mesh.isGroup) {
              mesh.traverse((child) => {
                if (child.isMesh && !this.mesh) this.mesh = child;
              });
            } else {
              this.mesh = mesh;
            }

            if (!this.mesh) {
              console.warn("No mesh found in confinement GLB");
              return;
            }

            if (!this.mesh.geometry.attributes.normal) {
              this.mesh.geometry.computeVertexNormals();
            }

            this.mesh.material = new THREE.MeshStandardMaterial({
              color: 0x0000ff,
              wireframe: true,
              transparent: true,
              opacity: 0.3,
              side: THREE.DoubleSide,
              flatShading: false,
            });
            this.mesh.visible = false;
            app.scene.add(gltf.scene);
            app.confinementMesh = this.mesh;

            const geom = this.mesh.geometry;
            if (!geom.index) geom.toIndexed();
            geom.computeBoundingBox();
            this.bvh = new MeshBVH(geom);
            this.mesh.geometry.boundsTree = this.bvh;

            console.log("✅ Confinement mesh loaded from server");

            // Dev GUI folder
            if (import.meta.env.DEV && app.gui) {
              const folder = app.gui.addFolder("Confinement");

              folder
                .add(
                  {
                    toggle: () => {
                      if (this.mesh) {
                        this.mesh.visible = !this.mesh.visible;
                        app.renderService.requestRender();
                      }
                    },
                  },
                  "toggle",
                )
                .name("Wireframe visible");

              folder.add(this.debugInfo.cameraPosition, "x").name("cam X").listen();
              folder.add(this.debugInfo.cameraPosition, "y").name("cam Y").listen();
              folder.add(this.debugInfo.cameraPosition, "z").name("cam Z").listen();
              folder.add(this.debugInfo, "cameraInside").name("Inside").listen();
              folder.add(this.debugInfo, "cameraDistance").name("Distance").listen();

              folder.close();
            }
          },
          (error) => {
            console.warn("Failed to parse confinement mesh:", error);
          },
        );
      })
      .catch((error) => {
        console.warn("Failed to load confinement mesh from server:", error.message);
        // App continues without camera confinement
      });

    // Controls change listener (works even without confinement)
    app.controls.addEventListener("change", () => this.check());
  }

  check() {
    const { mesh, bvh } = this;
    if (!mesh || !bvh) return;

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
    if (!found) return;

    const closestWorld = res1.point.clone().applyMatrix4(mesh.matrixWorld);
    const dist = camPos.distanceTo(closestWorld);
    const ray = new THREE.Ray(localCam, new THREE.Vector3(0, 1, 0));
    const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
    const inside = hit && hit.face.normal.dot(ray.direction) > 0;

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
      this.app.camera.position.sub(push);
      if (isPanning) this.app.controls.target.sub(push);
    } else if (!inside) {
      const push = new THREE.Vector3()
        .subVectors(closestWorld, camPos)
        .normalize()
        .multiplyScalar(minDist + dist);
      this.app.camera.position.add(push);
      if (isPanning) this.app.controls.target.add(push);
    }

    this.app.renderService.requestRender();
  }
}
