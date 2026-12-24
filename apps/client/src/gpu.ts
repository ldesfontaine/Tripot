/*
 * Le navigateur dessine-t-il sans la carte graphique ? Accélération coupée dans ses réglages, ou pilote qu'il refuse : la page s'ouvre
 * quand même, mais les jeux rament sans que rien ne dise pourquoi. On le dit une fois.
 */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software/i;
const SEEN = "tripot.avis.carte";
export const NO_GPU = "Ton navigateur n'utilise pas la carte graphique : dans ses réglages, cherche « accélération », active-la, puis relance-le.";
/** Le temps de lire la phrase et de retenir quoi faire (ms). */
const READ_MS = 15_000;

type Probe = (options?: WebGLContextAttributes) => WebGL2RenderingContext | null;
const probe: Probe = (options) => document.createElement("canvas").getContext("webgl2", options);

/** Vrai sans contexte 3D du tout, avec un rendu logiciel annoncé, ou si le navigateur avoue que ce serait très lent. */
export function withoutGpu(make: Probe = probe): boolean {
  const made: WebGL2RenderingContext[] = [];
  const open: Probe = (options) => {
    const gl = make(options);
    if (gl) made.push(gl);
    return gl;
  };
  try {
    const gl = open();
    if (!gl) return true;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    if (SOFTWARE.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))) return true;
    return !open({ failIfMajorPerformanceCaveat: true });
  } finally {
    // Un navigateur ne tient qu'une poignée de contextes : on rend ceux de la question.
    for (const gl of made) gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

/** Une fois par navigateur, et seulement s'il y a de quoi. */
export function warnWithoutGpu(toast: (text: string, ms: number) => void, store: Pick<Storage, "getItem" | "setItem"> = localStorage, slow: () => boolean = withoutGpu): void {
  if (store.getItem(SEEN) || !slow()) return;
  store.setItem(SEEN, "1");
  toast(NO_GPU, READ_MS);
}
