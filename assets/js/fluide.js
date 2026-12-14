/* Fonds WebGL fluides du portfolio (paramètres d'affichage → « Fond animé »).
   Moteur : la simulation de fluide de nimbra.me (chunk Next.js « AuroraCanvas », relevé le 14/12/2026), réécrite en WebGL brut
   (sans three.js) : vitesse → rotationnel (confinement de vorticité) → divergence → pression (Jacobi) → soustraction du gradient
   → advection, plus un champ de déplacement relaxé (grille 512 px) qui sert à tordre le dessin final. La souris injecte de la
   vitesse (« splats ») sur les fonds fluides, des remous aléatoires l'entretiennent.
   Rendu haute définition au devicePixelRatio natif (jusqu’à 2×) avec tramage triangulaire IGN (zéro bandes de couleur).
   Trois rendus : « fumee » (halos de nimbra.me tordus par le fluide, suit la souris), « rubans » (rubans lumineux à axe diagonal
   fixe, ondulation lente et douce sans bascule à la souris), « caustiques » (prisme / lumière d'eau courbée par le fluide).
   Repli propre : sans WebGL, sans texture flottante ou si le contexte est perdu, configurer() renvoie false et themes.js
   retombe sur les fonds dessinés en 2D (fond-worker.js). Rien ne tourne si les animations sont coupées ou onglet masqué. */
