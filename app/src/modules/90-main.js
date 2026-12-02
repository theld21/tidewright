// ============================================================================
// TIDEWRIGHT — 90-main.js
// Boot, frame loop, module orchestration, dynamic resolution, debug overrides.
// OWNER: lead. Other modules must not edit this file.
// ============================================================================
(function () {
  'use strict';
  const TW = window.TW;
  const S = TW.state;
  TW.stats = { fps: 0, frameMs: 0, scale: 1, frames: 0, errors: 0, renderer: '', stubbed: TW.stubbed || [] };
  TW.quality = { level: 1, scale: 1, auto: true, dprCap: 2 }; // level: 0 low, 1 medium, 2 high (modules may read it)

  const errCount = Object.create(null);
  let lost = false;
  // Run fn; a module that keeps throwing is muted after a few errors so one bug cannot take the whole frame down.
  function safe(tag, fn, arg) {
    if (!fn) return;
    if (errCount[tag] > 4 && (S.frame & 127) !== 0) return; // muted: retry every ~2 s
    try { const r = fn(arg); if (errCount[tag]) errCount[tag] = 0; return r; } catch (e) {
      errCount[tag] = (errCount[tag] || 0) + 1; TW.stats.errors++;
      console.error('[TW] ' + tag + ' threw' + (errCount[tag] > 4 ? ' (muting further calls)' : '') + ':', e && e.stack ? e.stack : e);
    }
  }
  TW.safe = safe;

  const RENDER = ['boat', 'world', 'ocean', 'sky', 'fx'];   // front to back (early-z), the sky last behind everything
  const UPDATE = ['game', 'world', 'ocean', 'sky', 'boat', 'fx', 'audio', 'ui'];
  // bound once (after init) so the frame loop allocates nothing: no per-frame closures for the GC to chase
  const bound = Object.create(null);
  function bindCalls() {
    UPDATE.forEach((n) => { const m = TW[n]; bound[n + '.update'] = m && m.update ? m.update.bind(m) : null; });
    RENDER.forEach((n) => { const m = TW[n]; bound[n + '.draw'] = m && m.draw ? m.draw.bind(m) : null; });
    bound.glows = TW.world && TW.world.drawGlows ? TW.world.drawGlows.bind(TW.world) : null;
    bound.begin = TW.post.begin.bind(TW.post); bound.end = TW.post.end.bind(TW.post);
  }
  const UPD_TAG = UPDATE.map((n) => n + '.update'), DRAW_TAG = RENDER.map((n) => n + '.draw');
  const INIT = ['post', 'sky', 'world', 'ocean', 'boat', 'fx', 'audio', 'game', 'ui'];

  function boot() {
    const root = document.getElementById('tw-root');
    const canvas = document.getElementById('tw-canvas');
    const gl = TW.initGL(canvas);
    const loading = document.getElementById('tw-loading');
    if (loading && ['only', 'without', 'autostart', 'uidemo', 'noveil', 'cam'].some((k) => TW.q.has(k))) loading.hidden = true; // dev/test runs: no veil
    if (!gl) {
      const m = document.getElementById('tw-nogl');
      if (m) m.hidden = false;
      if (loading) loading.hidden = true;
      return;
    }
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); lost = true;
      safe('game.pause', TW.game && TW.game.pause && TW.game.pause.bind(TW.game));
      const m = document.getElementById('tw-nogl');
      if (m) { m.textContent = 'The sea went dark: the browser reclaimed the graphics context. Reopen the page to sail again.'; m.style.background = 'var(--tw-ink)'; m.style.zIndex = '60'; m.hidden = false; }
    });
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    TW.stats.renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'unknown';
    const software = /swiftshader|llvmpipe|software/i.test(TW.stats.renderer);
    const coarse = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    TW.isTouch = coarse;
    TW.quality.level = TW.qf('q', coarse ? 0 : 1) | 0;
    TW.quality.dprCap = coarse ? 1.5 : 2;
    if (TW.q.has('scale')) { TW.quality.scale = TW.qf('scale', 1); TW.quality.auto = false; }
    else if (software) { TW.quality.scale = 0.5; TW.quality.level = Math.min(TW.quality.level, 0); TW.isSoftwareGL = true; }   // CPU rasteriser: cheapest tier, small target, ladder on
    else TW.quality.scale = coarse ? 0.7 : 0.85;

    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.disable(gl.BLEND);
    TW.env.init();
    if (TW.world && TW.world.drawGlows) TW.world.deferGlows = true;
    INIT.forEach((n) => safe(n + '.init', TW[n] && TW[n].init && TW[n].init.bind(TW[n])));
    // the auto ladder may fall back to tier 0 mid-game: compile those variants now, while the veil is still up
    if (TW.quality.auto && TW.quality.level > 0) { safe('post.precompile', () => TW.post.precompile(0)); safe('ocean.precompile', () => TW.ocean.precompile && TW.ocean.precompile(0)); }

    let cw = 0, ch = 0, lastScale = 0, lastK = 1, redraw = true, idleFrames = 0;   // redraw: the canvas was cleared / resized, paint it even when idle
    function resize() {
      const cssW = Math.max(1, root.clientWidth), cssH = Math.max(1, root.clientHeight);
      // the composite pass runs at canvas resolution: budget the canvas itself (~2.6 MP desktop, 2 MP touch)
      const dpr = Math.min(window.devicePixelRatio || 1, TW.quality.dprCap, Math.sqrt((TW.isTouch ? 2.0e6 : 2.6e6) / (cssW * cssH))) * (TW.quality.canvasK || 1);
      const w = Math.max(2, Math.round(cssW * dpr)), h = Math.max(2, Math.round(cssH * dpr));
      if (w !== cw || h !== ch || lastScale !== TW.quality.scale) {
        cw = w; ch = h; lastScale = TW.quality.scale; redraw = true; idleFrames = 0;
        canvas.width = w; canvas.height = h;
        safe('post.resize', () => TW.post.resize(w, h, TW.quality.scale));
        TW.stats.scale = TW.quality.scale;
        TW.emit('resize', { w, h, scale: TW.quality.scale });
      }
    }
    TW.requestResize = resize;
    let sizeDirty = true;
    const markSize = () => { sizeDirty = true; };
    window.addEventListener('resize', markSize);
    if (window.ResizeObserver) new ResizeObserver(markSize).observe(root);
    if (window.matchMedia) { try { matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)').addEventListener('change', markSize); } catch (e) { /* old browsers */ } }
    resize();
    bindCalls();

    // ---- debug: warp the simulation forward without rendering -----------------
    const fixdt = TW.qf('fixdt', 0);
    const warp = TW.qf('warp', 0);
    if (TW.q.has('autostart')) safe('game.start', TW.game.start && TW.game.start.bind(TW.game));
    if (warp > 0) {
      const step = 1 / 30;
      for (let t = 0; t < warp; t += step) { S.dt = step; S.time += step; safe('game.update', TW.game.update.bind(TW.game), step); safe('fx.update', TW.fx.update && TW.fx.update.bind(TW.fx), step); }
    }

    // #probe in the page address: mute, and show a small readout (fps, resolution scale, quality tier, GPU) for checking real devices
    let probe = null;
    if (/probe/i.test(String(location.hash || ''))) {
      probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;left:50%;bottom:calc(8px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:70;pointer-events:none;font:12px/1.4 ui-monospace,Menlo,Consolas,monospace;color:#e9efe6;background:rgba(10,17,24,.72);padding:6px 10px;border-radius:4px;white-space:pre;text-align:center;max-width:94%;overflow:hidden';
      probe.textContent = 'measuring…';
      root.appendChild(probe);
      safe('audio.setMuted', () => TW.audio.setMuted && TW.audio.setMuted(true));
    }
    let last = performance.now(), acc = 0, accN = 0, slow = 0, fast = 0, cap = 1, capHold = 180, capped = false, capRef = null;
    // below this the picture visibly falls apart: drop effects first. With temporal AA the accumulated jitter recovers
    // detail, so a 0.5 scene still reads sharper than a shrunken canvas (which blurs everything, UI-adjacent edges too)
    const taaOn = !!(TW.post && TW.post.taaOn && TW.post.taaOn());
    const floorScale = TW.isSoftwareGL ? 0.4 : taaOn ? 0.5 : TW.isTouch ? 0.6 : 0.62;
    // ---- frame pacing: on 90/120/144/165 Hz displays render every 2nd (3rd) vsync, i.e. ~60-83 fps, instead of
    // burning the GPU (and the battery) on frames the eye cannot use. ?fps=0 disables, ?fps=N sets the target.
    const fpsTarget = TW.qf('fps', 60);
    let vsyncMs = 1000 / 60, vsN = 0, vsAcc = 0, vsSlow = 0, skipN = 1, skipK = 0, lastV = last;
    // half rate: a GPU that cannot hold ~60 fps even at the resolution floor runs at a STEADY half rate (30 fps on a
    // 60 Hz screen) instead of an uneven 32-45 that judders, and spends the doubled budget on sharpness again
    let halfRate = false, halfFrom = null;   // halfFrom: the configuration that could not hold full rate
    // ---- GPU timer: what the frame really costs the GPU, independent of vsync, rAF caps and the compositor. With it the
    // resolution follows the GPU's actual load (no guessing from frame intervals, no pumping). Without it (Safari,
    // Firefox) the interval-based ladder below is used as before.
    const tq = TW.q.has('notimer') ? null : gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const qPool = [], qLive = [];
    let gpuAcc = 0, gpuN = 0, gpuOK = !!tq, gpuStall = 0, gSlow = 0, gFast = 0, gHold = 0, autoL0 = false;
    function gpuBegin() { if (!gpuOK) return; const q = qPool.pop() || gl.createQuery(); gl.beginQuery(tq.TIME_ELAPSED_EXT, q); qLive.push(q); }
    function gpuEnd() { if (gpuOK) gl.endQuery(tq.TIME_ELAPSED_EXT); }
    function gpuPoll() {
      if (!gpuOK) return;
      const disjoint = gl.getParameter(tq.GPU_DISJOINT_EXT);
      while (qLive.length > 1) {
        const q = qLive[0];
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
        qLive.shift(); const ns = gl.getQueryParameter(q, gl.QUERY_RESULT); qPool.push(q);
        if (!disjoint && ns > 0) { gpuAcc += ns / 1e6; gpuN++; }
        gpuStall = 0;
      }
      if (qLive.length > 8 && ++gpuStall > 120) { gpuOK = false; halfRate = false; qLive.forEach((q) => gl.deleteQuery(q)); qLive.length = 0; }   // results never arrive: fall back (full rate, interval ladder)
    }
    const setScale = (v) => { TW.quality.scale = Math.max(floorScale, Math.min(1, Math.round(v * 20) / 20)); };
    // ---- idle: while paused nothing moves, so after a few frames the last picture is simply kept on screen
    function frame(now) {
      requestAnimationFrame(frame);
      if (lost) { last = now; return; }
      // measure the display's vsync interval (median-ish: only plausible intervals are averaged)
      // (the SHORTEST interval of each window: a GPU-bound frame makes rAF miss vsyncs, it never makes vsync faster;
      //  a longer window minimum is only believed when the GPU timer says the GPU was not the reason, or it persists)
      { const iv = now - lastV; lastV = now;
        if (iv > 3 && iv < 60) { if (iv < vsAcc || vsN === 0) vsAcc = iv; if (++vsN >= 30) {
          const wm = vsAcc; vsN = 0;
          if (wm < vsyncMs * 1.15) { vsyncMs += (wm - vsyncMs) * (wm < vsyncMs ? 1 : 0.2); vsSlow = 0; }
          else if ((gpuOK && TW.stats.gpuMs > 0 && TW.stats.gpuMs < wm * 0.5) || ++vsSlow > 20) { vsyncMs = wm; vsSlow = 0; }   // the display really is slower now
          skipN = fpsTarget > 0 ? Math.max(1, Math.floor((1000 / fpsTarget) / vsyncMs + 0.1)) : 1;
        } } }
      const skipT = skipN * (halfRate ? 2 : 1);
      if (skipT > 1 && TW.stats.frames > 3) { if (++skipK < skipT) return; skipK = 0; }
      let rdt = (now - last) / 1000; last = now;
      if (!(rdt > 0)) rdt = 1 / 60;
      const dt = fixdt > 0 ? fixdt : Math.min(rdt, 0.05);
      if (sizeDirty || lastScale !== TW.quality.scale || lastK !== (TW.quality.canvasK || 1)) { sizeDirty = false; lastK = TW.quality.canvasK || 1; resize(); }
      if (S.phase === 'paused' && TW.stats.frames > 3 && !redraw) {
        if (++idleFrames > 4) { S.dt = dt; S.frame++; if (bound['ui.update']) safe('ui.update', bound['ui.update'], dt); if (bound['audio.update']) safe('audio.update', bound['audio.update'], dt); acc = 0; accN = 0; return; }
      } else idleFrames = 0;
      redraw = false;
      S.dt = dt; S.frame++;
      if (S.phase !== 'paused') S.time += dt;
      if (TW.q.has('time')) S.time = TW.qf('time', 0) + (TW.q.has('freeze') ? 0 : S.frame * 0.0001);

      for (let i = 0; i < UPDATE.length; i++) { const f = bound[UPD_TAG[i]]; if (f) safe(UPD_TAG[i], f, dt); }
      debugOverrides();
      // Warm-up: for the first two frames (still behind the loading veil) force every effect on once, so drivers that
      // compile shaders lazily do it now and not at the first lightning bolt, the first lit beacon or the dawn.
      let warm = null;
      if (TW.stats.frames < 2 && !TW.q.has('nowarm')) {
        warm = { flash: S.flash, dawn: S.dawn, rain: S.rain, vortex: S.vortexStrength, lit: S.beacons.map((b) => b.lit), prog: S.beacons.map((b) => b.progress) };
        S.flash = 1; S.dawn = 0.5; S.rain = 1; S.vortexStrength = 1;
        S.beacons.forEach((b) => { b.lit = 1; b.progress = 0.5; });
        if (TW.stats.frames === 0) safe('fx.bolt', () => TW.fx.bolt && TW.fx.bolt(S.cam.pos[0] * 2 - S.cam.target[0] + (S.cam.pos[0] - S.cam.target[0]) * 40, 0, S.cam.pos[2] * 2 - S.cam.target[2] + (S.cam.pos[2] - S.cam.target[2]) * 40, 7));   // behind the camera: compiled, never seen
        if (TW.stats.frames === 0) safe('fx.emit', () => TW.fx.emit && TW.fx.emit('spray', S.cam.target[0], -40, S.cam.target[2])   /* under the sea: compiled, never seen */);
      }
      safe('env.update', TW.env.update);

      gpuBegin();
      safe('post.begin', bound.begin);
      for (let i = 0; i < RENDER.length; i++) {
        const f = bound[DRAW_TAG[i]];
        if (f) safe(DRAW_TAG[i], f);
        // beacon beams / flares are additive and must composite over the sea
        if (RENDER[i] === 'sky' && bound.glows) safe('world.drawGlows', bound.glows);
        // restore the agreed default GL state between modules
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.colorMask(true, true, true, true); gl.blendEquation(gl.FUNC_ADD); gl.activeTexture(gl.TEXTURE0);
        if (TW.post.scene) TW.post.scene.bind();
      }
      safe('post.end', bound.end);
      gpuEnd(); gpuPoll();
      if (warm) {
        S.flash = warm.flash; S.dawn = warm.dawn; S.rain = warm.rain; S.vortexStrength = warm.vortex;
        S.beacons.forEach((b, i) => { b.lit = warm.lit[i]; b.progress = warm.prog[i]; });
      }

      // ---- stats + dynamic resolution ----
      TW.stats.frames++;
      if (TW.stats.frames === 3 && loading) { loading.classList.add('tw-done'); setTimeout(() => { loading.hidden = true; }, 1000); }
      if (rdt > 0.25) { acc = 0; accN = 0; slow = 0; } else { acc += rdt; accN++; }   // hidden tab / one-off compile hitch: not a sample
      if (accN >= 20) {
        const ms = (acc / accN) * 1000; acc = 0; accN = 0;
        TW.stats.frameMs = Math.round(ms * 10) / 10; TW.stats.fps = Math.round(1000 / ms);
        const useGpu = gpuOK && gpuN >= 10;
        if (useGpu) { TW.stats.gpuMs = Math.round(gpuAcc / gpuN * 10) / 10; gpuAcc = 0; gpuN = 0; }
        TW.stats.vsyncMs = Math.round(vsyncMs * 10) / 10; TW.stats.halfRate = halfRate; TW.stats.timer = gpuOK;
        if (useGpu && TW.quality.auto && S.frame > 90 && document.visibilityState !== 'hidden') governGpu(TW.stats.gpuMs);
        if (probe) probe.textContent = TW.stats.fps + ' fps  ' + TW.stats.frameMs + ' ms' + (gpuOK ? '  gpu ' + (TW.stats.gpuMs || 0) + ' ms' : '') + (halfRate ? '  (half rate)' : '') + '   scale ' + TW.quality.scale.toFixed(2) + '   tier ' + TW.quality.level + (capped ? '   (frame-capped)' : '') + '   canvas ' + canvas.width + 'x' + canvas.height + '\n' + TW.stats.renderer.slice(0, 90) + (TW.caps.floatRT ? '' : '  [no float targets]') + (TW.stats.errors ? '   errors ' + TW.stats.errors : '') + (TW.shaderErrors ? '\nshader errors: ' + TW.shaderErrorNames.slice(0, 6).join(', ') : '');
        if (!useGpu && TW.quality.auto && S.frame > 90 && S.phase !== 'title' && document.visibilityState !== 'hidden') {
          if (ms > (TW.isTouch ? 23 : 20.5)) { slow++; fast = 0; } else if (ms < 17.2) { fast++; slow = 0; capRef = null; } else { slow = 0; fast = 0; }
          if (slow >= 2 && capped) { slow = 0; if (ms > 43) { capped = false; capRef = null; } }   // browser frame cap (~30 fps), not the GPU: leave resolution alone unless it gets clearly worse
          else if (slow >= 2 && capRef && (capRef.ms > 30 ? capRef.n >= (TW.isTouch ? 2 : 3) : TW.quality.scale <= floorScale) && Math.abs(ms - capRef.ms) < 2.5) {
            // three resolution drops bought no time at all: rAF is being capped near 30 fps (Safari in an iframe, low-power mode). Put the picture back.
            TW.quality.scale = capRef.scale; cap = 1; capped = true; slow = 0;
          }
          else if (slow >= 2 && TW.quality.level > 0 && TW.quality.scale <= 0.751) { TW.quality.level = 0; if (TW.ocean && TW.ocean.setShaderQuality) TW.ocean.setShaderQuality(0); slow = 0; capHold = 180; }   // sharpness first: cheaper shading before a blurrier picture
          else if (slow >= 2 && TW.quality.scale > floorScale) {
            if (!capRef && ms < 36.5) capRef = { scale: TW.quality.scale, ms: ms, n: 0 };
            if (capRef) capRef.n++;
            cap = Math.max(floorScale, TW.quality.scale - 0.05); capHold = 180; TW.quality.scale = Math.max(TW.quality.level > 0 ? Math.min(TW.quality.scale, 0.75) : floorScale, TW.quality.scale - 0.1); slow = 0;
          }
          else if (slow >= 2 && TW.quality.level > 0) { TW.quality.level = 0; if (TW.ocean && TW.ocean.setShaderQuality) TW.ocean.setShaderQuality(0); slow = 0; cap = 1; capHold = 180; }   // at the floor and still slow: phone-grade post + ocean
          else if (slow >= 2 && ms > 36.5 && (TW.quality.canvasK || 1) > 0.75) { TW.quality.canvasK = (TW.quality.canvasK || 1) - 0.14; slow = 0; }   // last resort: a smaller canvas (the composite pass is per canvas pixel)
          else if (fast >= 6 && TW.quality.scale < Math.min(1, cap)) { TW.quality.scale = Math.min(1, cap, TW.quality.scale + 0.05); fast = 0; }
          else if (fast >= 6 && cap < 1 && --capHold <= 0) { cap = Math.min(1, cap + 0.05); capHold = 180; }   // probe above the last known-bad scale only about once a minute
        }
      }
    }
    // GPU-time governor: keep the frame's GPU cost inside ~82 % of the frame interval. Down: resolution to 0.75, then
    // the cheaper shading tier, then resolution to the floor, then steady half rate. Up: the same ladder in reverse,
    // only with clear headroom and a cool-down, so the picture never pumps.
    function governGpu(g) {
      const Q = TW.quality, fullT = vsyncMs * skipN, frameT = fullT * (halfRate ? 2 : 1), budget = frameT * 0.82;
      if (gHold > 0) { gHold--; return; }
      if (g > budget) { gSlow++; gFast = 0; } else if (g < budget * 0.6) { gFast++; gSlow = 0; } else { gSlow = 0; gFast = 0; }
      // half rate is not a one-way door: predict what the configuration that failed would cost now (cost ~ scene
      // pixels; tier 1 ~1.5x tier 0) and go back to full rate - and to that configuration - as soon as it would fit
      if (halfRate && halfFrom) {
        const pred = g * (halfFrom.scale * halfFrom.scale) / (Q.scale * Q.scale) * (halfFrom.level > Q.level ? 1.5 : halfFrom.level < Q.level ? 1 / 1.5 : 1);
        if (pred < fullT * 0.82 * 0.85) {
          halfRate = false; Q.scale = halfFrom.scale;
          if (Q.level !== halfFrom.level) { Q.level = halfFrom.level; autoL0 = Q.level === 0; if (TW.ocean && TW.ocean.setShaderQuality) TW.ocean.setShaderQuality(Q.level); }
          halfFrom = null; gSlow = 0; gFast = 0; gHold = 2; return;
        }
      }
      const atFloor = Q.level === 0 && Q.scale <= floorScale + 0.001;
      if (gSlow >= (atFloor ? 4 : 2)) {   // sustained overload before the big steps (half rate, smaller canvas)
        gSlow = 0; gHold = 1;
        const want = Q.scale * Math.sqrt(budget / g);   // cost ~ pixels: aim straight for the budget, never more than 0.15 at once
        if (Q.level > 0 && Q.scale > 0.76) setScale(Math.max(0.75, Math.min(Q.scale - 0.05, Math.max(want, Q.scale - 0.15))));
        else if (Q.level > 0) { Q.level = 0; autoL0 = true; if (TW.ocean && TW.ocean.setShaderQuality) TW.ocean.setShaderQuality(0); }
        else if (Q.scale > floorScale + 0.001) setScale(Math.min(Q.scale - 0.05, Math.max(want, Q.scale - 0.15)));
        else if (!halfRate && fpsTarget >= 50 && fullT < 20) { halfRate = true; halfFrom = { scale: Q.scale, level: Q.level }; gHold = 3; }
        else if ((Q.canvasK || 1) > 0.75) Q.canvasK = (Q.canvasK || 1) - 0.12;
      } else if (gFast >= 4) {
        gFast = 0; gHold = 2;
        if ((Q.canvasK || 1) < 1) Q.canvasK = Math.min(1, (Q.canvasK || 1) + 0.12);
        else if (Q.scale < 0.999 && (Q.level > 0 || Q.scale < 0.75 || !autoL0)) setScale(Q.scale + 0.05);
        else if (autoL0 && Q.level === 0 && g < budget * 0.45) { Q.level = 1; autoL0 = false; if (TW.ocean && TW.ocean.setShaderQuality) TW.ocean.setShaderQuality(1); }
        else if (Q.scale < 0.999) setScale(Q.scale + 0.05);
      }
    }
    requestAnimationFrame(frame);
  }

  // Optional query-string overrides for look-dev and screenshots (harmless in production).
  function debugOverrides() {
    const q = TW.q;
    if (q.has('storm')) S.storm = TW.qf('storm', S.storm);
    if (q.has('rain')) S.rain = TW.qf('rain', S.rain);
    if (q.has('dawn')) S.dawn = TW.qf('dawn', S.dawn);
    if (q.has('flash')) S.flash = TW.qf('flash', S.flash);
    if (q.has('vortex')) S.vortexStrength = TW.qf('vortex', S.vortexStrength);
    if (S.heart) { if (q.has('hearthush')) S.heart.hush = TW.qf('hearthush', 0); if (q.has('heartt')) S.heart.t = TW.qf('heartt', -1) + (q.has('freeze') ? 0 : 0); }
    if (q.has('oil')) S.lantern.oil = TW.qf('oil', 1);
    if (q.has('lit')) { const n = TW.qf('lit', 0); S.beacons.forEach((b, i) => { if (i < n) { b.lit = 1; b.kindled = true; } }); }
    if (q.has('boat')) { const a = q.get('boat').split(',').map(Number); S.boat.x = a[0]; S.boat.z = a[1]; if (a.length > 2) S.boat.heading = a[2]; }
    if (q.has('cam')) { // cam=px,py,pz,tx,ty,tz[,fov]
      const a = q.get('cam').split(',').map(Number);
      if (a.length >= 6) { S.cam.pos = [a[0], a[1], a[2]]; S.cam.target = [a[3], a[4], a[5]]; if (a[6]) S.cam.fov = a[6]; }
    }
  }

  // Let the loading veil paint once before the (blocking) world generation + shader compiles.
  const go = () => requestAnimationFrame(() => setTimeout(boot, 20));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
