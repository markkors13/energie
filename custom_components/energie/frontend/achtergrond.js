// Achtergrond van het paneel Energie: Hoogspanningsmasten en windmolens in de polder; donker bij zonsondergang.
// Een getekende afbeelding (SVG) achter de kop en de tabbladen, die onderaan
// overloopt in de achtergrondkleur. Schuift mee met de inhoud.

const VOORVOEGSEL = "en";
// Vanaf deze x staat het onderwerp; op een smal scherm is alleen dat deel te zien.
const FOCUS = 560;
const LICHT = {base:'#e8efec',sky:['#8fc3cf','#c9e0dd','#fbe6c8']};
const DONKER = {base:'#0e1719',sky:['#0b1b2b','#1d4454','#c0705a']};

// De tekening is 1180 breed; de grond (y = 300) komt vlak boven de eerste kaart.
const BREEDTE = 1180;
const GROND = 300;
// Hoogte van de tekening die onder de tabbladen zichtbaar blijft.
const ZICHTBAAR = 240;

// -- tekenhulpjes -----------------------------------------------------------

const rep=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
const grad=(id,a,b,c)=>`<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"></stop>${c?`<stop offset=".6" stop-color="${b}"></stop>`:''}<stop offset="1" stop-color="${c||b}"></stop></linearGradient>`;
const R=(x,y,w,h,f,r=0,e='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" ${e}></rect>`;
const P=(d,f,e='')=>`<path d="${d}" fill="${f}" ${e}></path>`;
const L=(d,s,w=2,e='')=>`<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${e}></path>`;
const C=(x,y,r,f,e='')=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${e}></circle>`;
const mast=(x,y,s,c)=>`<g transform="translate(${x} ${y}) scale(${s})">${L('M-22 0L-7 -100L-5 -170L0 -186L5 -170L7 -100L22 0M-52 -112L0 -128L52 -112ZM-40 -144L0 -160L40 -144ZM-19 -20L13 -60L-9 -88M19 -20L-13 -60L9 -88M-7 -100L6 -130L-5 -160M7 -100L-6 -130L5 -160',c,3/s**.4)}</g>`;
const turb=(x,y,s,c,a)=>`<g transform="translate(${x} ${y}) scale(${s})">${P('M-3 0L-1.5 -120H1.5L3 0Z',c)}${[0,120,240].map(h=>`<path d="M0 -120L4 -132L0 -186L-3 -132Z" fill="${c}" transform="rotate(${h+a} 0 -120)"></path>`).join('')}${C(0,-120,4,c)}</g>`;

// -- tekening (d: donker) ---------------------------------------------------

function teken(d) {const m=d?'#0b171c':'#3c5b66',w=d?'#ffd27a':'#54727c';const arm=[[270,.95,-52,-112],[270,.95,52,-112],[270,.95,-40,-144],[270,.95,40,-144]];
 const ms=[[-60,.6],[250,.72],[600,.86],[1010,1.02]];
 return C(800,238,54,d?'#ffb070':'#fff3d6','opacity=".95"')+C(800,238,90,d?'#ffb070':'#fff3d6','opacity=".2"')
 +[[80,.5,10],[150,.6,50],[370,.52,80],[450,.62,20],[1120,.55,65]].map(([x,s,a])=>turb(x,250,s,d?'#7fa3a8':'#ffffff',a)).join('')
 +P('M-10 246C200 238 420 250 640 243S1000 240 1190 246V300H-10Z',d?'#163036':'#8db39a')
 +P('M-10 258H1190V540H-10Z',d?'#12262a':'#a9c79f')
 +P('M700 258H900L1190 300V330H480Z',d?'#8d5f55':'#d5e8e4','opacity=".8"')+P('M770 258H830L860 300L730 330Z',d?'#ffb070':'#fff6e2','opacity=".7"')
 +rep(3,i=>P(`M${-10} ${270+i*9}H${640-i*70}V${272+i*9}H-10Z`,d?'#0d1d20':'#86aa82'))
 +ms.slice(0,-1).map(([x,s],i)=>{const[x2,s2]=ms[i+1];return [[-52,-112],[52,-112],[-40,-144],[40,-144]].map(([a,b])=>{const q=[x+a*s,268+b*s,x2+a*s2,268+b*s2];return L(`M${q[0]} ${q[1]}Q${(q[0]+q[2])/2} ${(q[1]+q[3])/2+34} ${q[2]} ${q[3]}`,w,1.4,'opacity=".8"')}).join('')}).join('')
 +[[-52,-112],[52,-112],[-40,-144],[40,-144]].map(([a,b])=>L(`M${1010+a*1.02} ${268+b*1.02}Q1130 ${190+b*.3} 1240 ${268+b*1.1}`,w,1.4,'opacity=".8"')).join('')
 +ms.map(([x,s])=>mast(x,268,s,m)).join('')}

function svg(donker) {
  const { base, sky } = donker ? DONKER : LICHT;
  // Randen: een strookje van de buitenkant uitgerekt, voor brede schermen.
  const rand = (id, x, naar) =>
    `<clipPath id="${id}"><rect x="${x}" y="-600" width="2" height="1400"></rect></clipPath>
     <g transform="translate(${naar} 0) scale(600 1)"><g clip-path="url(#${id})"><use href="#scene"></use></g></g>`;
  return `<svg aria-hidden="true" preserveAspectRatio="none">
    <defs>${grad("lucht", ...sky)}<linearGradient id="weg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${base}" stop-opacity="0"></stop><stop offset="1" stop-color="${base}"></stop></linearGradient></defs>
    ${rand("links", 0, -1199)}${rand("rechts", BREEDTE - 2, BREEDTE - 1 - (BREEDTE - 2) * 600)}
    <mask id="midden" maskUnits="userSpaceOnUse" x="-1" y="-600" width="${BREEDTE + 2}" height="1400"><rect x="-0.5" y="-600" width="${BREEDTE + 1}" height="1400" fill="#fff"></rect></mask>
    <g mask="url(#midden)"><g id="scene">${R(-10, -600, 1200, 540, sky[0])}${R(-10, -61, 1200, 371, "url(#lucht)")}${teken(donker)}
      ${R(-10, GROND, 1200, 170, "url(#weg)")}${R(-10, 469, 1200, 331, base)}</g></g>
  </svg>`
    // Eigen voorvoegsel, zodat de id's niet botsen met die van het paneel.
    .replace(/id="/g, 'id="ag-').replace(/url\(#/g, "url(#ag-").replace(/href="#/g, 'href="#ag-');
}

const CSS = `
  :host { position: relative; background: var(--ag-basis); }
  .achtergrond { position: absolute; top: 0; left: 0; right: 0; bottom: 0; overflow: hidden; pointer-events: none; }
  .achtergrond svg { display: block; will-change: transform, opacity; }
  .kop, .tabs, .scroll { position: relative; }
  .kop { background: none; color: var(--primary-text-color); }
  .titel { font-weight: 500; }
  .tabs { background: none; border-bottom: none; }
  .tabs button, .kaart, .tegel { background: color-mix(in srgb, var(--${VOORVOEGSEL}-kaart) 94%, transparent); }
  main { padding-top: var(--ag-ruimte); }
  /* Staat op de tekening in plaats van op een kaart. */
  main > .tussenkop:first-child { color: var(--primary-text-color); }
`;

export class Achtergrond {
  // paneel: het paneel zelf, met kop, tabbladen en .scroll al in de shadow root.
  constructor(paneel) {
    this._paneel = paneel;
    const root = paneel.shadowRoot;
    this._scroll = root.querySelector(".scroll");
    const stijl = document.createElement("style");
    stijl.textContent = CSS;
    this._vak = document.createElement("div");
    this._vak.className = "achtergrond";
    root.querySelector(".kop").before(stijl, this._vak);
    this._scroll.addEventListener("scroll", () => this._schuif(), { passive: true });
    new ResizeObserver(() => this._maat()).observe(this._scroll);
  }

  zetDonker(donker) {
    if (donker === this._donker) return;
    this._donker = donker;
    this._paneel.style.setProperty("--ag-basis", (donker ? DONKER : LICHT).base);
    this._vak.innerHTML = svg(donker);
    this._svg = this._vak.firstElementChild;
    this._maat();
  }

  _maat() {
    const breedte = this._vak.clientWidth;
    const hoogte = this._vak.clientHeight;
    if (!this._svg || !breedte || !hoogte) return;
    // Telefoon: 540 van de 1180 in beeld. Heel breed: iets groter. Laag scherm
    // (telefoon liggend): kleiner, zodat de kaarten in beeld blijven.
    const schaal = Math.min(
      breedte < 540 ? breedte / 540 : Math.min(1.25, Math.max(1, breedte / 1400)),
      Math.max(0.4, hoogte / 750),
    );
    const beeld = breedte / schaal;
    const links = beeld >= BREEDTE
      ? (BREEDTE - beeld) / 2
      : FOCUS * Math.min(1, (BREEDTE - beeld) / (BREEDTE - 540));
    const ruimte = Math.round(ZICHTBAAR * schaal);
    this._ruimte = ruimte;
    const grond = this._scroll.offsetTop + ruimte - 4 * schaal;
    const totaal = grond + 170 * schaal;
    this._svg.setAttribute("width", breedte);
    this._svg.setAttribute("height", totaal);
    this._svg.setAttribute("viewBox", `${links} ${GROND - grond / schaal} ${beeld} ${totaal / schaal}`);
    this._paneel.style.setProperty("--ag-ruimte", `${ruimte}px`);
    this._schuif();
  }

  _schuif() {
    if (!this._svg) return;
    const y = Math.max(0, this._scroll.scrollTop);
    this._svg.style.transform = `translateY(${-y}px)`;
    // Vervaagt onderweg, zodat de titel en losse tekst leesbaar blijven.
    this._svg.style.opacity = Math.max(0, 1 - y / (0.6 * this._ruimte)).toFixed(3);
  }
}
