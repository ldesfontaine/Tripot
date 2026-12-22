/*
 * Temps accéléré dans la page : minuteries, horloges et images avancent ensemble, au plus `factor`
 * fois plus vite que le réel. La page croit vivre normalement (même cadence d'images, mêmes durées
 * d'animation) ; on y gagne des heures de jeu. Au passage, on compte ce qui reste en vie :
 * minuteries, demandes d'image, contextes WebGL. Les pixels ne sont pas calculés, mais toutes les
 * créations d'objets ont lieu : ce sont elles que le test surveille.
 */
export const installTurbo = (page, factor) =>
  page.addInitScript((max) => {
    const realNow = performance.now.bind(performance);
    const epoch = Date.now();
    const wait = window.setTimeout.bind(window);
    const STEP = 1000 / 30;
    const timers = new Map();
    let frames = [];
    let now = 0;
    let id = 1;
    const state = { factor: max, frames: 0 };
    performance.now = () => now;
    Date.now = () => epoch + now;
    window.setTimeout = (fn, ms = 0, ...a) => (timers.set(++id, { at: now + Math.max(0, ms), fn, a }), id);
    window.setInterval = (fn, ms = 0, ...a) => (timers.set(++id, { at: now + ms, every: Math.max(1, ms), fn, a }), id);
    window.clearTimeout = window.clearInterval = (k) => void timers.delete(k);
    window.requestAnimationFrame = (fn) => (frames.push({ k: ++id, fn }), id);
    window.cancelAnimationFrame = (k) => void (frames = frames.filter((f) => f.k !== k));

    const pump = new MessageChannel();
    let anchor = { real: realNow(), virtual: 0, factor: max };
    pump.port1.onmessage = () => {
      if (state.factor !== anchor.factor) anchor = { real: realNow(), virtual: now, factor: state.factor };
      const goal = anchor.virtual + (realNow() - anchor.real) * anchor.factor;
      // Jamais plus vite que demandé ; si la page ne suit pas, le temps virtuel ralentit avec elle.
      if (now + STEP > goal) return void wait(() => pump.port2.postMessage(0), 1);
      if (goal - now > 2000) anchor = { real: realNow(), virtual: now, factor: state.factor };
      now += STEP;
      for (const [k, t] of [...timers]) {
        if (t.at > now || !timers.has(k)) continue;
        if (t.every) t.at = Math.max(t.at + t.every, now + (t.every < STEP ? 0 : 1));
        else timers.delete(k);
        t.fn(...t.a);
      }
      const due = frames;
      frames = [];
      state.frames++;
      for (const f of due) f.fn(now);
      pump.port2.postMessage(0);
    };
    const contexts = [];
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...a) {
      const g = getContext.call(this, type, ...a);
      if (g && /webgl/.test(type) && !contexts.some((c) => c.deref() === g)) contexts.push(new WeakRef(g));
      return g;
    };
    for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced", "clear", "blitFramebuffer", "generateMipmap"]) WebGL2RenderingContext.prototype[name] = () => {};
    // Les objets regroupés (BatchedMesh) dessinent par une extension : à couper aussi.
    const getExtension = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (name) {
      const ext = getExtension.call(this, name);
      if (name === "WEBGL_multi_draw" && ext) for (const k of ["multiDrawArraysWEBGL", "multiDrawElementsWEBGL"]) ext[k] = () => {};
      return ext;
    };

    window.__turbo = {
      setFactor: (f) => (state.factor = f),
      virtual: () => now,
      frames: () => state.frames,
      alive: () => ({ timers: timers.size, rafs: frames.length, contexts: contexts.filter((c) => c.deref() && !c.deref().isContextLost()).length }),
    };
    pump.port2.postMessage(0);
  }, factor);