(function () {
  'use strict';

  var EFFETS = ['fumee', 'rubans', 'caustiques'];
  var EFFETS_FLUIDES = { fumee: true, caustiques: true }; // rubans reste purement ambiant, sans interaction souris ni fluide

  // ------------------------------------------------------------------------
  // Shaders (GLSL ES 1.00 : valable en WebGL 1 et 2)
  // ------------------------------------------------------------------------
  var VS = 'attribute vec2 aPos;varying vec2 vUv,vL,vR,vT,vB;uniform vec2 texel;' +
    'void main(){vUv=aPos*0.5+0.5;vL=vUv-vec2(texel.x,0.0);vR=vUv+vec2(texel.x,0.0);vT=vUv+vec2(0.0,texel.y);vB=vUv-vec2(0.0,texel.y);gl_Position=vec4(aPos,0.0,1.0);}';

  var FS_HEAD = 'precision highp float;varying vec2 vUv,vL,vR,vT,vB;uniform vec2 texel;';

  var FS = {
    splat: FS_HEAD + 'uniform sampler2D target;uniform vec2 point;uniform vec3 value;uniform float radius;uniform float aspect;' +
      'void main(){vec2 p=vUv-point;p.x*=aspect;vec3 s=exp(-dot(p,p)/radius)*value;gl_FragColor=vec4(texture2D(target,vUv).xyz+s,1.0);}',
    advect: FS_HEAD + 'uniform sampler2D velocity;uniform sampler2D source;uniform float dt;uniform float dissipation;' +
      'void main(){vec2 c=vUv-dt*texture2D(velocity,vUv).xy*texel;gl_FragColor=vec4(texture2D(source,c).xyz/(1.0+dissipation*dt),1.0);}',
    curl: FS_HEAD + 'uniform sampler2D velocity;' +
      'void main(){float L=texture2D(velocity,vL).y;float R=texture2D(velocity,vR).y;float T=texture2D(velocity,vT).x;float B=texture2D(velocity,vB).x;' +
      'gl_FragColor=vec4(0.5*(R-L-T+B),0.0,0.0,1.0);}',
    vorticity: FS_HEAD + 'uniform sampler2D velocity;uniform sampler2D curl;uniform float strength;uniform float dt;' +
      'void main(){float L=texture2D(curl,vL).x;float R=texture2D(curl,vR).x;float T=texture2D(curl,vT).x;float B=texture2D(curl,vB).x;float C=texture2D(curl,vUv).x;' +
      'vec2 f=0.5*vec2(abs(T)-abs(B),abs(R)-abs(L));f/=length(f)+0.0001;f*=strength*C;f.y*=-1.0;' +
      'vec2 v=texture2D(velocity,vUv).xy+f*dt;gl_FragColor=vec4(clamp(v,-1000.0,1000.0),0.0,1.0);}',
    divergence: FS_HEAD + 'uniform sampler2D velocity;' +
      'void main(){float L=texture2D(velocity,vL).x;float R=texture2D(velocity,vR).x;float T=texture2D(velocity,vT).y;float B=texture2D(velocity,vB).y;vec2 C=texture2D(velocity,vUv).xy;' +
      'if(vL.x<0.0)L=-C.x;if(vR.x>1.0)R=-C.x;if(vT.y>1.0)T=-C.y;if(vB.y<0.0)B=-C.y;gl_FragColor=vec4(0.5*(R-L+T-B),0.0,0.0,1.0);}',
    pressure: FS_HEAD + 'uniform sampler2D pressure;uniform sampler2D divergence;' +
      'void main(){float L=texture2D(pressure,vL).x;float R=texture2D(pressure,vR).x;float T=texture2D(pressure,vT).x;float B=texture2D(pressure,vB).x;' +
      'float d=texture2D(divergence,vUv).x;gl_FragColor=vec4((L+R+B+T-d)*0.25,0.0,0.0,1.0);}',
    gradient: FS_HEAD + 'uniform sampler2D pressure;uniform sampler2D velocity;' +
      'void main(){float L=texture2D(pressure,vL).x;float R=texture2D(pressure,vR).x;float T=texture2D(pressure,vT).x;float B=texture2D(pressure,vB).x;' +
      'gl_FragColor=vec4(texture2D(velocity,vUv).xy-vec2(R-L,T-B),0.0,1.0);}',
    scale: FS_HEAD + 'uniform sampler2D source;uniform float factor;void main(){gl_FragColor=vec4(texture2D(source,vUv).xyz*factor,1.0);}',
    // Déplacement : porté par le fluide, relâché peu à peu, jamais au-delà d'un cinquième de l'écran (comme nimbra.me)
    displace: FS_HEAD + 'uniform sampler2D velocity;uniform sampler2D displacement;uniform float dt;uniform float relax;' +
      'void main(){vec2 v=texture2D(velocity,vUv).xy;vec2 c=vUv-dt*v*texel;vec2 d=texture2D(displacement,c).xy/(1.0+relax*dt);d+=v*dt*texel;' +
      'float n=length(d);if(n>0.2)d*=0.2/n;gl_FragColor=vec4(d,0.0,1.0);}'
  };

  // Entête commun des rendus finaux : échantillonnage bicubique du champ (B-spline, 4 lectures bilinéaires) + tramage triangulaire IGN
  var FINAL_HEAD = 'precision highp float;' +
    'uniform float uTime;uniform float uMotion;uniform vec2 uSize;uniform vec2 uRes;uniform float uDark;' +
    'uniform vec3 uBg;uniform vec3 uC[4];uniform float uOp[4];' +
    'uniform sampler2D uDisp;uniform vec2 uDispTexel;uniform sampler2D uVel;' +
    'vec4 bspline(float v){vec4 n=vec4(1.0,2.0,3.0,4.0)-v;vec4 s=n*n*n;float x=s.x;float y=s.y-4.0*s.x;float z=s.z-4.0*s.y+6.0*s.x;return vec4(x,y,z,6.0-x-y-z)/6.0;}' +
    'vec4 sampleSmooth(sampler2D tex,vec2 uv,vec2 texel){vec2 size=1.0/texel;uv=uv*size-0.5;vec2 f=fract(uv);uv-=f;vec4 xc=bspline(f.x);vec4 yc=bspline(f.y);' +
    'vec4 c=uv.xxyy+vec2(-0.5,1.5).xyxy;vec4 s=vec4(xc.xz+xc.yw,yc.xz+yc.yw);vec4 o=(c+vec4(xc.yw,yc.yw)/s)*texel.xxyy;' +
    'vec4 s0=texture2D(tex,o.xz);vec4 s1=texture2D(tex,o.yz);vec4 s2=texture2D(tex,o.xw);vec4 s3=texture2D(tex,o.yw);' +
    'float sx=s.x/(s.x+s.y);float sy=s.z/(s.z+s.w);return mix(mix(s3,s2,sx),mix(s1,s0,sx),sy);}' +
    'float th(float x){x=clamp(x,-10.0,10.0);float e=exp(2.0*x);return (e-1.0)/(e+1.0);}' +
    'float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}' +
    'float noise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);}' +
    'float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.03+vec2(17.1,9.3);a*=0.5;}return v;}' +
    'float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715))));}' +
    'float dither(){float a=ign(gl_FragCoord.xy);float b=ign(gl_FragCoord.xy+vec2(5.588238,5.588238));return (a+b-1.0)/255.0;}';

  var FINAL = {
    // Halos flous de nimbra.me (aurora-dark.svg), tordus par le déplacement du fluide + ciel étoilé en sombre
    fumee: FINAL_HEAD +
      'uniform vec4 uShape[4];uniform float uBlur[4];' +
      'void main(){' +
      'vec2 duv=gl_FragCoord.xy/uRes;vec2 css=vec2(duv.x,1.0-duv.y)*uSize;vec2 p=vec2(css.x-uSize.x*0.5,css.y);float t=uTime;' +
      'vec2 disp=sampleSmooth(uDisp,duv,uDispTexel).xy;' +
      'vec2 carried=vec2(-disp.x*uSize.x,disp.y*uSize.y);p+=carried;float lift=min(length(carried)/240.0,1.0);' +
      'vec2 warp=vec2(sin(p.y*0.0042+t*0.35)+0.5*sin(p.y*0.009-t*0.27+1.3),cos(p.x*0.0038-t*0.31)+0.5*cos(p.x*0.0081+t*0.23+2.1))*46.0*uMotion;p+=warp;' +
      'vec3 col=vec3(0.0);float alpha=0.0;' +
      'for(int i=0;i<4;i++){vec4 s=uShape[i];float fi=float(i);' +
      'vec2 drift=vec2(sin(t*(0.26+fi*0.047)+fi*1.7)+0.35*sin(t*(0.61+fi*0.09)+fi),cos(t*(0.21+fi*0.041)+fi*2.3)+0.35*cos(t*(0.53+fi*0.07)+fi*0.5))*vec2(s.z,s.w)*0.22*uMotion;' +
      'float breathe=1.0+0.1*uMotion*sin(t*(0.37+fi*0.06)+fi);vec2 radii=vec2(s.z,s.w)*breathe;vec2 d=(p-(s.xy+drift))/radii;float k=length(d);' +
      'float edge=(k-1.0)*sqrt(radii.x*radii.y);float cover=0.5-0.5*th(1.2025*edge/(uBlur[i]*1.41421356));' +
      'float a=cover*uOp[i];col=uC[i]*a+col*(1.0-a);alpha=a+alpha*(1.0-a);}' +
      'float boost=1.0+0.24*lift;' +
      // Étoiles (thèmes sombres) : une par case de 90 px, scintillement lent, masquées par les halos
      'vec3 sky=uBg;if(uDark>0.5){vec2 g=floor(css/90.0);vec2 f=fract(css/90.0);float h=hash(g);vec2 pos=vec2(hash(g+3.1),hash(g+7.7));' +
      'float d2=length((f-pos)*90.0);float on=step(0.72,h);float tw=0.55+0.45*sin(t*(0.6+h*1.4)*uMotion+h*40.0);sky+=vec3(0.85,0.9,1.0)*on*tw*smoothstep(1.25,0.2,d2)*0.55;}' +
      'vec3 rgb=sky*(1.0-min(alpha*boost,1.0))+col*boost+dither();' +
      'gl_FragColor=vec4(max(rgb,0.0),1.0);}',

    // Rubans : sept rubans lumineux à axe diagonal fixe, ondulation lente et douce sans bascule ni mouvement de cadre
    rubans: FINAL_HEAD +
      'void main(){vec2 uv=gl_FragCoord.xy/uRes;float asp=uSize.x/uSize.y;float t=uTime*uMotion*0.16;' +
      'vec2 q=(uv-0.5)*vec2(asp,1.0);float ca=0.92866;float sa=-0.37092;q=mat2(ca,-sa,sa,ca)*q;' +
      'float px=1.5/min(uRes.x,uRes.y);' +
      'vec3 acc=vec3(0.0);float w=0.0;' +
      'for(int i=0;i<7;i++){float fi=float(i);' +
      'float y0=(fi-3.0)*0.175;' +
      'float y=y0+0.075*sin(q.x*(1.35+0.16*fi)+t*(0.75+0.09*fi)+fi*0.95)+0.022*sin(q.x*2.4+t*0.45+fi*2.1);' +
      'float wd=0.008+0.011*(0.5+0.5*sin(q.x*1.6+t*0.45+fi*1.3));' +
      'float d=abs(q.y-y);' +
      'float core=smoothstep(wd+px,max(wd*0.28-px,0.0),d);float halo=exp(-d*d/(wd*wd*72.0))*0.42;' +
      'float pulse=0.78+0.22*sin(q.x*1.5-t*0.6+fi*1.7);' +
      'float blend=0.5+0.5*sin(fi*1.05+q.x*0.85+t*0.18);' +
      'vec3 c=mix(uC[0],uC[1],blend);c=mix(c,uC[3],0.25*step(5.5,fi));' +
      'float I=(core*0.92+halo)*pulse;acc+=c*I;w+=I;}' +
      'vec3 rgb=mix(uBg,acc/max(w,0.001),clamp(w*uOp[0]*1.45,0.0,0.85))+dither();' +
      'gl_FragColor=vec4(max(rgb,0.0),1.0);}',

    // Caustiques / prisme : lumière d'eau haute définition, courbée par le fluide
    caustiques: FINAL_HEAD +
      'void main(){vec2 uv=gl_FragCoord.xy/uRes;float asp=uSize.x/uSize.y;' +
      'vec4 dd=sampleSmooth(uDisp,uv,uDispTexel);vec2 q=uv*vec2(asp,1.0)*1.1+dd.xy*vec2(asp,1.0)*1.25;vec2 p=mod(q*6.28318,6.28318)-250.0;' +
      'float t=uTime*0.24*uMotion+23.0;vec2 i=p;float c=1.0;float inten=0.005;' +
      'for(int n=0;n<5;n++){float tt=t*(1.0-3.5/float(n+1));i=p+vec2(cos(tt-i.x)+sin(tt+i.y),sin(tt-i.y)+cos(tt+i.x));' +
      'c+=1.0/length(vec2(p.x/(sin(i.x+tt)/inten),p.y/(cos(i.y+tt)/inten)));}' +
      'c/=5.0;c=1.17-pow(c,1.4);float v=clamp(pow(abs(c),8.0),0.0,1.0);' +
      'float zone=0.5+0.5*sin(uv.x*2.1+uv.y*1.7+uTime*0.06*uMotion);vec3 tint=mix(uC[0],uC[1],zone);tint=mix(tint,uC[2],0.25*fbm(q*1.6+uTime*0.025*uMotion));' +
      'vec3 base=mix(uBg,tint,0.10*uOp[0]*1.6);' +
      'vec3 rgb=mix(base,tint,clamp(v*uOp[0]*1.5,0.0,0.72))+dither();' +
      'gl_FragColor=vec4(max(rgb,0.0),1.0);}'
  };

  // ------------------------------------------------------------------------
  // État
  // ------------------------------------------------------------------------
  var canvas = null;
  var gl = null;
  var version = 0;          // 1 ou 2 (WebGL)
  var essaye = false;       // contexte déjà tenté
  var pret = false;
  var perdu = false;
  var progs = {};
  var progFinal = {};
  var quad = null;
  var T = null;             // textures de la simulation
  var gridW = 0, gridH = 0, aspectGrille = 0;
  var maxViewportDim = 4096;
  var cfg = { effet: null, bg: '#14171B', couleurs: ['#6B4DFF', '#FF4FA0', '#FFA94D', '#3FA9FF'], opacites: [0.55, 0.42, 0.28, 0.26], sombre: true, anime: true, visible: true, mouvement: 1 };
  var effetPrecedent = null;
  var raf = null;
  var dernier = 0;
  var temps = 0;
  var prochainRemous = 1.5;
  var ratio = 1;
  var tailleCssL = 0, tailleCssH = 0;
  var pointeur = null;
  var splats = [];
  var images = 0;
  var lentes = 0;
  var cibleRatio = 1;
  var ecouteursPoses = false;

  function mq(q) { return window.matchMedia ? window.matchMedia(q).matches : false; }
  function peutAnimer() { return cfg.anime && cfg.visible && !mq('(prefers-reduced-motion: reduce)'); }

  function hexRgb(h) {
    var c = String(h || '#000').replace('#', '');
    if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
    var n = parseInt(c, 16) || 0;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  // ------------------------------------------------------------------------
  // Contexte WebGL et programmes
  // ------------------------------------------------------------------------
  function compiler(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      var msg = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('shader : ' + msg);
    }
    return s;
  }

  function creerProgramme(fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compiler(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compiler(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('programme : ' + gl.getProgramInfoLog(p));
    var u = {};
    var n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) {
      var info = gl.getActiveUniform(p, i);
      var nom = info.name.replace(/\[0\]$/, '');
      u[nom] = gl.getUniformLocation(p, info.name);
    }
    return { p: p, u: u };
  }

  function ouvrirContexte() {
    essaye = true;
    canvas = document.getElementById('fond-fluide');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'fond-fluide';
      canvas.setAttribute('aria-hidden', 'true');
      var ref = document.getElementById('fond-theme');
      if (ref && ref.parentNode) ref.parentNode.insertBefore(canvas, ref.nextSibling);
      else document.body.insertBefore(canvas, document.body.firstChild);
    }
    var opts = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: 'default', failIfMajorPerformanceCaveat: false };
    var ext = null;
    gl = canvas.getContext('webgl2', opts);
    if (gl) {
      version = 2;
      ext = {
        cb: gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'),
        type: gl.HALF_FLOAT, interne: gl.RGBA16F
      };
      if (!ext.cb) { gl = null; }
    }
    if (!gl) {
      // Contexte déjà pris en WebGL 2 sur ce canvas : on en refait un neuf
      if (version === 2) {
        var neuf = canvas.cloneNode(false);
        canvas.parentNode.replaceChild(neuf, canvas);
        canvas = neuf;
      }
      gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
      if (!gl) return false;
      version = 1;
      var h = gl.getExtension('OES_texture_half_float');
      var cb = gl.getExtension('EXT_color_buffer_half_float');
      var lin = gl.getExtension('OES_texture_half_float_linear');
      if (!h || !cb || !lin) return false;
      ext = { type: h.HALF_FLOAT_OES, interne: gl.RGBA };
    }
    formatTex = ext;
    var maxVp = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    var maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
    maxViewportDim = Math.min(4096, maxTex, maxVp ? Math.min(maxVp[0], maxVp[1]) : 4096);
    try {
      quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      for (var k in FS) progs[k] = creerProgramme(FS[k]);
      EFFETS.forEach(function (e) { progFinal[e] = creerProgramme(FINAL[e]); });
      creerSimulation(1.6);
      if (!simulationComplete()) return false;
    } catch (err) {
      console.warn('Fond fluide WebGL indisponible, repli sur le fond 2D :', err && err.message ? err.message : err);
      return false;
    }
    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      perdu = true;
      arreter();
      document.dispatchEvent(new CustomEvent('portfolio-fluide-perdu'));
    });
    return true;
  }
  var formatTex = null;

  // ------------------------------------------------------------------------
  // Textures et simulation
  // ------------------------------------------------------------------------
  function creerCible(w, h) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, formatTex.interne, w, h, 0, gl.RGBA, formatTex.type, null);
    var fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex: tex, fbo: fbo, w: w, h: h };
  }

  function creerDouble(w, h) {
    var d = { read: creerCible(w, h), write: creerCible(w, h) };
    d.swap = function () { var t = d.read; d.read = d.write; d.write = t; };
    return d;
  }

  function libererCible(c) {
    gl.deleteTexture(c.tex);
    gl.deleteFramebuffer(c.fbo);
  }

  function libererSimulation() {
    if (!T) return;
    [T.vel.read, T.vel.write, T.pres.read, T.pres.write, T.dep.read, T.dep.write, T.div, T.curl].forEach(libererCible);
    T = null;
  }

  function creerSimulation(aspect) {
    libererSimulation();
    aspectGrille = aspect;
    gridH = 512;
    gridW = Math.max(16, Math.round(gridH * aspect));
    T = {
      vel: creerDouble(gridW, gridH), pres: creerDouble(gridW, gridH), dep: creerDouble(gridW, gridH),
      div: creerCible(gridW, gridH), curl: creerCible(gridW, gridH)
    };
  }

  function simulationComplete() {
    var etat = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    return etat === gl.FRAMEBUFFER_COMPLETE && gl.getError() === gl.NO_ERROR;
  }

  function utiliser(prog, cible) {
    gl.useProgram(prog.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, cible ? cible.fbo : null);
    gl.viewport(0, 0, cible ? cible.w : canvas.width, cible ? cible.h : canvas.height);
    if (prog.u.texel) gl.uniform2f(prog.u.texel, 1 / gridW, 1 / gridH);
  }
  var unite = 0;
  function tex(prog, nom, t) {
    if (prog.u[nom] === undefined) return;
    gl.activeTexture(gl.TEXTURE0 + unite);
    gl.bindTexture(gl.TEXTURE_2D, t.tex || t);
    gl.uniform1i(prog.u[nom], unite);
    unite++;
  }
  function dessiner() { unite = 0; gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }

  function etape(dt) {
    var P = progs, c;
    // 1. Injections de la souris et des remous
    for (var i = 0; i < splats.length; i++) {
      var s = splats[i];
      c = P.splat; utiliser(c, T.vel.write); unite = 0;
      tex(c, 'target', T.vel.read);
      gl.uniform2f(c.u.point, s.x, s.y); gl.uniform3f(c.u.value, s.dx * gridW, s.dy * gridH, 0); gl.uniform1f(c.u.radius, s.r); gl.uniform1f(c.u.aspect, aspectGrille);
      dessiner(); T.vel.swap();
    }
    splats.length = 0;
    // 2. Rotationnel, confinement de vorticité
    c = P.curl; utiliser(c, T.curl); unite = 0; tex(c, 'velocity', T.vel.read); dessiner();
    c = P.vorticity; utiliser(c, T.vel.write); unite = 0; tex(c, 'velocity', T.vel.read); tex(c, 'curl', T.curl);
    gl.uniform1f(c.u.strength, 24); gl.uniform1f(c.u.dt, dt); dessiner(); T.vel.swap();
    // 3. Divergence, pression, projection
    c = P.divergence; utiliser(c, T.div); unite = 0; tex(c, 'velocity', T.vel.read); dessiner();
    c = P.scale; utiliser(c, T.pres.write); unite = 0; tex(c, 'source', T.pres.read); gl.uniform1f(c.u.factor, 0.8); dessiner(); T.pres.swap();
    c = P.pressure;
    for (var k = 0; k < 24; k++) {
      utiliser(c, T.pres.write); unite = 0; tex(c, 'pressure', T.pres.read); tex(c, 'divergence', T.div); dessiner(); T.pres.swap();
    }
    c = P.gradient; utiliser(c, T.vel.write); unite = 0; tex(c, 'pressure', T.pres.read); tex(c, 'velocity', T.vel.read); dessiner(); T.vel.swap();
    // 4. Advection de la vitesse et du déplacement
    c = P.advect; utiliser(c, T.vel.write); unite = 0; tex(c, 'velocity', T.vel.read); tex(c, 'source', T.vel.read);
    gl.uniform1f(c.u.dt, dt); gl.uniform1f(c.u.dissipation, 0.85); dessiner(); T.vel.swap();
    c = P.displace; utiliser(c, T.dep.write); unite = 0; tex(c, 'velocity', T.vel.read); tex(c, 'displacement', T.dep.read);
    gl.uniform1f(c.u.dt, dt); gl.uniform1f(c.u.relax, 0.9); dessiner(); T.dep.swap();
  }

  // ------------------------------------------------------------------------
  // Rendu final
  // ------------------------------------------------------------------------
  function halos() {
    // Mêmes halos que themes.js / fond-worker.js (aurora-dark.svg de nimbra.me) : x depuis le centre, y depuis le haut
    var s = Math.min(1, Math.max(0.55, tailleCssL / 1440));
    var def = [[-600, -80, 500, 380, 200], [630, 680, 410, 320, 170], [-80, 820, 340, 260, 150], [640, -150, 300, 210, 130]];
    var shape = [], blur = [];
    for (var i = 0; i < 4; i++) {
      shape.push(def[i][0] * s, def[i][1] * s, def[i][2] * s, def[i][3] * s);
      blur.push(def[i][4] * s);
    }
    return { shape: shape, blur: blur };
  }

  function rendre(mouvement) {
    var prog = progFinal[cfg.effet];
    if (!prog || !T) return;
    var c = prog;
    utiliser(c, null); unite = 0;
    var u = c.u;
    gl.uniform1f(u.uTime, 40 + temps);
    gl.uniform1f(u.uMotion, mouvement === 0 ? 0 : (peutAnimer() ? 1 : 0));
    gl.uniform2f(u.uSize, tailleCssL, tailleCssH);
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uDark, cfg.sombre ? 1 : 0);
    var bg = hexRgb(cfg.bg);
    gl.uniform3f(u.uBg, bg[0], bg[1], bg[2]);
    var cols = [];
    for (var i = 0; i < 4; i++) { var rgb = hexRgb(cfg.couleurs[i % cfg.couleurs.length]); cols.push(rgb[0], rgb[1], rgb[2]); }
    gl.uniform3fv(u.uC, new Float32Array(cols));
    gl.uniform1fv(u.uOp, new Float32Array(cfg.opacites));
    gl.uniform2f(u.uDispTexel, 1 / gridW, 1 / gridH);
    tex(c, 'uDisp', T.dep.read);
    tex(c, 'uVel', T.vel.read);
    if (cfg.effet === 'fumee') {
      var h = halos();
      gl.uniform4fv(u.uShape, new Float32Array(h.shape));
      gl.uniform1fv(u.uBlur, new Float32Array(h.blur));
    }
    dessiner();
    images++;
  }

  // ------------------------------------------------------------------------
  // Taille, souris, boucle
  // ------------------------------------------------------------------------
  function redimensionner(sansRendu) {
    if (!pret) return;
    var w = window.innerWidth, h = window.innerHeight;
    if (!w || !h) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    ratio = dpr * cibleRatio;
    var maxDim = maxViewportDim || 4096;
    var cw = Math.max(2, Math.min(maxDim, Math.round(w * ratio)));
    var ch = Math.max(2, Math.min(maxDim, Math.round(h * ratio)));
    tailleCssL = w; tailleCssH = h;
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    var a = w / h;
    if (Math.abs(a - aspectGrille) > 0.01) creerSimulation(a);
    if (!sansRendu && !raf) rendreStatique();
  }

  function rendreStatique() {
    if (!pret || !cfg.effet) return;
    // Une seule image fixe, sans mouvement ni souris (animations coupées, mouvement réduit, onglet masqué)
    splats.length = 0;
    rendre(0);
  }

  function surPointeur(e) {
    if (!pret || !peutAnimer() || !raf || !EFFETS_FLUIDES[cfg.effet]) return;
    var now = performance.now();
    var u = e.clientX / Math.max(1, window.innerWidth), v = 1 - e.clientY / Math.max(1, window.innerHeight);
    if (pointeur && now - pointeur.at < 100 && splats.length < 8) {
      var dt = Math.max((now - pointeur.at) / 1000, 0.008);
      var tx = Math.max(-2.2, Math.min(2.2, (u - pointeur.u) / dt));
      var ty = Math.max(-2.2, Math.min(2.2, (v - pointeur.v) / dt));
      splats.push({ x: u, y: v, dx: 0.55 * tx, dy: 0.55 * ty, r: 0.0035 });
    }
    pointeur = { u: u, v: v, at: now };
  }

  function remous() {
    var a = Math.random() * Math.PI * 2, f = 0.18 + 0.14 * Math.random();
    splats.push({ x: 0.15 + 0.7 * Math.random(), y: 0.2 + 0.6 * Math.random(), dx: Math.cos(a) * f, dy: Math.sin(a) * f, r: 0.02 });
  }

  function boucle(now) {
    raf = null;
    if (!pret || !peutAnimer() || !cfg.effet) return;
    var brut = (now - dernier) / 1000;
    var dt = Math.min(Math.max(brut, 0), 0.1);
    dernier = now;
    temps += dt;
    // Garde-fou de fluidité : uniquement si la cadence tombe réellement sous ~28 i/s (dt > 36 ms)
    // de façon soutenue (60 images consécutives, hors retour d'onglet), redimensionnement avant le dessin (zéro flash).
    if (brut > 0.036 && brut < 0.25) lentes++;
    else if (brut <= 0.033) lentes = Math.max(0, lentes - 2);
    if (lentes > 60 && cibleRatio > 0.65) {
      cibleRatio = Math.max(0.65, Math.round((cibleRatio - 0.15) * 100) / 100);
      lentes = 0;
      redimensionner(true);
    }
    if (EFFETS_FLUIDES[cfg.effet]) {
      if (temps > prochainRemous) { remous(); prochainRemous = temps + 1.8 + 2.4 * Math.random(); }
      etape(Math.max(dt, 1 / 240));
    }
    rendre();
    raf = requestAnimationFrame(boucle);
  }

  function demarrerBoucle() {
    if (raf || !pret || !cfg.effet) return;
    dernier = performance.now();
    raf = requestAnimationFrame(boucle);
  }
  function arreterBoucle() {
    if (raf) { cancelAnimationFrame(raf); raf = null; }
  }

  // ------------------------------------------------------------------------
  // API
  // ------------------------------------------------------------------------
  function arreter() {
    arreterBoucle();
    pret = false;
    if (canvas) canvas.style.display = 'none';
  }

  // Applique la configuration. Renvoie true si un fond WebGL tourne (ou affiche son image fixe), false sinon (→ repli 2D).
  function configurer(opts) {
    for (var k in opts) if (Object.prototype.hasOwnProperty.call(opts, k)) cfg[k] = opts[k];
    if (!cfg.effet || EFFETS.indexOf(cfg.effet) < 0 || perdu) { arreter(); return false; }
    if (typeof document === 'undefined' || !document.body) return false;
    if (!essaye && !ouvrirContexte()) { essaye = true; arreter(); disponibleFlag = false; return false; }
    if (!gl || !progFinal[cfg.effet]) { arreter(); return false; }
    disponibleFlag = true;
    if (cfg.effet !== effetPrecedent) {
      effetPrecedent = cfg.effet;
      cibleRatio = 1;
      lentes = 0;
      pointeur = null;
    }
    if (!ecouteursPoses) {
      ecouteursPoses = true;
      window.addEventListener('pointermove', surPointeur, { passive: true });
      var minut = null;
      window.addEventListener('resize', function () {
        if (minut) clearTimeout(minut);
        minut = setTimeout(function () { minut = null; redimensionner(); }, 120);
      }, { passive: true });
    }
    canvas.style.display = '';
    pret = true;
    redimensionner(true);
    if (peutAnimer()) { rendre(); demarrerBoucle(); }
    else { arreterBoucle(); rendreStatique(); }
    return true;
  }
  var disponibleFlag = null;

  window.PortfolioFluide = {
    effets: EFFETS,
    configurer: configurer,
    arreter: arreter,
    // Pour les contrôles : { actif, effet, webgl, boucle, images, largeur, hauteur, grille, ratio }
    etat: function () {
      return {
        actif: pret,
        effet: pret ? cfg.effet : null,
        webgl: gl ? 'webgl' + version : null,
        boucle: !!raf,
        images: images,
        largeur: canvas ? canvas.width : 0,
        hauteur: canvas ? canvas.height : 0,
        grille: gridH,
        ratio: ratio
      };
    }
  };
})();
