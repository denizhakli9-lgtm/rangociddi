// Görüntü işleme hattı: 3D sahne (HDR, MSAA) → alan derinliği → parlama → ton eğrisi ve renk → net grafik
// katmanı (2D tuval) → çıktı. Son görüntü ya ekrana kopyalanır (önizleme) ya da I420 düzlemlerine paketlenip
// okunur (render): tarayıcıdan ffmpeg'e giden veri RGBA'nın üçte biri kadar olur.
import * as THREE from 'three';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const ORTAK = /* glsl */ `
  uniform float yakin, uzak;
  uniform vec4 odakA, odakB;   // x: odak uzaklığı (m), y: açıklık, z: net bölge payı, w: sabit bulanıklık
  uniform float bolX;
  float linZ(float d){ float z = d * 2.0 - 1.0; return 2.0 * yakin * uzak / (uzak + yakin - z * (uzak - yakin)); }
  float cocHesap(float z, vec2 uv){
    vec4 o = uv.x < bolX ? odakA : odakB;
    float c = abs(1.0 / o.x - 1.0 / z) * o.y - o.z;
    return clamp(max(c, o.w), 0.0, 1.0);
  }
`;

function mat(fragmentShader, uniforms) {
  return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false });
}

export class Boru {
  constructor(renderer, W, H, { ornek = 4 } = {}) {
    this.r = renderer; this.W = W; this.H = H;
    const HF = THREE.HalfFloatType, LIN = THREE.LinearFilter, NEA = THREE.NearestFilter;
    const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: HF, minFilter: LIN, magFilter: LIN, depthBuffer: false, ...o });
    this.rtSahne = rt(W, H, { samples: ornek, depthBuffer: true });
    this.rtSahne.depthTexture = new THREE.DepthTexture(W, H);
    const hw = W >> 1, hh = H >> 1, qw = W >> 2, qh = H >> 2;
    this.rtYA = rt(hw, hh); this.rtYB = rt(hw, hh);
    this.rtBA = rt(qw, qh); this.rtBB = rt(qw, qh);
    this.rtSon = rt(W, H, { type: THREE.UnsignedByteType, minFilter: NEA, magFilter: NEA });
    this.rtY = rt(W >> 2, H, { type: THREE.UnsignedByteType, minFilter: NEA, magFilter: NEA });
    this.rtUV = rt(W >> 3, H, { type: THREE.UnsignedByteType, minFilter: NEA, magFilter: NEA });
    this.bufY = new Uint8Array(W * H);
    this.bufUV = new Uint8Array((W * H) >> 1);

    const dof = { yakin: { value: 0.1 }, uzak: { value: 80 }, odakA: { value: new THREE.Vector4(3, 0, 0, 0) }, odakB: { value: new THREE.Vector4(3, 0, 0, 0) }, bolX: { value: 2 } };
    this.dof = dof;
    const olcek = H / 3840; // yarıçaplar 4K'ya göre verilir, küçük önizlemede orantılı küçülür

    this.mOn = mat(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tRenk, tDerinlik; ${ORTAK}
      void main(){ vec3 c = texture2D(tRenk, vUv).rgb; float z = linZ(texture2D(tDerinlik, vUv).x);
        gl_FragColor = vec4(min(c, vec3(24.0)), cocHesap(z, vUv)); }`,
      { tRenk: { value: this.rtSahne.texture }, tDerinlik: { value: this.rtSahne.depthTexture }, ...dof });

    this.mDisk = mat(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tK; uniform vec2 piksel; uniform float yaricap;
      const int N = 28;
      void main(){ vec4 m = texture2D(tK, vUv); float R = m.a * yaricap;
        if (R < 0.6) { gl_FragColor = m; return; }
        vec3 acc = m.rgb; float ws = 1.0;
        for (int i = 0; i < N; i++) { float fi = float(i) + 0.5; float rr = sqrt(fi / float(N)); float a = fi * 2.39996323;
          vec4 s = texture2D(tK, vUv + vec2(cos(a), sin(a)) * rr * R * piksel);
          float w = clamp(s.a * yaricap - rr * R + 1.5, 0.0, 1.0);
          acc += s.rgb * w; ws += w; }
        gl_FragColor = vec4(acc / ws, m.a); }`,
      { tK: { value: null }, piksel: { value: new THREE.Vector2(1 / hw, 1 / hh) }, yaricap: { value: 22 * olcek } });

    this.mYumusat = mat(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tK; uniform vec2 piksel;
      void main(){ vec4 m = texture2D(tK, vUv); float k = clamp(m.a * 6.0, 0.0, 1.0); vec3 acc = m.rgb * 4.0; float ws = 4.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { if (x == 0 && y == 0) continue;
          vec4 s = texture2D(tK, vUv + vec2(float(x), float(y)) * piksel * 1.5); float w = clamp(s.a * 8.0, 0.0, 1.0) * k * (x != 0 && y != 0 ? 1.0 : 2.0);
          acc += s.rgb * w; ws += w; }
        gl_FragColor = vec4(acc / ws, m.a); }`,
      { tK: { value: null }, piksel: { value: new THREE.Vector2(1 / hw, 1 / hh) } });

    this.mParlak = mat(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tK; uniform float esik;
      void main(){ vec3 c = texture2D(tK, vUv).rgb; float L = max(c.r, max(c.g, c.b));
        float k = max(L - esik, 0.0); gl_FragColor = vec4(c * (k / max(L, 1e-4)), 1.0); }`,
      { tK: { value: null }, esik: { value: 1.05 } });

    this.mGauss = mat(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tK; uniform vec2 yon;
      void main(){ vec3 c = texture2D(tK, vUv).rgb * 0.2270270270;
        c += (texture2D(tK, vUv + yon * 1.3846153846).rgb + texture2D(tK, vUv - yon * 1.3846153846).rgb) * 0.3162162162;
        c += (texture2D(tK, vUv + yon * 3.2307692308).rgb + texture2D(tK, vUv - yon * 3.2307692308).rgb) * 0.0702702703;
        gl_FragColor = vec4(c, 1.0); }`,
      { tK: { value: null }, yon: { value: new THREE.Vector2() } });

    this.mSon = mat(/* glsl */ `
      varying vec2 vUv; uniform sampler2D tSahne, tDerinlik, tBulanik, tBloom, tUi;
      uniform float dofVar, bloomGuc, pozlama, beyaz, kontrast, doygunluk, vinyet, gren, grenTohum, altKarart, uiVar, ustSol;
      uniform vec3 golgeTon, isikTon, ustRenk; ${ORTAK}
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
      void main(){
        vec3 c = texture2D(tSahne, vUv).rgb;
        if (dofVar > 0.5) { float z = linZ(texture2D(tDerinlik, vUv).x); float coc = cocHesap(z, vUv);
          c = mix(c, texture2D(tBulanik, vUv).rgb, smoothstep(0.015, 0.20, coc)); }
        c += texture2D(tBloom, vUv).rgb * bloomGuc;
        vec2 d = vUv - 0.5; d.x *= 0.62;
        c *= pozlama * (1.0 - vinyet * smoothstep(0.18, 0.78, length(d)));
        float L = dot(c, vec3(0.2126, 0.7152, 0.0722));
        float Lt = L * (1.0 + L / (beyaz * beyaz)) / (1.0 + L);
        c *= Lt / max(L, 1e-5);
        c = mix(c, vec3(Lt), smoothstep(0.82, 1.25, max(c.r, max(c.g, c.b))) * 0.6);
        c = srgb(clamp(c, 0.0, 1.0));
        float g = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(g), c, doygunluk);
        c = mix(c, c * c * (3.0 - 2.0 * c), kontrast);
        c += golgeTon * (1.0 - g) * (1.0 - g) + isikTon * g * g;
        c += (h21(gl_FragCoord.xy + grenTohum) - 0.5) * gren * (0.4 + 0.6 * (1.0 - g));
        c *= 1.0 - altKarart;
        if (uiVar > 0.5) { vec4 u = texture2D(tUi, vUv); c = u.rgb + c * (1.0 - u.a); }
        c = mix(c, ustRenk, ustSol);
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
      }`,
      {
        tSahne: { value: this.rtSahne.texture }, tDerinlik: { value: this.rtSahne.depthTexture }, tBulanik: { value: this.rtYA.texture },
        tBloom: { value: this.rtBA.texture }, tUi: { value: null }, dofVar: { value: 0 }, bloomGuc: { value: 0.5 }, pozlama: { value: 1 },
        beyaz: { value: 3.2 }, kontrast: { value: 0.22 }, doygunluk: { value: 1.08 }, vinyet: { value: 0.3 }, gren: { value: 0.035 },
        grenTohum: { value: 0 }, altKarart: { value: 0 }, uiVar: { value: 0 }, ustSol: { value: 0 }, ustRenk: { value: new THREE.Color(0x080808) },
        golgeTon: { value: new THREE.Vector3(-0.004, 0.002, 0.012) }, isikTon: { value: new THREE.Vector3(0.012, 0.004, -0.012) }, ...dof,
      });

    this.mKopya = mat('varying vec2 vUv; uniform sampler2D tK; void main(){ gl_FragColor = vec4(texture2D(tK, vUv).rgb, 1.0); }', { tK: { value: this.rtSon.texture } });

    // BT.709, sınırlı aralık (16–235). Renk örnekleri solda eş konumlu ([1 2 1] yatay süzgeç, iki satır ortalaması).
    this.mY = mat(/* glsl */ `
      uniform sampler2D tK; uniform int yuk;
      void main(){ ivec2 p = ivec2(gl_FragCoord.xy); int sy = yuk - 1 - p.y; vec4 o;
        for (int i = 0; i < 4; i++) { vec3 c = texelFetch(tK, ivec2(p.x * 4 + i, sy), 0).rgb; o[i] = (16.0 + 219.0 * dot(c, vec3(0.2126, 0.7152, 0.0722))) / 255.0; }
        gl_FragColor = o; }`, { tK: { value: this.rtSon.texture }, yuk: { value: H } });
    this.mUV = mat(/* glsl */ `
      uniform sampler2D tK; uniform int yuk, gen;
      void main(){ ivec2 p = ivec2(gl_FragCoord.xy); bool v = p.y >= yuk / 2; int cy = v ? p.y - yuk / 2 : p.y; int sy0 = yuk - 1 - cy * 2; vec4 o;
        for (int i = 0; i < 4; i++) { int sx = (p.x * 4 + i) * 2; vec3 c = vec3(0.0);
          for (int r = 0; r < 2; r++) { int yy = sy0 - r;
            c += texelFetch(tK, ivec2(max(sx - 1, 0), yy), 0).rgb + 2.0 * texelFetch(tK, ivec2(sx, yy), 0).rgb + texelFetch(tK, ivec2(min(sx + 1, gen - 1), yy), 0).rgb; }
          c /= 8.0; float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
          o[i] = (128.0 + 224.0 * (v ? (c.r - y) / 1.5748 : (c.b - y) / 1.8556)) / 255.0; }
        gl_FragColor = o; }`, { tK: { value: this.rtSon.texture }, yuk: { value: H }, gen: { value: W } });

    // hareket bulanıklığı: bir karenin alt kareleri burada ortalanır
    this.rtBirikim = rt(W, H);
    this.mBirik = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'varying vec2 vUv; uniform sampler2D tK; uniform float agirlik; void main(){ gl_FragColor = vec4(texture2D(tK, vUv).rgb, agirlik); }',
      uniforms: { tK: { value: this.rtSon.texture }, agirlik: { value: 1 } }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation });
    this.mBirikSon = mat(`varying vec2 vUv; uniform sampler2D tK, tUi; uniform float uiVar, ustSol; uniform vec3 ustRenk;
      void main(){ vec3 c = texture2D(tK, vUv).rgb;
        if (uiVar > 0.5) { vec4 u = texture2D(tUi, vUv); c = u.rgb + c * (1.0 - u.a); }
        c = mix(c, ustRenk, ustSol);
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0); }`,
      { tK: { value: this.rtBirikim.texture }, tUi: { value: null }, uiVar: { value: 0 }, ustSol: { value: 0 }, ustRenk: { value: new THREE.Color(0x080808) } });

    this.bosSahne = new THREE.Scene();
    this.dortgen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mSon);
    this.dortgen.frustumCulled = false;
    this.ps = new THREE.Scene(); this.ps.add(this.dortgen);
    this.pk = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.olcek = olcek;
  }

  _gecir(m, hedef) {
    const r = this.r;
    this.dortgen.material = m;
    r.setRenderTarget(hedef);
    r.setScissorTest(false);
    if (hedef) r.setViewport(0, 0, hedef.width, hedef.height); else r.setViewport(0, 0, this.W, this.H);
    r.render(this.ps, this.pk);
  }

  /**
   * gorunumler: [{ sahne, kamera, alan: [x0, y0, x1, y1] (0..1, sol-alt köken), arka: renk, odak: [uzaklık, açıklık, pay, sabit] }]
   * ayar: { ui: CanvasTexture|null, pozlama, bloom, vinyet, gren, grenTohum, altKarart, ustSol, ustRenk, bolX, kontrast, doygunluk }
   */
  ciz(gorunumler, ayar = {}) {
    const r = this.r, { W, H } = this;
    // Görünüm alanı hedefin kendi viewport/scissor değerleriyle verilir: gölge haritaları çizildikten sonra
    // three.js hedefe dönerken bu değerleri yeniden uygular (renderer.setViewport ile verilenler silinir).
    const rtS = this.rtSahne;
    rtS.viewport.set(0, 0, W, H); rtS.scissor.set(0, 0, W, H); rtS.scissorTest = false;
    r.setRenderTarget(rtS); r.setClearColor(0x000000, 1); r.clear();
    let dofVar = false;
    gorunumler.forEach((g, i) => {
      const a = g.alan || [0, 0, 1, 1];
      const x = Math.round(a[0] * W), y = Math.round(a[1] * H), w = Math.round((a[2] - a[0]) * W), h = Math.round((a[3] - a[1]) * H);
      rtS.viewport.set(x, y, w, h); rtS.scissor.set(x, y, w, h); rtS.scissorTest = true; r.setRenderTarget(rtS);
      r.setClearColor(g.arka ?? 0x000000, 1); r.clear();
      g.kamera.aspect = w / h; g.kamera.near = 0.1; g.kamera.far = 80; g.kamera.updateProjectionMatrix();
      r.render(g.sahne, g.kamera);
      const o = g.odak || [3, 0, 0, 0];
      (i === 0 ? this.dof.odakA : this.dof.odakB).value.set(o[0], o[1], o[2] ?? 0, o[3] ?? 0);
      if (o[1] > 0 || (o[3] ?? 0) > 0) dofVar = true;
    });
    if (gorunumler.length === 1) this.dof.odakB.value.copy(this.dof.odakA.value);
    this.dof.bolX.value = ayar.bolX ?? 2;
    rtS.viewport.set(0, 0, W, H); rtS.scissor.set(0, 0, W, H); rtS.scissorTest = false;
    // Çok örnekli hedefin çözümlenmesi (blit) kırpma dikdörtgenine uyar: görünümler kareyi tam kaplamıyorsa dışarıda
    // kalan bölge çözümlenmiş dokuda bir önceki çizimden kalır ve parlama / alan derinliği bulanıklığıyla içeri sızar
    // (kare, kendinden önce ne çizildiğine bağlı olur). Kırpma kapalıyken boş bir çizimle hedefin tamamını çözümle.
    const kaplama = gorunumler.reduce((t, g) => { const a = g.alan || [0, 0, 1, 1]; return t + (a[2] - a[0]) * (a[3] - a[1]); }, 0);
    if (kaplama < 0.9999) { const oto = r.autoClear; r.autoClear = false; r.setRenderTarget(rtS); r.render(this.bosSahne, this.pk); r.autoClear = oto; }

    // yarı çözünürlük: renk + bulanıklık çapı
    this._gecir(this.mOn, this.rtYA);
    // parlama (çeyrek çözünürlük)
    const bloom = ayar.bloom ?? 0.45;
    if (bloom > 0) {
      this.mParlak.uniforms.tK.value = this.rtYA.texture; this._gecir(this.mParlak, this.rtBA);
      const qx = 1 / this.rtBA.width, qy = 1 / this.rtBA.height;
      for (const s of [1, 2.2, 4.2]) {
        this.mGauss.uniforms.tK.value = this.rtBA.texture; this.mGauss.uniforms.yon.value.set(qx * s, 0); this._gecir(this.mGauss, this.rtBB);
        this.mGauss.uniforms.tK.value = this.rtBB.texture; this.mGauss.uniforms.yon.value.set(0, qy * s); this._gecir(this.mGauss, this.rtBA);
      }
    }
    if (dofVar) {
      this.mDisk.uniforms.tK.value = this.rtYA.texture; this._gecir(this.mDisk, this.rtYB);
      this.mYumusat.uniforms.tK.value = this.rtYB.texture; this._gecir(this.mYumusat, this.rtYA);
    }
    const u = this.mSon.uniforms;
    u.dofVar.value = dofVar ? 1 : 0; u.bloomGuc.value = bloom; u.pozlama.value = ayar.pozlama ?? 1; u.vinyet.value = ayar.vinyet ?? 0.3;
    u.gren.value = ayar.gren ?? 0.035; u.grenTohum.value = ayar.grenTohum ?? 0; u.altKarart.value = ayar.altKarart ?? 0;
    u.ustSol.value = ayar.ustSol ?? 0; if (ayar.ustRenk != null) u.ustRenk.value.set(ayar.ustRenk);
    u.kontrast.value = ayar.kontrast ?? 0.22; u.doygunluk.value = ayar.doygunluk ?? 1.08;
    u.tUi.value = ayar.ui || null; u.uiVar.value = ayar.ui ? 1 : 0;
    this._gecir(this.mSon, this.rtSon);
  }

  /** i. alt kareyi (0'dan) ortalamaya katar. */
  biriktir(i) { this.mBirik.uniforms.agirlik.value = 1 / (i + 1); this._gecir(this.mBirik, this.rtBirikim); }
  /** Ortalamayı son görüntü olarak yazar; verilirse grafik katmanını (ui) ve üst solmayı ortalamanın üstüne net basar. */
  birikimiYaz(o = {}) {
    const u = this.mBirikSon.uniforms;
    u.tUi.value = o.ui || null; u.uiVar.value = o.ui ? 1 : 0; u.ustSol.value = o.ustSol ?? 0; if (o.ustRenk != null) u.ustRenk.value.set(o.ustRenk);
    this._gecir(this.mBirikSon, this.rtSon);
  }

  /** Son görüntüyü tuvale kopyalar (önizleme). */
  goster() { this._gecir(this.mKopya, null); }

  /** Son görüntüyü I420 düzlemleri olarak okur: [Y (W×H), U ve V (her biri W/2 × H/2)]. */
  oku() {
    const { W, H } = this;
    this._gecir(this.mY, this.rtY); this._gecir(this.mUV, this.rtUV);
    this.r.readRenderTargetPixels(this.rtY, 0, 0, W >> 2, H, this.bufY);
    this.r.readRenderTargetPixels(this.rtUV, 0, 0, W >> 3, H, this.bufUV);
    return [this.bufY, this.bufUV];
  }
}
