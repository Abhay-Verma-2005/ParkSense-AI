import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, NgZone, OnDestroy, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatMenuModule } from '@angular/material/menu';
import type * as THREE from 'three';
import { Logo } from '../../../shared/logo';

const WORK: [string, string][] = [
  ['Parking lot', 'img/lot.jpg'], ['Entry gate', 'img/gate.jpg'], ['Pricing', 'img/pricing.jpg'], ['Receipt', 'img/receipt.jpg'],
  ['Agencies', 'img/agencies.jpg'], ['Billing records', 'img/paid.jpg'], ['Revenue', 'img/revenue.jpg'],
];
interface Card { i: number; title: string; geo: THREE.PlaneGeometry; mat: THREE.ShaderMaterial; mesh: THREE.Mesh; tex: THREE.Texture; rect: GridRect | null }
interface GridRect { x: number; y: number; w: number; h: number; vw: number; vh: number; c: number; r: number }

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
const out = (t: number) => 1 - (1 - t) ** 3;
const span = (p: number, a: number, b: number) => clamp((p - a) / (b - a));

@Component({
  selector: 'app-hero-ribbon',
  imports: [RouterLink, MatMenuModule, Logo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hero-ribbon.component.html',
  styleUrl: './hero-ribbon.component.scss',
})
export class HeroRibbon implements AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private disposeFn: () => void = () => {};
  private destroyed = false;

  ngAfterViewInit(): void {
    this.positionInitialHero();
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      const win = window as Window & { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number };
      const begin = () => { if (!this.destroyed) this.zone.runOutsideAngular(() => void this.start()); };
      if (win.requestIdleCallback) win.requestIdleCallback(begin, { timeout: 1800 });
      else window.setTimeout(begin, 350);
    }, { rootMargin: '120px' });
    observer.observe(this.host);
    this.disposeFn = () => observer.disconnect();
  }
  ngOnDestroy(): void { this.destroyed = true; this.disposeFn(); }

  private positionInitialHero(): void {
    if (scrollY > 8 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const sub = this.host.querySelector<HTMLElement>('#sub');
    const acts = this.host.querySelector<HTMLElement>('#acts');
    const l2 = this.host.querySelector<HTMLElement>('#l2');
    if (!sub || !acts || !l2) return;
    const W = innerWidth, H = innerHeight;
    const pad = W <= 760 ? 18 : 32;
    const subBaseBottom = W <= 760 ? 72 : 26;
    const actsBaseBottom = W <= 760 ? 18 : 26;
    const l2Rect = l2.getBoundingClientRect();
    const subDx = (W - sub.offsetWidth) / 2 - pad;
    const subTargetTop = l2Rect.bottom + Math.max(12, H * 0.016);
    const subDy = subTargetTop - (H - subBaseBottom - sub.offsetHeight);
    sub.style.transform = `translate3d(${subDx}px,${subDy}px,0)`;
    const actsDx = -((W - acts.offsetWidth) / 2 - pad);
    const actsTargetTop = subTargetTop + sub.offsetHeight + Math.max(16, H * 0.022);
    const actsDy = actsTargetTop - (H - actsBaseBottom - acts.offsetHeight);
    acts.style.transform = `translate3d(${actsDx}px,${actsDy}px,0)`;
  }

  private async start(): Promise<void> {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const THREE = await import('three');
    if (this.destroyed) return;
    const q = <T extends HTMLElement = HTMLElement>(id: string) => this.host.querySelector<T>('#' + id)!;
    const canvas = q<HTMLCanvasElement>('gl');
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'low-power' }); }
    catch { canvas.hidden = true; return; }
    renderer.setClearColor(0, 0);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    const scene = new THREE.Scene();
    const FOV = 35, camera = new THREE.PerspectiveCamera(FOV, 1, .1, 100);

    let path: THREE.CatmullRomCurve3, PATH_L = 1;
    const SAMPLES = 640, pathP: THREE.Vector3[] = [], pathT: THREE.Vector3[] = [];
    const PH0 = -1.5, PH1 = Math.PI * 2 + 1.35;
    const buildPath = () => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 160; i++) {
        const t = i / 160, ph = mix(PH0, PH1, t), cs = Math.cos(ph), u = 2 * t - 1;
        const depth = cs > 0 ? 7.6 + 16.4 * cs ** .9 : 7.6 + 2.2 * cs;
        const edge = .84 + .5 * span(.14 - t, 0, .14) + .8 * span(t, .84, 1);
        pts.push(new THREE.Vector3(edge * Math.sin(ph) * depth * .561, .5 * Math.sign(u) * Math.abs(u) ** 1.4 * depth * .63, -depth));
      }
      path = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      path.arcLengthDivisions = 800;
      PATH_L = path.getLength(); pathP.length = pathT.length = 0;
      for (let i = 0; i <= SAMPLES; i++) { const u = i / SAMPLES; pathP.push(path.getPointAt(u)); pathT.push(path.getTangentAt(u)); }
    };
    const at = (s: number, op: THREE.Vector3, ot: THREE.Vector3) => {
      const f = clamp(s / PATH_L) * SAMPLES, i = Math.min(SAMPLES - 1, Math.floor(f)), k = f - i;
      op.lerpVectors(pathP[i], pathP[i + 1], k); ot.lerpVectors(pathT[i], pathT[i + 1], k).normalize();
    };

    const CARD_W = 2.1, CARD_H = 1.32, GAP = .03, STEP = CARD_W + GAP, NX = 20, NY = 2;
    const vs = `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
    const fs = `uniform sampler2D map;uniform vec2 cover;uniform float aspect,ready,radius;varying vec2 vUv;
