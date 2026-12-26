/* WebGL lines are always one pixel of the drawing buffer wide. Where js/gfx.js draws more pixels than the screen has, an ink
   line would come out thinner than the drawing style asks for. Loading this file makes every line of a scene draw three times
   in one call, a fraction of a pixel apart, so it keeps the width of one screen pixel. Where the three overlap, see-through
   lines are thinned so that they add up to the strength they were given. */
import * as THREE from "three";

const nudge = { value: new THREE.Vector2() }, layer = { value: 1 }, size = new THREE.Vector2();

THREE.LineBasicMaterial.prototype.onBeforeCompile = function (shader) {
  shader.uniforms.inkNudge = nudge; shader.uniforms.inkLayer = layer;
  shader.vertexShader = shader.vertexShader
    .replace("void main() {", "uniform vec2 inkNudge;\nvoid main() {")
    .replace("#include <project_vertex>", "#include <project_vertex>\n\tgl_Position.xy += ( vec2( gl_InstanceID == 1, gl_InstanceID == 2 ) - 0.333 ) * inkNudge * gl_Position.w;");
  shader.fragmentShader = shader.fragmentShader
    .replace("void main() {", "uniform float inkLayer;\nvoid main() {")
    .replace("#include <opaque_fragment>", "diffuseColor.a = 1.0 - pow( 1.0 - min( diffuseColor.a, 1.0 ), inkLayer );\n\t#include <opaque_fragment>");
};
THREE.Line.prototype.onBeforeRender = function (renderer, scene, camera, geometry) {
  const extra = Math.min(1, renderer.getPixelRatio() / (window.devicePixelRatio || 1) - 1), wide = extra > 0.05;
  geometry.isInstancedBufferGeometry = wide; geometry.instanceCount = 3; layer.value = wide ? (1 + extra) / 3 : 1;
  if (wide) nudge.value.set(2 * extra, 2 * extra).divide(renderer.getDrawingBufferSize(size)); else nudge.value.set(0, 0);
};
