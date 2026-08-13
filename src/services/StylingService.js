// src/services/StylingService.js

import * as THREE from "three";

export class StylingService {
  constructor(app) {
    this.app = app;

    this.config = {
      hover: {
        tintPercentage: 25,
        outlineEnabled: false,
        outlineThickness: 1,
      },
      selected: {
        tintPercentage: 25,
        outlineEnabled: true,
        outlineThickness: 1,
      },
    };
  }

  applyStyling(object, state) {
    if (!object) return;

    const style = this.config[state];
    if (!style) return;

    const color = object.userData.stylingColor || new THREE.Color(0x44ff44);
    const percentage = object.userData.tintPercentage ?? style.tintPercentage;
    const outlineThickness = object.userData.outlineThickness ?? style.outlineThickness;

    // this._applyTint(object, color, percentage / 100);

    if (style.outlineEnabled) {
      this._applyOutline(object, color, outlineThickness);
      this._applyTint(object, color, (percentage / 100) * 0.5);
    } else {
      this._applyTint(object, color, percentage / 100);
    }
  }

  clearStyling(object) {
    if (!object) return;
    this._clearTint(object);
    this._clearOutline(object);
  }

  // -------------------------------------------------------------------
  //  Tint — shader-based normal blend (Photoshop style)
  // -------------------------------------------------------------------

  _applyTint(object, color, strength) {
    object.traverse((child) => {
      if (!child.isMesh) return;

      const materials = Array.isArray(child.material) ? child.material : [child.material];

      materials.forEach((mat) => {
        // First time: inject shader code and create uniforms
        if (!mat.userData._tintInjected) {
          mat.userData._tintInjected = true;
          mat.userData._tintUniforms = {
            uTintColor: { value: new THREE.Color() },
            uTintStrength: { value: 0 },
          };

          const originalOnBeforeCompile = mat.onBeforeCompile;

          mat.onBeforeCompile = (shader) => {
            if (originalOnBeforeCompile) {
              originalOnBeforeCompile(shader);
            }

            shader.uniforms.uTintColor = mat.userData._tintUniforms.uTintColor;
            shader.uniforms.uTintStrength = mat.userData._tintUniforms.uTintStrength;

            // Declare custom uniforms in fragment shader
            shader.fragmentShader =
              `
              uniform vec3 uTintColor;
              uniform float uTintStrength;
            ` + shader.fragmentShader;

            // Inject normal blend after tone mapping, before output color space
            const injection = `
              gl_FragColor.rgb = mix(gl_FragColor.rgb, uTintColor, uTintStrength);
            `;

            if (shader.fragmentShader.includes("#include <tonemapping_fragment>")) {
              shader.fragmentShader = shader.fragmentShader.replace(
                "#include <tonemapping_fragment>",
                `#include <tonemapping_fragment>\n${injection}`,
              );
            } else if (shader.fragmentShader.includes("#include <colorspace_fragment>")) {
              shader.fragmentShader = shader.fragmentShader.replace(
                "#include <colorspace_fragment>",
                `#include <colorspace_fragment>\n${injection}`,
              );
            } else {
              // Fallback: append before closing brace
              shader.fragmentShader = shader.fragmentShader.replace(/\}\s*$/, `${injection}\n}`);
            }
          };

          // Force recompile
          mat.needsUpdate = true;
        }

        // Update uniform values
        mat.userData._tintUniforms.uTintColor.value.copy(color);
        mat.userData._tintUniforms.uTintStrength.value = strength;
      });
    });
  }

  _clearTint(object) {
    object.traverse((child) => {
      if (!child.isMesh) return;

      const materials = Array.isArray(child.material) ? child.material : [child.material];

      materials.forEach((mat) => {
        if (mat.userData._tintUniforms) {
          mat.userData._tintUniforms.uTintStrength.value = 0;
        }
      });
    });
  }

  // -------------------------------------------------------------------
  //  Outline
  // -------------------------------------------------------------------

  _applyOutline(object, color, thickness) {
    object.userData.outlineColor = color;
    object.userData.outlineThickness = thickness;
    object.userData.outlineVisible = true;

    object.traverse((child) => {
      child.layers.enable(4); // selectLayer
    });

    this.app.renderService.requestRender();
  }

  _clearOutline(object) {
    object.userData.outlineVisible = false;

    object.traverse((child) => {
      child.layers.disable(4);
    });

    this.app.renderService.requestRender();
  }
}
