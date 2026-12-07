'use strict';
// CIEDE2000 + Machado CVD simulation used by colors.test.js.

function hex2rgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
function rgb2hex([r,g,b]) {
  return '#' + [r,g,b].map(x => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2,'0')).join('');
}
function srgbToLin(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function linToSrgb(c) {
  const x = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1/2.4) - 0.055;
  return Math.max(0, Math.min(255, x * 255));
}
function relLum(hex) {
  const [r,g,b] = hex2rgb(hex).map(srgbToLin);
  return 0.2126*r + 0.7152*g + 0.0722*b;
}
function contrast(a, b) {
  const L1 = relLum(a), L2 = relLum(b);
  const [hi, lo] = L1 > L2 ? [L1, L2] : [L2, L1];
  return (hi + 0.05) / (lo + 0.05);
}

// XYZ D65
function rgbToXyz(hex) {
  const [r,g,b] = hex2rgb(hex).map(srgbToLin);
  return {
    x: 100 * (r*0.4124564 + g*0.3575761 + b*0.1804375),
    y: 100 * (r*0.2126729 + g*0.7151522 + b*0.0721750),
    z: 100 * (r*0.0193339 + g*0.1191920 + b*0.9503041),
  };
}
function xyzToLab({x,y,z}) {
  const Xn=95.047, Yn=100, Zn=108.883;
  const f = t => t > 216/24389 ? Math.cbrt(t) : (24389/27*t + 16)/116;
  const fx=f(x/Xn), fy=f(y/Yn), fz=f(z/Zn);
  return { L: 116*fy - 16, a: 500*(fx-fy), b: 200*(fy-fz) };
}
function hexToLab(h) { return xyzToLab(rgbToXyz(h)); }

function deg2rad(d){return d*Math.PI/180} function rad2deg(r){return r*180/Math.PI}
function deltaE2000(h1,h2) {
  const Lab1=hexToLab(h1), Lab2=hexToLab(h2);
  const {L:L1,a:a1,b:b1}=Lab1, {L:L2,a:a2,b:b2}=Lab2;
  const C1=Math.hypot(a1,b1), C2=Math.hypot(a2,b2);
  const Cm=(C1+C2)/2;
  const G=0.5*(1-Math.sqrt(Math.pow(Cm,7)/(Math.pow(Cm,7)+Math.pow(25,7))));
  const a1p=a1*(1+G), a2p=a2*(1+G);
  const C1p=Math.hypot(a1p,b1), C2p=Math.hypot(a2p,b2);
  let h1p=Math.atan2(b1,a1p); if(h1p<0)h1p+=2*Math.PI; h1p=rad2deg(h1p);
  let h2p=Math.atan2(b2,a2p); if(h2p<0)h2p+=2*Math.PI; h2p=rad2deg(h2p);
  const dLp=L2-L1, dCp=C2p-C1p;
  let dhp;
  if (C1p*C2p===0) dhp=0;
  else if (Math.abs(h2p-h1p)<=180) dhp=h2p-h1p;
  else dhp = h2p<=h1p ? h2p-h1p+360 : h2p-h1p-360;
  const dHp=2*Math.sqrt(C1p*C2p)*Math.sin(deg2rad(dhp/2));
  const Lm=(L1+L2)/2, Cm_=(C1p+C2p)/2;
  let hm;
  if (C1p*C2p===0) hm=h1p+h2p;
  else if (Math.abs(h1p-h2p)<=180) hm=(h1p+h2p)/2;
  else hm = h1p+h2p < 360 ? (h1p+h2p+360)/2 : (h1p+h2p-360)/2;
  const T=1-0.17*Math.cos(deg2rad(hm-30))+0.24*Math.cos(deg2rad(2*hm))+0.32*Math.cos(deg2rad(3*hm+6))-0.20*Math.cos(deg2rad(4*hm-63));
  const dTheta=30*Math.exp(-Math.pow((hm-275)/25,2));
  const Rc=2*Math.sqrt(Math.pow(Cm_,7)/(Math.pow(Cm_,7)+Math.pow(25,7)));
  const Sl=1+(0.015*Math.pow(Lm-50,2))/Math.sqrt(20+Math.pow(Lm-50,2));
  const Sc=1+0.045*Cm_, Sh=1+0.015*Cm_*T;
  const Rt=-Math.sin(deg2rad(2*dTheta))*Rc;
  const dE=Math.sqrt(Math.pow(dLp/Sl,2)+Math.pow(dCp/Sc,2)+Math.pow(dHp/Sh,2)+Rt*(dCp/Sc)*(dHp/Sh));
  return dE;
}