void main(){
  vec2 q=(abs(vUv-.5)-.5)*vec2(aspect,1.)+radius;
  float d=length(max(q,0.))+min(max(q.x,q.y),0.)-radius;
  float px=fwidth(d),a=1.-smoothstep(-px,px,d);
  if(a<.01)discard;
  vec2 uv=vUv;if(!gl_FrontFacing)uv.x=1.-uv.x;
  vec3 c=mix(vec3(.075),texture2D(map,(uv-.5)*cover+.5).rgb,ready);
  float edge=smoothstep(-.012-px,-.012,d);
  gl_FragColor=vec4(mix(c,vec3(1.),edge*.1),a);
}`;
    let dirty = true, raf = 0;
    let loop: (() => void) | null = null;
    const scheduleRender = () => { dirty = true; if (!raf && loop) raf = requestAnimationFrame(loop); };
    const loader = new THREE.TextureLoader();
    const cards: Card[] = WORK.map(([title, src], i) => {
      const geo = new THREE.PlaneGeometry(1, 1, NX, NY);
      const mat = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, transparent: true, side: THREE.DoubleSide,
        uniforms: { map: { value: null }, cover: { value: new THREE.Vector2(1, 1) }, aspect: { value: CARD_W / CARD_H }, ready: { value: 0 }, radius: { value: .018 } } });
      const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; scene.add(mesh);
      const tex = loader.load(src, t => {
        const va = t.image.width / t.image.height, ca = CARD_W / CARD_H;
        mat.uniforms['cover'].value.set(va > ca ? ca / va : 1, va > ca ? 1 : va / ca);
        mat.uniforms['ready'].value = 1; scheduleRender();
      });
      tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
      mat.uniforms['map'].value = tex;
      return { i, title, geo, mat, mesh, tex, rect: null };
    });

    const GZ = 8;
    let W = 1, H = 1, asp = 1, cols = 3, rows = 2, tanH = .3153;
    const subEl = q('sub'), actsEl = q('acts'), l1 = q('l1'), l2 = q('l2'), rule = q('rule');
    let subDx0 = 0, subDy0 = 0, actsDx0 = 0, actsDy0 = 0;
    const measureDock = () => {
      const pad = W <= 760 ? 18 : 32;
      const subBaseBottom = W <= 760 ? 72 : 26;
      const actsBaseBottom = W <= 760 ? 18 : 26;
      const l1Top = Math.min(235, Math.max(128, H * .23));
      const hlSize = parseFloat(getComputedStyle(l1).fontSize) || 72;
      const subTargetTop = l1Top + hlSize * 2.02 + Math.max(12, H * .016);
      subDx0 = (W - subEl.offsetWidth) / 2 - pad;
      subDy0 = subTargetTop - (H - subBaseBottom - subEl.offsetHeight);
      const actsTargetTop = subTargetTop + subEl.offsetHeight + Math.max(16, H * .022);
      actsDx0 = -((W - actsEl.offsetWidth) / 2 - pad);
      actsDy0 = actsTargetTop - (H - actsBaseBottom - actsEl.offsetHeight);
    };
    const resize = () => {
      W = innerWidth; H = innerHeight; asp = W / H;
      renderer.setPixelRatio(Math.min(devicePixelRatio, innerWidth < 760 ? 1 : 1.35)); renderer.setSize(W, H, false);
      camera.aspect = asp; camera.fov = asp < 16 / 9 ? Math.atan(.561 / asp) * 360 / Math.PI : FOV; camera.updateProjectionMatrix();
      tanH = Math.tan(camera.fov * Math.PI / 360);
      cols = asp < .9 ? 2 : 3; rows = asp < .9 ? 3 : 2;
      measureDock();
      scheduleRender();
    };
    addEventListener('resize', resize); resize(); buildPath();
    const grid = (i: number): GridRect => {
      const vh = 2 * GZ * tanH, vw = vh * asp, gw = vw * (cols === 3 ? .74 : .88), gap = gw * .017;
      const cw = (gw - gap * (cols - 1)) / cols, ch = cw / (CARD_W / CARD_H), gh = ch * rows + gap * 1.6 * (rows - 1);
      const c = i % cols, r = Math.floor(i / cols);
      return { x: -gw / 2 + cw / 2 + c * (cw + gap), y: gh / 2 - ch / 2 - r * (ch + gap * 1.6), w: cw, h: ch, vw, vh, c, r };
    };

    const P0 = .27;
    let target = P0, p = P0;
    const track = q('track');
    const readScroll = () => { target = mix(P0, 1, clamp(scrollY / Math.max(1, track.offsetHeight - innerHeight))); scheduleRender(); };
    addEventListener('scroll', readScroll, { passive: true }); readScroll(); p = target;

    const op = new THREE.Vector3(), ot = new THREE.Vector3(), up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), vp = new THREE.Vector3();
    const poseRibbon = (c: Card, head: number) => {
      const pos = c.geo.attributes['position'], centre = head - c.i * STEP;
      for (let iy = 0; iy <= NY; iy++) for (let ix = 0; ix <= NX; ix++) {
        const k = iy * (NX + 1) + ix, lu = ix / NX - .5, lv = .5 - iy / NY;
        at(centre + lu * CARD_W, op, ot);
        up.copy(Y).addScaledVector(ot, -Y.dot(ot)).normalize();
        vp.copy(op).addScaledVector(up, lv * CARD_H);
        pos.setXYZ(k, vp.x, vp.y, vp.z);
      }
      pos.needsUpdate = true;
    };
    const poseGrid = (c: Card, qq: number, exitLift: number) => {
      const g = grid(c.i), pos = c.geo.attributes['position'];
      const dx = (g.c - (cols - 1) / 2) * 1.2, dy = g.r < rows / 2 ? 1 : -1;
      const ox = dx * g.vw * .62 * (1 - qq), oy = dy * g.vh * (g.c === 1 ? .95 : .34) * (1 - qq) + exitLift * g.vh * .28, tilt = (1 - qq) * .22 * (g.c - 1 || .5) * dy;
      const cs = Math.cos(tilt), sn = Math.sin(tilt);
      for (let iy = 0; iy <= NY; iy++) for (let ix = 0; ix <= NX; ix++) {
        const k = iy * (NX + 1) + ix, x = (ix / NX - .5) * g.w, y = (.5 - iy / NY) * g.h;
        pos.setXYZ(k, g.x + ox + x * cs - y * sn, g.y + oy + x * sn + y * cs, -GZ - (1 - qq) * .6 * Math.sin(ix / NX * Math.PI) - exitLift * 1.4);
      }
      pos.needsUpdate = true; c.rect = g;
    };

    const RIB_A = .14, RIB_B = .63;
    const bot = this.host.querySelector<HTMLElement>('.bot');
    const render = () => {
      const pp = p;
      const splitT = span(pp, P0, .58);
      const run = mix(0, 76, splitT), drop = ease(span(pp, P0, .48)) * 17;
      const dock = ease(span(pp, P0, .42));
      const exit = ease(span(pp, .88, 1));
      l1.style.transform = `translate3d(${run}vw,${drop}vh,0)`;
      l2.style.transform = `translate3d(${-run}vw,${drop}vh,0)`;
      subEl.style.transform = `translate3d(${subDx0 * (1 - dock)}px,${subDy0 * (1 - dock)}px,0)`;
      actsEl.style.transform = `translate3d(${actsDx0 * (1 - dock)}px,${actsDy0 * (1 - dock)}px,0)`;
      rule.style.transform = `scaleX(${ease(span(pp, .70, .86))})`;
      rule.style.opacity = String(1 - exit * .65);
      if (bot) {
        bot.style.opacity = String(1 - exit * .85);
        bot.style.transform = `translate3d(0,${-exit * 18}px,0)`;
      }
      const pr = span(pp, RIB_A, RIB_B), head = mix(0, PATH_L + cards.length * STEP, pr);
      for (const c of cards) {
        const s = head - c.i * STEP, end = PATH_L - CARD_W;
        if (s < end) {
          c.mesh.visible = s > CARD_W; c.rect = null;
          if (c.mesh.visible) poseRibbon(c, head);
        } else if (c.i < cols * rows) {
          const st = mix(RIB_A, RIB_B, (end + c.i * STEP) / (PATH_L + cards.length * STEP)), qq = out(span(pp, st, st + .13));
          c.mesh.visible = qq > .001;
          if (c.mesh.visible) poseGrid(c, qq, exit);
        } else { c.mesh.visible = false; c.rect = null; }
      }
      renderer.render(scene, camera);
    };

    const nameEl = q('name');
    const onMove = (e: PointerEvent) => {
      let hit: Card | null = null;
      if (p > .78 && p < .96) {
        const nx = e.clientX / W - .5, ny = .5 - e.clientY / H;
        for (const c of cards) { const g = c.rect; if (!g) continue; const x = nx * g.vw, y = ny * g.vh; if (Math.abs(x - g.x) < g.w / 2 && Math.abs(y - g.y) < g.h / 2) hit = c; }
      }
      nameEl.style.opacity = hit ? '1' : '0';
      if (hit) { nameEl.textContent = hit.title; nameEl.style.transform = `translate(${e.clientX + 14}px,${e.clientY + 16}px)`; }
    };
    q('stage').addEventListener('pointermove', onMove);

    loop = () => {
      raf = 0;
      if (p !== target) { p += (target - p) * .09; if (Math.abs(target - p) < .00005) p = target; dirty = true; }
      if (dirty) { render(); dirty = false; }
      if (dirty || p !== target) raf = requestAnimationFrame(loop!);
    };
    scheduleRender();

    this.disposeFn = () => {
      cancelAnimationFrame(raf);
      removeEventListener('resize', resize); removeEventListener('scroll', readScroll);
      q('stage').removeEventListener('pointermove', onMove);
      for (const c of cards) { c.geo.dispose(); c.mat.dispose(); c.tex.dispose(); }
      renderer.dispose();
    };
  }
}
