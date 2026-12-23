/*
 * Étude 3D : ce que coûte au processeur un objet de plus, moteur par moteur. Des boîtes qui bougent toutes, une matière de série, deux
 * lampes. Rien n'est regroupé, exprès : c'est la part du moteur seul, celle qu'aucune matière ne change.
 */
export interface Banc {
  image(t: number): void;
  /** Attend que la carte graphique ait fini. */
  fini(): Promise<void>;
  dispose(): void;
}
const place = (i: number, n: number): [number, number, number] => {
  const c = Math.ceil(Math.cbrt(n));
  return [(i % c) - c / 2, (Math.floor(i / c) % c) - c / 2, -c * 1.6 - Math.floor(i / c / c)];
};

export async function objetsTrois(canvas: HTMLCanvasElement, n: number, webgpu: boolean): Promise<Banc> {
  const T = webgpu ? await import("three/webgpu") : await import("three");
  const renderer = webgpu
    ? new (T as typeof import("three/webgpu")).WebGPURenderer({ canvas, antialias: true })
    : new (T as typeof import("three")).WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  if (webgpu) {
    await (renderer as import("three/webgpu").WebGPURenderer).init();
    if (!(renderer as unknown as { backend: { isWebGPUBackend?: boolean } }).backend.isWebGPUBackend) throw new Error("WebGPU absent sur ce navigateur");
  }
  renderer.setSize(canvas.width, canvas.height, false);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(60, canvas.width / canvas.height, 0.1, 200);
  scene.add(new T.HemisphereLight(0xffffff, 0x444444, 1));
  const sun = new T.DirectionalLight(0xffffff, 2);
  sun.position.set(1, 2, 3);
  scene.add(sun);
  const g = new T.BoxGeometry(0.6, 0.6, 0.6);
  const mats = [0xc79a4b, 0x1f6b4e, 0x8c232a, 0x243b52].map((color) => new T.MeshStandardMaterial({ color, roughness: 0.5 }));
  const tous = Array.from({ length: n }, (_, i) => {
    const m = new T.Mesh(g, mats[i % 4]!);
    m.position.set(...place(i, n));
    scene.add(m);
    return m;
  });
  const gl = webgpu ? null : ((renderer as import("three").WebGLRenderer).getContext() as WebGL2RenderingContext);
  return {
    image(t) {
      tous.forEach((m, i) => m.rotation.set(t + i, t * 0.7, 0));
      renderer.render(scene, camera as never);
    },
    async fini() {
      if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      else await (renderer as unknown as { backend: { device: { queue: { onSubmittedWorkDone(): Promise<void> } } } }).backend.device.queue.onSubmittedWorkDone();
    },
    dispose() {
      g.dispose();
      mats.forEach((m) => m.dispose());
      renderer.dispose();
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
export { place };
