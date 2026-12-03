/* Canvas water physics with the current drink mixture. */
(() => {
  'use strict';
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const smooth = (a, b, x) => { const p = clamp((x - a) / (b - a)); return p * p * (3 - 2 * p); };
  const mix = (a, b, p) => a.map((v, i) => v + (b[i] - v) * clamp(p));
  const rgba = (c, a = 1) => `rgba(${c.map(x => Math.round(x)).join(',')},${clamp(a)})`;
  function waterlineY(ratio, height, goalY, ceilingY = goalY) {
    const depthAtGoal = height - goalY;
    const headroom = goalY - ceilingY;
    if (ratio <= 1 || headroom <= 0) return height - clamp(ratio) * depthAtGoal;
    // Match the pre-goal slope at 100%, then spend progressively less of the remaining space.
    return ceilingY + headroom * Math.exp(-(ratio - 1) * depthAtGoal / headroom);
  }
  function residualDropGeometry(drop, width, surfaceY) {
    const q = clamp(drop.progress), halfHeight = drop.radius * (1.18 + .08 * q);
    const startY = drop.startY, endY = Math.max(startY, surfaceY - halfHeight);
    return { x: width / 2, y: startY + (endY - startY) * q * q, halfHeight, travel: endY - startY };
  }
  function affirmationFrame(time, event, reduced) {
    const design = window.NotchHydroTokens.affirmation;
    const age = event ? time - event.at : -1, profile = event && design[event.kind];
    if (reduced || !profile || age < 0 || age >= design.duration) return { strength: 0, spread: 0 };
    return { strength: smooth(0, .18, age) * (1 - smooth(.45, design.duration, age)),
      spread: smooth(0, design.spreadDuration, age), ...profile };
  }
  const LiquidColor = window.NotchHydroLiquidColor;
  function palette(records, fallback) {
    const mixture = LiquidColor.mix(records);
    if (!mixture) return fallback;
    let amount = 0, opacityMass = 0;
    for (const { drink, raw } of records) {
      if (!drink || !Number.isFinite(raw) || raw <= 0) continue;
      amount += raw;
      opacityMass += raw * (drink.opacity ?? .85);
    }
    return { top: LiquidColor.transmittedRGB(mixture, .5), reference: mixture.referenceRGB,
      bottom: LiquidColor.transmittedRGB(mixture, 2), opacity: opacityMass / amount };
  }
  const drinks = [
    { id: 'water', name: '水', en: 'Water', factor: 1, dot: '#97D0EE', opacity: .85 },
    { id: 'tea', name: '茶', en: 'Tea', factor: 1, dot: '#9BCB5A', opacity: .78 },
    { id: 'coffee', name: '咖啡', en: 'Coffee', factor: 1, dot: '#B8794E', opacity: .86 },
    { id: 'juice', name: '果汁', en: 'Juice', factor: 1, dot: '#F69A55', opacity: .84 },
    { id: 'soda', name: '碳酸饮料', en: 'Soda', factor: 1, dot: '#A38AD9', opacity: .82, bubbles: true }
  ].map(preset => {
    const drink = { ...preset, customColorHex: preset.dot };
    return { ...drink, ...palette([{ drink, raw: 1 }]) };
  });
  class Fluid {
    constructor(canvas) {
      this.canvas = canvas; this.ctx = canvas.getContext('2d');
      this.phase = 0; this.amplitude = 2.3; this.stream = 0; this.drops = [];
      this.nodes = Array.from({ length: 48 }, () => ({ d: 0, v: 0 }));
      this.seed = 42; this.lastPointer = null; this.settledAt = -100;
    }
    random() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }
    reset() { this.phase = 0; this.amplitude = 2.3; this.stream = 0; this.drops = []; this.nodes.forEach(n => { n.d = 0; n.v = 0; }); this.lastPointer = null; this.cancelEnding(); }
    cancelEnding() { this.settledAt = -100; this.endingFrame = { phase: 'idle', quiet: 0, rebound: 0 }; }
    disturb(x, dx, width) {
      const center = Math.floor(clamp(x / width, 0, .999) * 48), impulse = clamp(dx * 2.6, -75, 75);
      for (let o = -3; o <= 3; o++) if (this.nodes[center + o]) this.nodes[center + o].v += impulse * Math.exp(-o * o / 3.5);
    }
    pointer(p, baseY, width, color, reduced) {
      if (this.lastPointer && !reduced) {
        const dx = p.x - this.lastPointer.x, distance = Math.abs(p.y - baseY);
        this.disturb(p.x, dx * (distance < 42 ? 1.15 : .45), width);
        if (Math.abs(dx) > 5 && distance < 30 && this.random() < .35) this.drops.push({ x: p.x, y: baseY, vx: dx * 1.4 + (this.random() - .5) * 24, vy: -18 - this.random() * 26, radius: 1.1 + this.random() * 1.1, life: .75, color, surface: true });
      }
      this.lastPointer = p;
    }
    ripple(x, width) { const a = clamp(x / width, 0, .999) * 47, i = Math.floor(a); return this.nodes[i].d + (this.nodes[Math.min(47, i + 1)].d - this.nodes[i].d) * (a - i); }
    complete(time, width, baseY, color, refined, reduced) {
      if (!refined || reduced) return;
      this.settledAt = time;
      // The last residual drop arrives at completion; no more drops after the chime.
      this.drops = this.drops.filter(drop => drop.surface);
      this.stream = 0;
    }
    completionFrame(time, p) {
      const d = window.NotchHydroTokens.proposed;
      const neutral = { phase: p.pouring ? 'pouring' : 'idle', quiet: 0, close: 0, drops: [], age: -1, rebound: 0, ring: 0 };
      if (!p.refined || p.reduced) return neutral;
      const sequence = d.dropSequence;
      const firstDropAt = Math.min(...sequence.map(drop => 1 - drop.arriveBeforeEnd - drop.flightDuration));
      const progress = p.pouring ? clamp(p.pourProgress) : 1 + time - this.settledAt;
      // The first two arrivals disturb the surface gently; completion remains one event.
      const earlyRebound = sequence.reduce((sum, drop) => {
        const elapsed = progress - (1 - drop.arriveBeforeEnd);
        return drop.arriveBeforeEnd > 0 && elapsed >= 0 && elapsed < .26
          ? sum - Math.sin(Math.PI * elapsed / .26) * Math.exp(-elapsed * 3) * drop.radiusScale : sum;
      }, 0);
      if (p.pouring) {
        const close = smooth(1 - d.tailDuration, firstDropAt, progress);
        const phase = progress >= firstDropAt ? 'drop' : close > 0 ? 'closing' : 'pouring';
        const drops = sequence.flatMap((drop, index) => {
          const arrival = 1 - drop.arriveBeforeEnd;
          const emitted = arrival - drop.flightDuration;
          if (progress < emitted || progress >= arrival) return [];
          const q = clamp((progress - emitted) / drop.flightDuration);
          return [{ index, progress: q, radius: d.dropRadius * drop.radiusScale, startY: d.inflowStartY, opacity: 1 }];
        });
        return { ...neutral, phase, close, quiet: smooth(1 - d.tailDuration - .12, firstDropAt, progress), drops, rebound: earlyRebound };
      }
      const age = time - this.settledAt;
      if (age < 0 || age >= d.settleDuration) return neutral;
      const rebound = age <= d.reboundDuration
        ? -d.reboundAmplitude * Math.sin(Math.PI * age / d.reboundDuration) * (1 - .22 * age / d.reboundDuration)
        : d.reboundAmplitude * .16 * Math.sin(Math.PI * (age - d.reboundDuration) / (d.settleDuration - d.reboundDuration));
      return { ...neutral, phase: age < d.reboundDuration ? 'rebound' : 'settling', age, rebound: rebound + earlyRebound,
        quiet: 1 - smooth(d.reboundDuration, d.settleDuration, age), ring: Math.sin(Math.PI * clamp(age / .68)) };
    }
    draw(time, dt, p) {
      const c = this.ctx, w = p.width, h = p.height ?? window.NotchHydroTokens.height, dpr = Math.min(3, window.devicePixelRatio || 2);
      const baseY = waterlineY(p.ratio, h, p.fullY, p.ceilingY);
      if (this.height != null && this.height !== h) {
        // The same recorded volume has different overflow headroom on each display.
        const delta = waterlineY(this.lastRatio, h, p.fullY, p.ceilingY) - this.baseY;
        for (const drop of this.drops) drop.y += delta;
      }
      if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
        this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
      this.height = h; this.lastRatio = p.ratio; this.baseY = p.baseY = baseY;
      const goalAge = p.goalAt == null || p.reduced ? -1 : time - p.goalAt;
      const ending = this.completionFrame(time, p);
      this.endingFrame = ending;
      // Stream, final drop and response share the original panel's center axis.
      const inflowX = w / 2;
      const pal = p.palette, incoming = p.incoming || p.drink;
      this.amplitude += ((p.pouring ? 7.2 : 2.3) - this.amplitude) * (1 - Math.exp(-(p.pouring ? 9 : 5) * dt));
      this.phase += (p.pouring ? 6.2 : 2.6) * dt;
      this.stream = p.pouring ? Math.min(1, this.stream + 9 * dt) : Math.max(0, this.stream - 11 * dt);
      if (!p.reduced) {
        if (p.pouring && ending.quiet < .2 && this.random() < 1 - Math.pow(.35, dt * 60)) this.drops.push({ x: inflowX + (this.random() - .5) * 8, y: baseY, vx: (this.random() - .5) * 95, vy: -35 - this.random() * 55, radius: 1.5 + this.random() * 1.6, life: .9, color: incoming.top });
        for (const n of this.nodes) { n.v += (-145 * n.d - 4.6 * n.v) * dt; n.d += n.v * dt; }
        for (let loop = 0; loop < 2; loop++) this.nodes.forEach((n, i) => {
          if (i) this.nodes[i - 1].v += .22 * (n.d - this.nodes[i - 1].d) / Math.max(.008, dt) * .04;
          if (i < 47) this.nodes[i + 1].v += .22 * (n.d - this.nodes[i + 1].d) / Math.max(.008, dt) * .04;
        });
      }
      for (const d of this.drops) { d.x += d.vx * dt; d.y += d.vy * dt; d.vy += 240 * dt; d.life -= dt * 1.9; }
      this.drops = this.drops.filter(d => d.life > 0);
      const amplitude = p.reduced ? 1.2 : this.amplitude + (window.NotchHydroTokens.proposed.quietAmplitude - this.amplitude) * ending.quiet;
      const waveY = (x, back, y = baseY) => {
        const oscillation = back ? -2 + Math.sin(x / w * Math.PI * 2.2 - this.phase * .85) * amplitude * .75 + this.ripple(x, w) * .45
          : Math.sin(x / w * Math.PI * 2.6 + this.phase) * amplitude + this.ripple(x, w);
        const offset = x - inflowX;
        const crown = ending.rebound * Math.exp(-Math.pow(offset / 40, 2));
        const spread = ending.age > 0 ? Math.sin(Math.PI * clamp(ending.age / .8)) * 1.35
          * smooth(.05, .16, ending.age) * Math.exp(-Math.pow((Math.abs(offset) - ending.age * 110) / 15, 2)) : 0;
        const settle = (crown + spread) * (back ? .65 : 1);
        const level = y + oscillation + settle;
        return p.ratio <= 0 && y === baseY ? h : level;
      };
      const path = (back, close = true, y = baseY) => {
        const shape = new Path2D();
        for (let x = 0; x <= w + 3; x += 3) { const yy = waveY(x, back, y); x === 0 ? shape.moveTo(x, yy) : shape.lineTo(x, yy); }
        if (close) { shape.lineTo(w, h); shape.lineTo(0, h); shape.closePath(); } return shape;
      };
      const front = path(false), back = path(true), surface = path(false, false);
      if (p.previewAlpha > .001) {
        const targetY = waterlineY(p.previewRatio, h, p.fullY, p.ceilingY);
        if (baseY - targetY > .05) {
          const band = new Path2D(); let lower = [];
          for (let x = 0; x <= w + 3; x += 3) { const y = waveY(x, false, targetY); x === 0 ? band.moveTo(x, y) : band.lineTo(x, y); lower.push([x, waveY(x, false)]); }
          lower.reverse().forEach(([x, y]) => band.lineTo(x, y)); band.closePath();
          const preview = p.previewPalette || incoming;
          const g = c.createLinearGradient(0, targetY - 4, 0, baseY + 4); g.addColorStop(0, rgba(preview.top, .24 * p.previewAlpha)); g.addColorStop(1, rgba(preview.reference, .10 * p.previewAlpha)); c.fillStyle = g; c.fill(band);
          c.strokeStyle = `rgba(255,255,255,${.42 * p.previewAlpha})`; c.lineWidth = 1; c.stroke(path(false, false, targetY));
        }
      }
      if (this.stream > .01 && !p.reduced && ending.phase !== 'drop') {
        c.save(); const closing = ending.close || 0;
        const start = p.refined ? window.NotchHydroTokens.proposed.inflowStartY : 26;
        const end = start + (baseY - start) * this.stream;
        c.beginPath(); c.moveTo(inflowX, start); c.quadraticCurveTo(inflowX + Math.sin(time * 30) * .8, (start + end) / 2, inflowX, Math.max(start, end));
        c.strokeStyle = rgba(incoming.top, .9 * (1 - closing * .65)); c.lineWidth = 3.8 * this.stream * (1 - closing * .84); c.lineCap = 'round'; c.shadowColor = rgba(incoming.top, .5); c.shadowBlur = 6 * (1 - closing); c.stroke(); c.restore();
      }
      c.fillStyle = rgba(pal.top, .3); c.fill(back);
      const gradient = c.createLinearGradient(0, baseY - 10, 0, h);
      gradient.addColorStop(0, rgba(pal.top, pal.opacity));
      gradient.addColorStop(.5, rgba(pal.reference, (pal.opacity + .92) / 2));
      gradient.addColorStop(1, rgba(pal.bottom, p.drink.ice ? .95 : .92)); c.fillStyle = gradient; c.fill(front);
      if (p.ratio > 0) { c.lineWidth = 1.1; c.strokeStyle = 'rgba(255,255,255,.35)'; c.stroke(surface); }
      if (ending.ring > 0 && p.ratio > 0) {
        const progress = clamp(ending.age / .68);
        c.save(); c.clip(front); c.globalAlpha = ending.ring * .34;
        c.strokeStyle = rgba(mix(pal.top, [255, 255, 255], .72)); c.lineWidth = .95;
        c.beginPath(); c.ellipse(inflowX, baseY + 3, 8 + 58 * progress, 1.4 + 4.4 * progress, 0, 0, Math.PI * 2); c.stroke(); c.restore();
      }
      if (p.incoming && p.ratio > 0 && !p.reduced) {
        const opacity = (p.pouring ? 1 : 1 - smooth(0, 1.05, time - p.flowEnded)) * Math.min(.58, .18 + Math.sqrt(Math.max(0, p.incomingFraction)) * .45);
        if (opacity > .001) {
          c.save(); c.clip(front);
          for (let i = 0; i < 3; i++) {
            const depth = .16 + i * .23, x = inflowX + Math.sin(this.phase * .65 + i * 1.7) * (10 + i * 11), y = baseY + (h - baseY) * depth, radius = 23 + i * 13;
            c.save(); c.translate(x, y); c.scale(.8, 1.3);
            const tint = mix(p.incoming.top, p.incoming.bottom, depth), g = c.createRadialGradient(0, 0, 0, 0, 0, radius);
            g.addColorStop(0, rgba(tint, opacity * (1 - i * .12))); g.addColorStop(1, rgba(tint, 0)); c.fillStyle = g; c.beginPath(); c.arc(0, 0, radius, 0, Math.PI * 2); c.fill(); c.restore();
          } c.restore();
        }
      }
      const affirmation = affirmationFrame(time, p.affirmation, p.reduced || p.reached);
      this.affirmationVisual = affirmation;
      if (affirmation.strength > .001 && p.ratio > 0 && !p.pouring) {
        const a = affirmation.strength, reach = w * (.16 + .44 * affirmation.spread);
        c.save(); c.clip(front);
        c.fillStyle = rgba([255, 255, 255], a * affirmation.bodyLift); c.fill(front);
        c.save(); c.translate(w / 2, baseY + 2); c.scale(reach / 24, 1);
        const glow = c.createRadialGradient(0, 0, 0, 0, 0, 24);
        glow.addColorStop(0, rgba([255, 255, 255], a * affirmation.bandLift));
        glow.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = glow; c.fillRect(-24, -24, 48, 48); c.restore();
        c.beginPath(); c.rect(w / 2 - reach, 0, reach * 2, h); c.clip();
        c.strokeStyle = rgba([255, 255, 255], a * affirmation.surfaceLift); c.lineWidth = 1.4; c.stroke(surface);
        c.restore();
      }
      // The rings start with the five attacks in the goal melody.
      if (goalAge >= 0 && goalAge < 1) {
        c.save();
        c.clip(front);
        c.strokeStyle = rgba(mix(pal.top, [255, 255, 255], .8));
        c.lineWidth = 1.2;
        for (let note = 0; note < 5; note++) {
          const progress = (goalAge - note * .108) / .54;
          if (progress <= 0 || progress >= 1) continue;
          c.globalAlpha = .7 * Math.sin(Math.PI * progress);
          c.beginPath();
          c.ellipse(inflowX, baseY + 5, 4 + 75 * progress, 1 + 7 * progress, 0, 0, 2 * Math.PI);
          c.stroke();
        }
        c.restore();
      }
      if (p.drink.bubbles && p.ratio > 0 && !p.reduced) for (let i = 0; i < 16; i++) {
        const travel = (time * (22 + i % 6 * 4) + i * 27) % Math.max(12, h - baseY), y = h - travel, x = 15 + i * 51 % (w - 30) + Math.sin(time * 1.5 + i) * 3;
        if (y > baseY + 4) { const r = 1.3 + i % 3 * .5; c.strokeStyle = 'rgba(255,255,255,.38)'; c.lineWidth = .6; c.beginPath(); c.arc(x + r, y + r, r, 0, Math.PI * 2); c.stroke(); }
      }
      if (p.drink.ice && p.ratio > 0) for (let i = 0; i < 2; i++) {
        const x = w * (i === 0 ? .24 : .72), seed = i * 2.1, y = baseY + 3 + Math.sin(this.phase * .9 + seed) * amplitude * .55 + this.ripple(x, w);
        c.save(); c.translate(x, y); c.rotate((i === 0 ? -.22 : .18) + Math.sin(this.phase * .7 + seed) * .12); c.beginPath(); c.roundRect(-6.5, -6.5, 13, 13, 3); c.fillStyle = 'rgba(255,255,255,.2)'; c.strokeStyle = 'rgba(255,255,255,.42)'; c.lineWidth = 1; c.fill(); c.stroke(); c.restore();
      }
      if (!p.reduced) for (const d of this.drops) { c.fillStyle = rgba(d.surface ? pal.top : d.color, Math.max(0, d.life) * (d.surface ? 1 : 1 - ending.quiet)); c.beginPath(); c.arc(d.x + d.radius, d.y + d.radius, d.radius, 0, Math.PI * 2); c.fill(); }
      for (const drop of ending.drops) {
        const r = drop.radius, q = drop.progress;
        const { x, y, halfHeight } = residualDropGeometry(drop, w, waveY(inflowX, false));
        c.save(); c.translate(x, y); c.globalAlpha = drop.opacity;
        const g = c.createRadialGradient(-r * .35, -r * .5, 0, 0, 0, r * 1.65);
        g.addColorStop(0, rgba(mix(incoming.top, [255, 255, 255], .82)));
        g.addColorStop(.4, rgba(mix(incoming.top, [255, 255, 255], .22)));
        g.addColorStop(1, rgba(incoming.top)); c.fillStyle = g;
        c.shadowColor = rgba(incoming.top, .25); c.shadowBlur = 2;
        c.beginPath(); c.ellipse(0, 0, r * (1 - .1 * q), halfHeight, 0, 0, Math.PI * 2); c.fill(); c.restore();
      }
      const emphasisAge = goalAge - .05;
      return { emphasis: emphasisAge >= 0 ? Math.sin(emphasisAge * 16) * Math.exp(-emphasisAge * 6) * .05 : 0 };
    }
  }
  window.NotchHydroFluid = { Fluid, drinks, palette, clamp, smooth, mix, rgba, waterlineY, affirmationFrame, residualDropGeometry };
})();