// Machado et al. 2009 CVD matrices, severity 1.0 (from color-blindness simulation literature)
// Using Brettel-like LMS via Hunt-Pointer-Estevez, then Machado 2009 matrices at 1.0
const CVD = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.011820, 0.042940, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.303900],
  ],
};
function simulate(hex, type) {
  const [R,G,B] = hex2rgb(hex).map(srgbToLin);
  const M = CVD[type];
  const r = M[0][0]*R + M[0][1]*G + M[0][2]*B;
  const g = M[1][0]*R + M[1][1]*G + M[1][2]*B;
  const b = M[2][0]*R + M[2][1]*G + M[2][2]*B;
  return rgb2hex([linToSrgb(r), linToSrgb(g), linToSrgb(b)]);
}

const TILES = {
  wood: '#3c7a3a', sheep: '#93c256', wheat: '#e8b74a',
  brick: '#c2623c', ore: '#8b919c', desert: '#e3cd93',
  ocean: '#1d5f80', cream: '#fff8ec', sand: '#f6ecd2', ink: '#22303a',
};

function report(label, palette) {
  const names = Object.keys(palette);
  const labs = {};
  for (const n of names) {
    const lab = hexToLab(palette[n]);
    labs[n] = lab;
  }
  console.log('\n======== ' + label + ' ========');
  for (const n of names) {
    const L = labs[n].L;
    const lum = relLum(palette[n]);
    const cw = contrast(palette[n], '#ffffff');
    const ck = contrast(palette[n], '#22303a');
    console.log(`${n.padEnd(8)} ${palette[n]}  L*=${L.toFixed(1)}  Y=${lum.toFixed(3)}  vsWhite=${cw.toFixed(2)}  vsInk=${ck.toFixed(2)}  text=${cw>=4.5?'white':ck>=4.5?'ink':cw>=3?'white~':ck>=3?'ink~':'WEAK'}`);
  }
  console.log('-- pair Delta E 2000 (normal / protan / deutan / tritan) --');
  let minN=999, minP=999, minD=999, minT=999, worst='';
  for (let i=0;i<names.length;i++) for (let j=i+1;j<names.length;j++) {
    const a=palette[names[i]], b=palette[names[j]];
    const n=deltaE2000(a,b);
    const p=deltaE2000(simulate(a,'protanopia'), simulate(b,'protanopia'));
    const d=deltaE2000(simulate(a,'deuteranopia'), simulate(b,'deuteranopia'));
    const t=deltaE2000(simulate(a,'tritanopia'), simulate(b,'tritanopia'));
    const flag = (names[i]==='Red'||names[i]==='Orange'||names[i]==='Pink') && (names[j]==='Red'||names[j]==='Orange'||names[j]==='Pink') ? ' <== R/O/P' : '';
    if (n<minN) minN=n;
    if (p<minP) minP=p;
    if (d<minD) minD=d;
    if (t<minT) minT=t;
    console.log(`  ${names[i]}-${names[j]}: ${n.toFixed(1)} / ${p.toFixed(1)} / ${d.toFixed(1)} / ${t.toFixed(1)}${flag}`);
  }
  console.log(`  MIN all pairs: normal ${minN.toFixed(1)}  prot ${minP.toFixed(1)}  deut ${minD.toFixed(1)}  trit ${minT.toFixed(1)}`);
  console.log('-- piece vs tile Delta E (need >> 15) --');
  for (const n of names) {
    const parts = Object.entries(TILES).map(([t,th]) => {
      const de = deltaE2000(palette[n], th);
      return `${t}:${de.toFixed(0)}${de<20?'!':''}`;
    });
    console.log(`  ${n}: ${parts.join('  ')}`);
  }
}


module.exports = { hexToLab, relLum, contrast, deltaE2000, simulate };
