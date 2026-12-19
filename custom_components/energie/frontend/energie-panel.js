/*
 * Energie – zijbalkpaneel voor Home Assistant.
 *
 * Eén bestand zonder build-stap of externe bibliotheken, in dezelfde stijl
 * als de Laadplanner, Warmtepomp, Zonnepanelen en Woning.
 *
 * Bijna realtime: de totalen komen uit de statistieken van HA tot de laatste
 * grens van vijf minuten, plus wat de meters sindsdien live zijn opgelopen.
 * Bronnen, apparaten en prijzen komen uit de energie-instellingen van HA
 * (`energy/get_prefs` en `energy/info`), zodat ze altijd overeenkomen met het
 * standaard energiedashboard.
 */

const TABS = [
  ["overzicht", "Overzicht"],
  ["stroom", "Stroom"],
  ["gas", "Gas"],
  ["kosten", "Kosten"],
];
const PERIODES = [
  ["dag", "Vandaag"],
  ["week", "Week"],
  ["maand", "Maand"],
  ["jaar", "Jaar"],
];
const VERVERS_MS = 60_000;
const BRONNEN_MS = 10 * 60_000;
const PRIJS_MS = 5 * 60_000;
const RENDER_MIN_MS = 1500;
const MIN = 60_000;
const UUR = 60 * MIN;
const DAG = 24 * UUR;
const LIVE_VENSTER = UUR;
// Een statistiek van vijf minuten is pas even na de grens berekend.
const GRENS_MARGE = 90_000;

const esc = (tekst) =>
  String(tekst ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const getal = (waarde) => {
  const n = typeof waarde === "number" ? waarde : parseFloat(waarde);
  return Number.isFinite(n) ? n : null;
};

const fmt = (waarde, decimalen = 0) => {
  const n = getal(waarde);
  if (n === null) return "–";
  return n.toLocaleString("nl-NL", { minimumFractionDigits: decimalen, maximumFractionDigits: decimalen });
};
const kw = (w, decimalen = 2) => (getal(w) === null ? "–" : `${fmt(w / 1000, decimalen)} kW`);
const kwh = (waarde) => (getal(waarde) === null ? "–" : `${fmt(waarde, Math.abs(waarde) < 10 ? 2 : Math.abs(waarde) < 100 ? 1 : 0)} kWh`);
const m3 = (waarde) => (getal(waarde) === null ? "–" : `${fmt(waarde, Math.abs(waarde) < 10 ? 2 : Math.abs(waarde) < 100 ? 1 : 0)} m³`);
const euro = (waarde) => (getal(waarde) === null ? "–" : `${waarde < 0 ? "−" : ""}€ ${fmt(Math.abs(waarde), 2)}`);
const procent = (deel, geheel) => (getal(deel) === null || !geheel ? null : (deel / geheel) * 100);
const som = (lijst) => lijst.reduce((a, b) => a + (b || 0), 0);

// Werk `oud` bij naar `nieuw` zonder bestaande elementen te vervangen: alleen
// teksten, attributen en ontbrekende/overtollige kinderen. Een element dat
// tijdens een scrollgebaar (touchpad) verdwijnt, breekt dat gebaar af.
const morph = (oud, nieuw) => {
  if (oud.nodeType !== nieuw.nodeType || oud.nodeName !== nieuw.nodeName) {
    oud.replaceWith(nieuw);
    return;
  }
  if (oud.nodeType !== Node.ELEMENT_NODE) {
    if (oud.nodeValue !== nieuw.nodeValue) oud.nodeValue = nieuw.nodeValue;
    return;
  }
  for (const { name } of [...oud.attributes]) {
    if (!nieuw.hasAttribute(name)) oud.removeAttribute(name);
  }
  for (const { name, value } of nieuw.attributes) {
    if (oud.getAttribute(name) !== value) oud.setAttribute(name, value);
  }
  morphKinderen(oud, nieuw);
};

const morphKinderen = (oud, nieuw) => {
  const oudeKinderen = [...oud.childNodes];
  const nieuweKinderen = [...nieuw.childNodes];
  nieuweKinderen.forEach((kind, i) => {
    if (i < oudeKinderen.length) morph(oudeKinderen[i], kind);
    else oud.appendChild(kind);
  });
  for (const kind of oudeKinderen.slice(nieuweKinderen.length)) kind.remove();
};

const vervang = (doel, html) => {
  if (doel._html === html) return;
  doel._html = html;
  const sjabloon = document.createElement("template");
  sjabloon.innerHTML = html;
  morphKinderen(doel, sjabloon.content);
};

const SCROLL_RUST_MS = 400;

// Wat er al geladen is, voor de volgende keer dat het paneel opent: HA maakt
// het paneel bij elk bezoek opnieuw aan. Zo staan de cijfers er meteen en
// wordt alleen ververst wat verouderd is.
const GEHEUGEN = {};
const BEWAARD = ["_data", "_bronnen", "_stand", "_perioden", "_vorigJaar", "_prijzen", "_live"];

const foutTekst = (err) =>
  err?.message || err?.error?.message || (typeof err === "object" ? JSON.stringify(err) : String(err));
const verbindingWeg = (err) => err === 3 || err?.code === 3 || err?.error?.code === 3;

// Tijdstempel uit geschiedenis/statistiek: seconden, milliseconden of ISO-tekst.
const ms = (waarde) => (typeof waarde === "number" ? (waarde > 1e11 ? waarde : waarde * 1000) : Date.parse(waarde));

const middernacht = (t = Date.now()) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

// Begin van een periode en van het vak (staaf) waarin `t` valt.
const periodeBegin = (periode, t = Date.now()) => {
  const d = new Date(middernacht(t));
  if (periode === "week") d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  if (periode === "maand") d.setDate(1);
  if (periode === "jaar") d.setMonth(0, 1);
  return d.getTime();
};
const VAK = { dag: "hour", week: "day", maand: "day", jaar: "month" };
const vakBegin = (vak, t) => {
  const d = new Date(t);
  if (vak === "hour") d.setMinutes(0, 0, 0);
  else d.setHours(0, 0, 0, 0);
  if (vak === "month") d.setDate(1);
  return d.getTime();
};
const volgendVak = (vak, t) => {
  const d = new Date(t);
  if (vak === "hour") d.setHours(d.getHours() + 1);
  else if (vak === "day") d.setDate(d.getDate() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d.getTime();
};
const periodeEinde = (periode, begin) => {
  const d = new Date(begin);
  if (periode === "dag") d.setDate(d.getDate() + 1);
  if (periode === "week") d.setDate(d.getDate() + 7);
  if (periode === "maand") d.setMonth(d.getMonth() + 1);
  if (periode === "jaar") d.setFullYear(d.getFullYear() + 1);
  return d.getTime();
};
const jaarTerug = (t) => {
  const d = new Date(t);
  d.setFullYear(d.getFullYear() - 1);
  return d.getTime();
};

// Omrekening van een live meterstand naar de eenheid van de statistiek.
const FACTOR = { Wh: 0.001, kWh: 1, MWh: 1000, GJ: 1, L: 0.001, "m³": 1 };

class EnergiePanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._tab = (location.hash || "").replace("#", "") || "overzicht";
    if (!TABS.some(([id]) => id === this._tab)) this._tab = "overzicht";
    this._data = null;
    this._bronnen = null;
    this._fout = null;
    this._statsFout = null;
    this._sleutel = "";
    this._uitgesteld = false;
    this._grafiekBreedte = 340;
    this._periode = "dag";
    this._stand = null;
    this._perioden = {};
    this._vorigJaar = {};
    this._prijzen = null;
    this._live = [];
    this._bezig = new Set();
    for (const veld of BEWAARD) if (GEHEUGEN[veld] !== undefined) this[veld] = GEHEUGEN[veld];
  }

  _bewaar() {
    for (const veld of BEWAARD) GEHEUGEN[veld] = this[veld];
  }

  // -- levenscyclus ---------------------------------------------------------

  set hass(hass) {
    const eerste = !this._hass;
    this._hass = hass;
    if (this._menu) this._menu.hass = hass;
    if (eerste) {
      this._bouw();
      this._laad();
      return;
    }
    if (this._herladen && hass.connected !== false) {
      this._herladen = false;
      this._laad();
    }
    this._volgLive();
    const sleutel = this._stateSleutel();
    if (sleutel !== this._sleutel) {
      this._sleutel = sleutel;
      this._achtergrondRender();
    }
  }

  get hass() {
    return this._hass;
  }

  set narrow(narrow) {
    this._narrow = narrow;
    if (this._menu) {
      this._menu.narrow = narrow;
      this._menu.style.display = narrow ? "" : "none";
    }
  }

  set panel(panel) {
    this._panel = panel;
  }

  connectedCallback() {
    // Elke minuut: nieuwe vijfminutengrens of nieuwe dag oppikken.
    this._timer = setInterval(() => this._laad(), VERVERS_MS);
    this._resize = new ResizeObserver(() => {
      const breedte = this._main?.clientWidth;
      if (breedte && breedte !== this._mainBreedte) {
        this._mainBreedte = breedte;
        this._render();
      }
    });
    if (this._main) this._resize.observe(this._main);
    if (this._hass && this._main) this._laad();
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    clearTimeout(this._scrollWacht);
    this._scrollWacht = null;
    this._resize?.disconnect();
  }

  _bouw() {
    const root = this.shadowRoot;
    root.innerHTML = `<style>${CSS}</style>
      <div class="kop">
        <span class="menu"></span>
        <div class="titel">Energie</div>
      </div>
      <nav class="tabs" role="tablist"></nav>
      <div class="scroll"><main></main></div>`;
    this._main = root.querySelector("main");
    this._scroll = root.querySelector(".scroll");
    this._tabs = root.querySelector(".tabs");
    if (customElements.get("ha-menu-button")) {
      this._menu = document.createElement("ha-menu-button");
      this._menu.hass = this._hass;
      this._menu.narrow = this._narrow;
      this._menu.style.display = this._narrow ? "" : "none";
      root.querySelector(".menu").appendChild(this._menu);
    }
    root.addEventListener("click", (ev) => this._klik(ev));
    root.addEventListener("pointermove", (ev) => this._tip(ev));
    root.addEventListener("pointerdown", (ev) => this._tip(ev));
    root.addEventListener("pointerout", (ev) => {
      // Bij aanraken blijft de tooltip staan na het loslaten (anders zit de
      // vinger erop); een tik buiten de grafiek haalt hem weg.
      if (ev.pointerType === "touch") return;
      const vak = ev.target.closest?.(".tipvak");
      if (vak && ev.relatedTarget?.closest?.(".tipvak") !== vak) this._tip(null);
    });
    this._scroll.addEventListener("scroll", () => (this._gescrold = Date.now()), { passive: true });
    this._resize?.observe(this._main);
    this._sleutel = this._stateSleutel();
    this._render();
  }

  _laad() {
    this._laadt ??= this._laadNu().finally(() => (this._laadt = null));
    return this._laadt;
  }

  async _laadNu() {
    if (!this._hass) return;
    if (this._hass.connected === false) {
      this._herladen = true;
      return;
    }
    try {
      this._data = await this._hass.callWS({ type: "energie/data" });
      if (!this._bronnen || Date.now() - this._bronnen.geladen > BRONNEN_MS) await this._laadBronnen();
      this._fout = null;
      this._herladen = false;
    } catch (err) {
      if (verbindingWeg(err)) {
        this._herladen = true;
        return;
      }
      this._fout = foutTekst(err);
    }
    this._bewaar();
    this._achtergrondRender(true);
    await this._laadTab();
  }

  // Bronnen, apparaten en prijzen uit de energie-instellingen van HA.
  async _laadBronnen() {
    const [prefs, info] = await Promise.all([
      this._hass.callWS({ type: "energy/get_prefs" }),
      this._hass.callWS({ type: "energy/info" }).catch(() => ({})),
    ]);
    const kosten = info?.cost_sensors || {};
    const b = {
      geladen: Date.now(),
      afname: [], terug: [], zon: [], gas: [],
      kostAfname: [], vergoeding: [], kostGas: [],
      stroomprijs: null, vasteStroomprijs: null, gasprijs: null, vasteGasprijs: null,
      apparaten: [],
    };
    for (const bron of prefs?.energy_sources || []) {
      if (bron.type === "grid") {
        // Nieuw formaat: één bron per meter; oud formaat: flow_from/flow_to.
        const van = bron.flow_from || (bron.stat_energy_from ? [bron] : []);
        const naar = bron.flow_to || (bron.stat_energy_to ? [bron] : []);
        for (const v of van) {
          b.afname.push(v.stat_energy_from);
          const kost = v.stat_cost || kosten[v.stat_energy_from];
          if (kost) b.kostAfname.push(kost);
          b.stroomprijs ??= v.entity_energy_price || null;
          b.vasteStroomprijs ??= v.number_energy_price ?? null;
        }
        for (const n of naar) {
          b.terug.push(n.stat_energy_to);
          const vergoeding = n.stat_compensation || kosten[n.stat_energy_to];
          if (vergoeding) b.vergoeding.push(vergoeding);
        }
      } else if (bron.type === "solar") {
        b.zon.push(bron.stat_energy_from);
      } else if (bron.type === "gas") {
        b.gas.push(bron.stat_energy_from);
        const kost = bron.stat_cost || kosten[bron.stat_energy_from];
        if (kost) b.kostGas.push(kost);
        b.gasprijs ??= bron.entity_energy_price || null;
        b.vasteGasprijs ??= bron.number_energy_price ?? null;
      }
    }
    b.apparaten = (prefs?.device_consumption || []).map((a) => ({
      id: a.stat_consumption,
      naam: a.name || this._st(a.stat_consumption)?.attributes?.friendly_name || a.stat_consumption,
      binnen: a.included_in_stat || null,
    }));
    b.alle = [...new Set([...b.afname, ...b.terug, ...b.zon, ...b.gas, ...b.kostAfname, ...b.vergoeding, ...b.kostGas, ...b.apparaten.map((a) => a.id)])].filter(Boolean);
    this._bronnen = b;
    this._ids = null;
  }

  // Wat het actieve tabblad nodig heeft; alleen opnieuw na een nieuwe grens.
  _laadTab() {
    if (!this._data || !this._bronnen) return;
    this._statsFout = null;
    const grens = this._grens();
    const taken = [];
    if (this._stand?.grens !== grens) taken.push(this._laadStand(grens));
    const p = this._perioden[this._periode];
    if (!p || p.grens !== grens || p.begin !== periodeBegin(this._periode)) taken.push(this._laadPeriode(this._periode, grens));
    if (this._tab === "gas" && this._vorigJaar[this._periode]?.dag !== middernacht()) taken.push(this._laadVorigJaar(this._periode));
    if (this._tab === "stroom" && !this._prijsPlanning() && (!this._prijzen || Date.now() - this._prijzen.geladen > PRIJS_MS)) taken.push(this._laadPrijzen());
    if (!taken.length) return Promise.resolve();
    return Promise.all(taken).then(() => {
      this._bewaar();
      this._achtergrondRender(true);
    });
  }

  _grens() {
    return Math.floor((Date.now() - GRENS_MARGE) / (5 * MIN)) * 5 * MIN;
  }

  async _ws(bericht) {
    try {
      return await this._hass.callWS(bericht);
    } catch (err) {
      if (!verbindingWeg(err)) this._statsFout = foutTekst(err);
      return null;
    }
  }

  // Meterstanden op de grens (en een uur terug), plus het netvermogen van
  // het afgelopen uur voor de live grafiek.
  async _laadStand(grens) {
    const b = this._bronnen;
    const nu = Date.now();
    const van = Math.min(grens, nu - LIVE_VENSTER);
    const netId = this._extern("net_vermogen");
    const autoZon = this._extern("laadenergie_zon");
    const ids = [...new Set([...b.alle.filter((id) => !id.includes(":")), ...(netId ? [netId] : []), ...(autoZon ? [autoZon] : [])])];
    if (!ids.length) {
      this._stand = { grens, rijen: {} };
      return;
    }
    const ruw = await this._ws({
      type: "history/history_during_period",
      start_time: new Date(van).toISOString(),
      end_time: new Date(nu).toISOString(),
      entity_ids: ids,
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false,
    });
    if (!ruw) return;
    const rijen = {};
    for (const id of ids) {
      rijen[id] = (ruw[id] || [])
        .map((rij) => ({ t: ms(rij.lu ?? rij.lc ?? rij.last_updated ?? rij.last_changed), v: getal(rij.s ?? rij.state) }))
        .filter((p) => Number.isFinite(p.t) && p.v !== null);
    }
    this._stand = { grens, rijen };
    if (netId) {
      const geschiedenis = rijen[netId].filter((p) => p.t >= nu - LIVE_VENSTER);
      const tot = geschiedenis.length ? geschiedenis[geschiedenis.length - 1].t : 0;
      const eigen = this._live.filter((p) => p.t > tot);
      // Watt, ook als de sensor kW meldt.
      const factor = this._st(netId)?.attributes?.unit_of_measurement === "kW" ? 1000 : 1;
      this._live = [...geschiedenis.map((p) => ({ t: p.t, v: p.v * factor })), ...eigen];
    }
  }

  // Laatst bekende stand van een meter op tijdstip t, uit de geladen rijen.
  _standOp(id, t) {
    const rijen = this._stand?.rijen?.[id];
    if (!rijen?.length) return null;
    let waarde = null;
    for (const p of rijen) {
      if (p.t > t) break;
      waarde = p.v;
    }
    return waarde ?? rijen[0].v;
  }

  // Wat een meter sinds tijdstip t live is opgelopen, in de statistiekeenheid.
  _sinds(id, t) {
    const st = this._st(id);
    const nu = getal(st?.state);
    const toen = this._standOp(id, t);
    if (nu === null || toen === null) return 0;
    const verschil = (nu - toen) * (FACTOR[st.attributes?.unit_of_measurement] ?? 1);
    // Negatief: meter of kostensensor teruggezet (bijv. na een herstart).
    return verschil > 0 ? verschil : 0;
  }

  async _laadPeriode(periode, grens) {
    const b = this._bronnen;
    const begin = periodeBegin(periode);
    const eenheden = { energy: "kWh", volume: "m³" };
    const vast = { fixed_period: { start_time: new Date(begin).toISOString(), end_time: new Date(Math.max(begin, grens)).toISOString() } };
    const totalen = {};
    await Promise.all(
      b.alle.map(async (id) => {
        const res = await this._ws({ type: "recorder/statistic_during_period", statistic_id: id, types: ["change"], units: eenheden, ...vast });
        totalen[id] = Math.max(0, getal(res?.change) ?? 0);
      }),
    );
    const vak = VAK[periode];
    const stafIds = [...b.afname, ...b.terug, ...b.zon, ...b.gas, ...b.kostAfname, ...b.vergoeding, ...b.kostGas];
    const herkomstLaden = this._laadHerkomst(begin, grens);
    const ruw = stafIds.length
      ? await this._ws({
          type: "recorder/statistics_during_period",
          start_time: new Date(begin).toISOString(),
          end_time: new Date(periodeEinde(periode, begin)).toISOString(),
          statistic_ids: stafIds,
          period: vak,
          types: ["change"],
          units: eenheden,
        })
      : {};
    const vakken = {};
    for (const id of stafIds) {
      vakken[id] = new Map((ruw?.[id] || []).map((r) => [vakBegin(vak, ms(r.start)), Math.max(0, getal(r.change) || 0)]));
    }
    this._perioden[periode] = { grens, begin, totalen, vakken, vak, herkomst: await herkomstLaden };
  }

  // De laadpaal: het apparaat dat als laden herkend wordt (zie _groep).
  _autoId() {
    return this._bronnen?.apparaten.find((a) => !a.binnen && this._groep(a.naam) === "laden")?.id || null;
  }

  // Per apparaat het deel uit eigen zon tot de grens, door de integratie
  // berekend per vijf minuten of per uur. Zonder (bijv. net na een update,
  // voor de herstart) gewoon de balken zonder verdeling.
  async _laadHerkomst(begin, grens) {
    const b = this._bronnen;
    if (!b.zon.length || !b.afname.length || !b.apparaten.length) return null;
    try {
      return await this._hass.callWS({
        type: "energie/herkomst",
        start_time: new Date(begin).toISOString(),
        end_time: new Date(Math.max(begin, grens)).toISOString(),
        afname: b.afname,
        terug: b.terug,
        zon: b.zon,
        apparaten: b.apparaten.map((a) => a.id),
        auto: this._autoId(),
        auto_zon: this._extern("laadenergie_zon") || null,
      });
    } catch (err) {
      return null;
    }
  }

  // Aandeel eigen zon in het huisverbruik op dit moment, voor wat er sinds de
  // grens bij is gekomen.
  _zonAandeelNu() {
    const zon = this._watt("zon_vermogen");
    const net = this._watt("net_vermogen");
    if (zon === null || net === null) return 0;
    const z = Math.max(0, zon);
    const huis = z + net;
    if (huis <= 0) return z > 0 ? 1 : 0;
    return Math.min(1, z / huis);
  }

  // Dezelfde periode vorig jaar, tot en met dezelfde dag (voor gas).
  async _laadVorigJaar(periode) {
    const ids = this._bronnen.gas;
    if (!ids.length) return;
    const begin = periodeBegin(periode);
    const vast = { fixed_period: { start_time: new Date(jaarTerug(begin)).toISOString(), end_time: new Date(jaarTerug(Date.now())).toISOString() } };
    const waarden = await Promise.all(ids.map((id) => this._ws({ type: "recorder/statistic_during_period", statistic_id: id, types: ["change"], units: { volume: "m³" }, ...vast })));
    const lijst = waarden.map((r) => getal(r?.change));
    this._vorigJaar[periode] = { dag: middernacht(), gas: lijst.some((w) => w !== null) ? som(lijst) : null };
  }

  // Stroomprijs vandaag (geschiedenis van de prijssensor).
  async _laadPrijzen() {
    const id = this._bronnen.stroomprijs;
    if (!id) {
      this._prijzen = { geladen: Date.now(), reeks: [] };
      return;
    }
    const nu = Date.now();
    const ruw = await this._ws({
      type: "history/history_during_period",
      start_time: new Date(middernacht(nu)).toISOString(),
      end_time: new Date(nu).toISOString(),
      entity_ids: [id],
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false,
    });
    const reeks = (ruw?.[id] || [])
      .map((rij) => ({ t: ms(rij.lu ?? rij.lc ?? rij.last_updated ?? rij.last_changed), v: getal(rij.s ?? rij.state) }))
      .filter((p) => Number.isFinite(p.t) && p.v !== null);
    this._prijzen = { geladen: nu, reeks };
  }

  // Elke nieuwe meting van het netvermogen bewaren (alleen het venster).
  _volgLive() {
    const st = this._st(this._extern("net_vermogen"));
    const v = this._watt("net_vermogen");
    const t = ms(st?.last_updated);
    if (v === null || !Number.isFinite(t)) return;
    const laatste = this._live[this._live.length - 1];
    if (laatste && laatste.t >= t) return;
    this._live.push({ t, v });
    const grens = t - LIVE_VENSTER;
    while (this._live.length > 2 && this._live[0].t < grens) this._live.shift();
  }

  _achtergrondRender(nieuweGegevens = false) {
    // Niet vaker dan nodig: de P1-meter meldt soms elke seconde. Pas geladen
    // gegevens wachten alleen op het scrollen, niet op de rem.
    this._nieuw ||= nieuweGegevens;
    const scroll = SCROLL_RUST_MS - (Date.now() - (this._gescrold || 0));
    const rust = this._nieuw ? scroll : Math.max(scroll, RENDER_MIN_MS - (Date.now() - (this._gerenderd || 0)));
    if (rust <= 0) {
      clearTimeout(this._scrollWacht);
      this._scrollWacht = null;
      this._render();
      return;
    }
    if (nieuweGegevens) {
      clearTimeout(this._scrollWacht);
      this._scrollWacht = null;
    }
    if (!this._scrollWacht) {
      this._scrollWacht = setTimeout(() => {
        this._scrollWacht = null;
        this._achtergrondRender();
      }, rust);
    }
  }

  _stateSleutel() {
    const states = this._hass?.states || {};
    if (!this._ids || this._idsVoor !== this._data) {
      const b = this._bronnen;
      this._ids = [
        ...Object.values(this._data?.entiteiten || {}),
        ...(b ? [...b.alle, b.stroomprijs, b.gasprijs].filter(Boolean) : []),
      ];
      this._idsVoor = this._data;
    }
    // Ook de sensor met de prijslijst: na de verversing rond 15:00 opnieuw tekenen.
    return [...this._ids, this._prijsLijstId].map((id) => (id && states[id]?.last_updated) || "").join("|");
  }

  // -- hulpjes --------------------------------------------------------------

  _st(id) {
    return id ? this._hass?.states?.[id] : undefined;
  }

  _extern(rol) {
    return this._data?.entiteiten?.[rol];
  }

  _rolGetal(rol) {
    const s = this._st(this._extern(rol));
    return s ? getal(s.state) : null;
  }

  // Vermogen in W, ook als de sensor kW meldt.
  _watt(rol) {
    const n = this._rolGetal(rol);
    if (n === null) return null;
    return this._st(this._extern(rol))?.attributes?.unit_of_measurement === "kW" ? n * 1000 : n;
  }

  get _tz() {
    return this._hass?.config?.time_zone;
  }

  _tijd(t, opties = { hour: "2-digit", minute: "2-digit" }) {
    if (t === null || t === undefined) return "–";
    const d = new Date(t);
    if (Number.isNaN(d.getTime())) return "–";
    return d.toLocaleString("nl-NL", { timeZone: this._tz, ...opties });
  }

  _navigeer(pad) {
    history.pushState(null, "", pad);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }

  // -- realtime totalen -----------------------------------------------------

  // Totaal van een meter over de periode: statistiek tot de grens + live.
  _totaal(id, periode = this._periode) {
    const p = this._perioden[periode];
    if (!p || p.totalen[id] === undefined) return null;
    return p.totalen[id] + (id.includes(":") ? 0 : this._sinds(id, Math.max(p.grens, p.begin)));
  }

  _som(ids, periode) {
    if (!ids.length) return null;
    const waarden = ids.map((id) => this._totaal(id, periode));
    return waarden.every((w) => w === null) ? null : som(waarden);
  }

  // Alle cijfers van de gekozen periode in één keer.
  _cijfers(periode = this._periode) {
    const b = this._bronnen;
    if (!b || !this._perioden[periode]) return null;
    const afname = this._som(b.afname, periode);
    const terug = this._som(b.terug, periode);
    const zon = this._som(b.zon, periode);
    const gas = this._som(b.gas, periode);
    const zelf = zon === null ? null : Math.max(0, zon - (terug ?? 0));
    const verbruik = (afname ?? 0) + (zelf ?? 0);
    const kostAfname = this._som(b.kostAfname, periode);
    const vergoeding = this._som(b.vergoeding, periode);
    const kostGas = this._som(b.kostGas, periode);
    const kostStroom = kostAfname === null && vergoeding === null ? null : (kostAfname ?? 0) - (vergoeding ?? 0);
    return { afname, terug, zon, zelf, verbruik, gas, kostAfname, vergoeding, kostStroom, kostGas, kosten: kostStroom === null && kostGas === null ? null : (kostStroom ?? 0) + (kostGas ?? 0) };
  }

  // Vakken (staven) voor de grafiek; het lopende vak = realtime totaal − de rest.
  _staven(ids, periode = this._periode) {
    const p = this._perioden[periode];
    if (!p || !ids.length) return [];
    const nu = Date.now();
    const huidig = vakBegin(p.vak, nu);
    const uit = [];
    for (let t = p.begin, eind = periodeEinde(periode, p.begin); t < eind; t = volgendVak(p.vak, t)) {
      uit.push({ t, v: t < huidig ? som(ids.map((id) => p.vakken[id]?.get(t) || 0)) : null, toekomst: t > huidig, lopend: t === huidig });
    }
    const totaal = this._som(ids, periode) ?? 0;
    const eerder = som(uit.filter((s) => s.t < huidig).map((s) => s.v));
    const lopend = uit.find((s) => s.t === huidig);
    if (lopend) lopend.v = Math.max(0, totaal - eerder);
    return uit;
  }

  _gasUur() {
    const ids = this._bronnen?.gas || [];
    if (!ids.length || !this._stand) return null;
    return som(ids.map((id) => this._sinds(id, Date.now() - UUR)));
  }

  _prijs(id, vast) {
    const n = id ? getal(this._st(id)?.state) : null;
    return n ?? getal(vast);
  }

  // -- events ---------------------------------------------------------------

  _klik(ev) {
    const doel = ev.target.closest("[data-actie]");
    if (!doel || doel.disabled) return;
    const waarde = doel.dataset.waarde;
    switch (doel.dataset.actie) {
      case "tab":
        this._tab = waarde;
        history.replaceState(null, "", `#${waarde}`);
        this._render();
        this._scroll.scrollTop = 0;
        this._laadTab();
        break;
      case "periode":
        this._periode = waarde;
        this._render();
        this._laadTab();
        break;
      case "opties":
        this._navigeer("/config/integrations/integration/energie");
        break;
      case "instellingen":
        this._navigeer("/config/energy");
        break;
      case "vernieuw":
        this._bronnen = null;
        this._stand = null;
        this._perioden = {};
        this._laad();
        break;
    }
  }

  // -- render ---------------------------------------------------------------

  _render() {
    if (!this._main || !this._hass) return;
    this._gerenderd = Date.now();
    this._nieuw = false;
    vervang(this._tabs, TABS.map(
      ([id, naam]) =>
        `<button role="tab" aria-selected="${id === this._tab}" class="${id === this._tab ? "actief" : ""}" data-actie="tab" data-waarde="${id}">${naam}</button>`,
    ).join(""));
    if (!this._data || !this._bronnen) {
      vervang(this._main, this._fout
        ? `<div class="kaart waarschuwing">Energiegegevens laden mislukt: ${esc(this._fout)} <button class="link" data-actie="vernieuw">Opnieuw</button></div>`
        : '<div class="kaart">Laden…</div>');
      return;
    }
    const inhoud = { overzicht: () => this._overzicht(), stroom: () => this._stroom(), gas: () => this._gasTab(), kosten: () => this._kostenTab() }[this._tab]();
    const fout = this._statsFout
      ? `<div class="kaart waarschuwing">Gegevens laden mislukt: ${esc(this._statsFout)} <button class="link" data-actie="vernieuw">Opnieuw</button></div>`
      : "";
    vervang(this._main, fout + inhoud);
    const grafiek = this._main.querySelector(".grafiek");
    if (grafiek?.clientWidth && Math.abs(grafiek.clientWidth - this._grafiekBreedte) > 1) {
      this._grafiekBreedte = grafiek.clientWidth;
      this._render();
    }
  }

  _segment() {
    return `<div class="segment vier" role="radiogroup" aria-label="Periode">${PERIODES.map(
      ([id, naam]) => `<button class="${id === this._periode ? "actief" : ""}" data-actie="periode" data-waarde="${id}" role="radio" aria-checked="${id === this._periode}">${naam}</button>`,
    ).join("")}</div>`;
  }

  _tegel(label, waarde, sub, kleur) {
    return `<div class="tegel">
      <div class="label">${kleur ? `<i class="stip" style="background:${kleur}"></i>` : ""}${label}</div>
      <div class="middel">${waarde}</div>
      ${sub ? `<div class="sub">${sub}</div>` : ""}
    </div>`;
  }

  _periodeNaam() {
    return { dag: "vandaag", week: "deze week", maand: "deze maand", jaar: "dit jaar" }[this._periode];
  }

  // Aantal (begonnen) dagen in de periode, voor gemiddelden.
  _dagen() {
    return Math.max(1, Math.ceil((Date.now() - periodeBegin(this._periode)) / DAG));
  }

  _live_kaart(metGas) {
    const net = this._watt("net_vermogen");
    const zon = this._watt("zon_vermogen");
    let huis = this._watt("thuisverbruik");
    if (huis === null && net !== null && zon !== null) huis = Math.max(0, zon + net);
    const gasUur = metGas ? this._gasUur() : null;
    const prijs = this._bronnen ? this._prijs(this._bronnen.stroomprijs, this._bronnen.vasteStroomprijs) : null;
    const regels = [
      zon === null ? "" : `<div class="sub"><i class="stip" style="background:var(--en-zon)"></i> zon ${kw(Math.max(0, zon))}</div>`,
      huis === null ? "" : `<div class="sub"><i class="stip" style="background:var(--en-huis)"></i> huis ${kw(huis)}</div>`,
      gasUur === null ? "" : `<div class="sub"><i class="stip" style="background:var(--en-gas)"></i> gas ${m3(gasUur)}/uur</div>`,
    ].join("");
    return `<section class="kaart held-net">
      <div>
        <div class="label"><span class="live"></span>${net !== null && net < 0 ? "Teruglevering" : "Afname van het net"} nu</div>
        <div class="groot">${net === null ? "–" : fmt(Math.abs(net) / 1000, 2)} <small>kW</small></div>
        ${prijs === null ? "" : `<div class="sub">prijs € ${fmt(prijs, 3)}/kWh</div>`}
      </div>
      <div class="rechts">${regels}</div>
    </section>`;
  }

  // -- Overzicht ------------------------------------------------------------

  _overzicht() {
    const c = this._cijfers();
    const b = this._bronnen;
    if (!b.afname.length && !b.gas.length) {
      return `<section class="kaart">In de energie-instellingen van Home Assistant staan nog geen stroom- of gasmeters. ${this._hass?.user?.is_admin ? '<div class="knoppen"><button class="knop" data-actie="instellingen">Energie-instellingen</button></div>' : ""}</section>`;
    }
    const laden = '<p class="sub">Laden…</p>';
    const dagen = this._dagen();
    const kosten = !c ? laden : `
      <div class="groot">${c.kosten === null ? "–" : euro(c.kosten)}</div>
      ${this._periode !== "dag" && c.kosten !== null ? `<div class="sub">gemiddeld ${euro(c.kosten / dagen)} per dag</div>` : ""}
      <div class="kosten-rijen">
        ${c.kostStroom === null ? "" : `<div class="rij"><span><i class="stip" style="background:var(--en-net)"></i> Stroom</span><span>${euro(c.kostStroom)}</span></div>
          ${c.vergoeding ? `<div class="rij sub"><span>afname ${euro(c.kostAfname)} − teruglevering ${euro(c.vergoeding)}</span></div>` : ""}`}
        ${c.kostGas === null ? "" : `<div class="rij"><span><i class="stip" style="background:var(--en-gas)"></i> Gas</span><span>${euro(c.kostGas)}</span></div>`}
      </div>`;
    const stroomTegel = !c ? laden : `
      <div class="groot">${fmt(c.verbruik, c.verbruik < 100 ? 1 : 0)} <small>kWh verbruikt</small></div>
      <div class="sub">net ${kwh(c.afname)}${c.zon !== null ? ` · zon ${kwh(c.zelf)}` : ""}${c.terug ? ` · terug ${kwh(c.terug)}` : ""}</div>
      ${c.verbruik ? `<div class="splits"><span style="width:${procent(c.zelf ?? 0, c.verbruik)}%;background:var(--en-zon)"></span><span style="width:${procent(c.afname ?? 0, c.verbruik)}%;background:var(--en-net)"></span></div>
      <div class="sub">${fmt(procent(c.zelf ?? 0, c.verbruik))}% uit zon</div>` : ""}`;
    const gasTegel = !c ? laden : `
      <div class="groot">${c.gas === null ? "–" : fmt(c.gas, c.gas < 100 ? 2 : 0)} <small>m³</small></div>
      <div class="sub">${c.kostGas === null ? "" : euro(c.kostGas)}${this._periode !== "dag" && c.gas !== null ? ` · ${m3(c.gas / dagen)} per dag` : ""}</div>`;
    return `
      ${this._live_kaart(true)}
      ${this._segment()}
      <section class="kaart">
        <div class="rij"><h2>Kosten ${this._periodeNaam()}</h2><button class="link-knop" data-actie="tab" data-waarde="kosten">Details ›</button></div>
        ${kosten}
      </section>
      <section class="raster twee">
        ${b.afname.length ? `<section class="kaart"><div class="rij"><h2>Stroom</h2><button class="link-knop" data-actie="tab" data-waarde="stroom">Details ›</button></div>${stroomTegel}</section>` : ""}
        ${b.gas.length ? `<section class="kaart"><div class="rij"><h2>Gas</h2><button class="link-knop" data-actie="tab" data-waarde="gas">Details ›</button></div>${gasTegel}</section>` : ""}
      </section>
      ${this._stroomverdeling(c)}
      ${this._apparatenKaart(c)}`;
  }

  // Groepen voor het stroomdiagram, herkend aan de naam in de energie-instellingen.
  _groep(naam) {
    const n = naam.toLowerCase();
    if (/koel/.test(n)) return "koelen";
    if (/warm ?water|tapwater|boiler|douche/.test(n)) return "water";
    if (/verwarm|\bcv\b|vloerverw/.test(n)) return "verwarming";
    if (/laad|auto|polestar|tesla|wallbox|\bev\b/.test(n)) return "laden";
    return null;
  }

  // Wat er op dit moment stroomt, voor de stippen: momentwaarden waar die
  // er zijn, anders of een meter de afgelopen minuten is opgelopen.
  _stroomtNu() {
    const DREMPEL = 20;
    const net = this._watt("net_vermogen");
    const zon = this._watt("zon_vermogen");
    let huis = this._watt("thuisverbruik");
    if (huis === null && net !== null && zon !== null) huis = zon + net;
    const opgelopen = (id, minuten) => this._stand && this._sinds(id, Date.now() - minuten * MIN) > 0;
    const meter = (id) => opgelopen(id, 10);
    const b = this._bronnen;
    // Zonder netvermogen: kijken of de meters zelf oplopen.
    const afname = net !== null ? net > DREMPEL : b.afname.some(meter);
    const terug = net !== null ? net < -DREMPEL : b.terug.some(meter);
    const zonNu = zon !== null ? zon > DREMPEL : b.zon.some(meter);
    return {
      afname,
      terug,
      // Zon naar huis: wat er van de opwek niet teruggeleverd wordt.
      zonHuis: zonNu && (zon === null || net === null || zon + Math.min(0, net) > DREMPEL),
      // De gasmeter meldt eens per vijf minuten: ruimer venster.
      gas: b.gas.some((id) => opgelopen(id, 15)),
      huis: huis !== null ? huis > DREMPEL : afname || zonNu,
      meter,
    };
  }

  // Bollen zoals in het energiedashboard: zon boven, net – huis – gas in het
  // midden, de grootverbruikers eronder, met bewegende stippen op de lijnen.
  _stroomverdeling(c) {
    const b = this._bronnen;
    if (!c || !b.afname.length || !(c.verbruik > 0)) return "";
    const GROEPEN = [
      ["verwarming", "Verwarming", "#e8604c"],
      ["water", "Warm water", "#ec407a"],
      ["laden", "Laadpaal", "#26a69a"],
      ["koelen", "Koelen", "#4dd0e1"],
    ];
    const per = {};
    const ids = {};
    for (const a of b.apparaten) {
      if (a.binnen) continue;
      const g = this._groep(a.naam);
      const v = this._totaal(a.id);
      if (!g || v === null) continue;
      per[g] = (per[g] || 0) + Math.max(0, v);
      (ids[g] ||= []).push(a.id);
    }
    const huis = c.verbruik;
    // Koelen alleen als er gekoeld is; de andere groepen altijd (als ze bestaan).
    const onder = GROEPEN.filter(([id]) => per[id] !== undefined && (id !== "koelen" || per[id] > huis * 0.002))
      .map(([id, naam, kleur]) => ({ naam, kleur, v: per[id], ids: ids[id] }));
    const gemeten = som(onder.map((r) => r.v));
    if (gemeten > huis) onder.forEach((r) => (r.v *= huis / gemeten));
    onder.push({ naam: "Overig", kleur: "#9e9e9e", v: Math.max(0, huis - Math.min(gemeten, huis)) });
    const zelf = Math.max(0, c.zelf ?? 0);
    const terug = Math.max(0, c.terug ?? 0);
    const afname = Math.max(0, c.afname ?? 0);
    const metZon = c.zon !== null;
    const metGas = b.gas.length > 0 && c.gas !== null;
    const nu = this._stroomtNu();

    const W = Math.max(300, Math.round(this._grafiekBreedte));
    const smal = W < 500;
    const binnen = Math.min(W, 560);
    const x0 = (W - binnen) / 2;
    const R = smal ? 37 : 44;
    const xL = x0 + R + 2, xM = W / 2, xR = x0 + binnen - R - 2;
    const yTop = metZon ? R + 2 : -R;
    const yMid = metZon ? yTop + 2 * R + (smal ? 40 : 52) : R + 2;
    const stap = binnen / onder.length;
    const r = Math.min(smal ? 29 : 34, stap / 2 - 5);
    const yBot = yMid + R + (smal ? 56 : 68) + r;
    const H = Math.ceil(yBot + r + 36);
    const f = (n) => n.toFixed(1);

    const delen = [];
    const lijn = (pad, kleur, actief, terugwaarts = false) => {
      delen.push(`<path d="${pad}" class="bol-lijn" style="stroke:${kleur}"/>`);
      if (actief) delen.push(`<circle r="3" style="fill:${kleur}"><animateMotion dur="2.4s" repeatCount="indefinite" path="${pad}"${terugwaarts ? ' keyPoints="1;0" keyTimes="0;1" calcMode="linear"' : ""}/></circle>`);
    };
    // Lijnen eerst, de bollen eroverheen.
    if (metZon) {
      lijn(`M${f(xM)} ${f(yTop + R)}L${f(xM)} ${f(yMid - R)}`, "var(--en-zon)", nu.zonHuis);
      const a = Math.PI * 0.75;
      lijn(`M${f(xM + R * Math.cos(a))} ${f(yTop + R * Math.sin(a))}Q${f(xL)} ${f(yTop + R * 0.7)} ${f(xL)} ${f(yMid - R)}`, "var(--en-terug)", nu.terug);
    }
    lijn(`M${f(xL + R)} ${f(yMid)}L${f(xM - R)} ${f(yMid)}`, "var(--en-net)", nu.afname);
    if (metGas) lijn(`M${f(xR - R)} ${f(yMid)}L${f(xM + R)} ${f(yMid)}`, "var(--en-gas)", nu.gas);
    const xs = onder.map((_, i) => x0 + stap * (i + 0.5));
    onder.forEach((o, i) => {
      const xi = xs[i];
      const midden = (yMid + R + yBot - r) / 2;
      lijn(`M${f(xM)} ${f(yMid + R)}C${f(xM)} ${f(midden)} ${f(xi)} ${f(midden)} ${f(xi)} ${f(yBot - r)}`, o.kleur, o.ids ? o.ids.some((id) => nu.meter(id)) : nu.huis);
    });

    const bol = (x, y, straal, kleur, regels, extra = "") => {
      delen.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${straal}" class="bol" style="stroke:${kleur}"/>${extra}`);
      const hoogte = 15;
      const start = y - ((regels.length - 1) * hoogte) / 2;
      regels.forEach(([tekst, klasse, kleurTekst], i) => {
        delen.push(`<text x="${f(x)}" y="${f(start + i * hoogte + 4)}" class="${klasse}" text-anchor="middle"${kleurTekst ? ` style="fill:${kleurTekst}"` : ""}>${tekst}</text>`);
      });
    };
    const getalKwh = (v) => esc(kwh(v).replace(" kWh", ""));
    if (metZon) bol(xM, yTop, R, "var(--en-zon)", [["Zon", "bol-naam"], [getalKwh(c.zon), "bol-waarde"], ["kWh", "bol-naam"]]);
    bol(xL, yMid, R, "var(--en-net)", [
      ["Net", "bol-naam"],
      [`→ ${getalKwh(afname)}`, "bol-waarde"],
      ...(metZon || terug ? [[`← ${getalKwh(terug)}`, "bol-waarde", "var(--en-terug)"]] : [["kWh", "bol-naam"]]),
    ]);
    if (metGas) bol(xR, yMid, R, "var(--en-gas)", [["Gas", "bol-naam"], [esc(m3(c.gas).replace(" m³", "")), "bol-waarde"], ["m³", "bol-naam"]]);
    // Huisring verdeeld naar herkomst: zon en net.
    const omtrek = 2 * Math.PI * R;
    const zonDeel = huis ? (zelf / huis) * omtrek : 0;
    const ring = metZon && zonDeel > 0
      ? `<circle cx="${f(xM)}" cy="${f(yMid)}" r="${R}" class="bol-ring" style="stroke:var(--en-zon);stroke-dasharray:${f(zonDeel)} ${f(omtrek)}" transform="rotate(-90 ${f(xM)} ${f(yMid)})"/>`
      : "";
    bol(xM, yMid, R, "var(--en-net)", [["Huis", "bol-naam"], [getalKwh(huis), "bol-waarde"], ["kWh", "bol-naam"]], ring);
    onder.forEach((o, i) => {
      bol(xs[i], yBot, r, o.kleur, [[getalKwh(o.v), "bol-waarde"], ["kWh", "bol-naam"]]);
      delen.push(`<text x="${f(xs[i])}" y="${f(yBot + r + 15)}" class="bol-label" text-anchor="middle">${esc(o.naam)}</text>`);
      delen.push(`<text x="${f(xs[i])}" y="${f(yBot + r + 29)}" class="as" text-anchor="middle">${fmt(procent(o.v, huis))}%</text>`);
    });
    return `<section class="kaart">
      <h2>Waar ging de energie heen ${this._periodeNaam()}</h2>
      <div class="grafiek"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Energieverdeling: ${onder.map((o) => `${o.naam} ${kwh(o.v)}`).join(", ")}">${delen.join("")}</svg></div>
    </section>`;
  }

  _apparatenKaart(c) {
    const b = this._bronnen;
    if (!b.apparaten.length || !c) return "";
    // Een apparaat zonder statistiek (net toegevoegd) staat erbij met 0 kWh,
    // zolang de sensor bestaat; anders verschijnt het pas na de eerste statistiek.
    const rijen = b.apparaten
      .map((a) => ({ ...a, kwh: this._totaal(a.id) ?? (this._st(a.id) ? 0 : null) }))
      .filter((a) => a.kwh !== null);
    // Herkomst: het zon-deel tot de grens uit de integratie, plus wat er sinds
    // de grens bij kwam naar het aandeel zon van nu (de laadpaal: de teller
    // van de Laadplanner).
    const p = this._perioden[this._periode];
    const h = c.zon !== null ? p?.herkomst : null;
    if (h) {
      const sinds = Math.max(p.grens, p.begin);
      const autoId = this._autoId();
      const autoZon = this._extern("laadenergie_zon");
      const aandeelNu = this._zonAandeelNu();
      for (const a of rijen) {
        const r = h.apparaten?.[a.id];
        if (!r) continue;
        const erbij = Math.max(0, a.kwh - r.totaal);
        const zonErbij = a.id === autoId && autoZon ? Math.min(erbij, this._sinds(autoZon, sinds)) : erbij * aandeelNu;
        a.zon = Math.min(a.kwh, Math.max(0, r.zon + zonErbij));
      }
    }
    // Alleen apparaten die niet binnen een ander apparaat vallen tellen mee voor "overig".
    const hoofd = rijen.filter((a) => !a.binnen);
    const gemeten = som(hoofd.map((a) => a.kwh));
    const overig = Math.max(0, c.verbruik - gemeten);
    if (c.verbruik) {
      // Overig: de eigen zon die niet bij een apparaat terechtkwam, zodat geel
      // opgeteld gelijk is aan "zon" bij Stroom.
      const zon = h && hoofd.every((a) => a.zon !== undefined)
        ? Math.min(overig, Math.max(0, (c.zelf ?? 0) - som(hoofd.map((a) => a.zon))))
        : undefined;
      rijen.push({ naam: "Overig verbruik", kwh: overig, zon, klasse: "overig" });
    }
    // Alles op verbruik, "Overig" incluis; bij gelijk verbruik blijft de volgorde van de instellingen.
    rijen.sort((x, y) => y.kwh - x.kwh);
    // Balken lopen tot het aandeel in het totale verbruik, zodat de breedte klopt met het percentage.
    const max = c.verbruik || Math.max(0.001, ...rijen.map((a) => a.kwh));
    const metHerkomst = rijen.some((a) => a.zon !== undefined);
    const rij = (a) => {
      const breedte = Math.min(100, (a.kwh / max) * 100);
      const gesplitst = a.zon !== undefined;
      const zonDeel = gesplitst && a.kwh > 0 ? (a.zon / a.kwh) * 100 : 0;
      const balk = gesplitst
        ? `<span class="vulling ${a.klasse || ""}" style="width:${breedte}%"><i class="zon" style="width:${zonDeel}%"></i><i class="net"></i></span>`
        : `<span class="${a.klasse || ""}" style="width:${breedte}%"></span>`;
      const verdeling = gesplitst && a.kwh > 0
        ? `<div class="herkomst sub"><span><i class="stip" style="background:var(--en-zon)"></i>zon ${kwh(a.zon)} (${fmt(zonDeel)}%)</span><span><i class="stip" style="background:var(--en-net)"></i>net ${kwh(a.kwh - a.zon)}</span></div>`
        : "";
      return `<div class="apparaat">
        <div class="rij"><span class="apparaat-naam">${esc(a.naam)}</span><span class="sub">${kwh(a.kwh)}${c.verbruik ? ` · ${fmt(procent(a.kwh, c.verbruik))}%` : ""}</span></div>
        <div class="balk-bak">${balk}</div>
        ${verdeling}
      </div>`;
    };
    const legenda = metHerkomst
      ? `<div class="legenda kop"><span><i style="background:var(--en-zon)"></i>zon</span><span><i style="background:var(--en-net)"></i>net</span></div>`
      : "";
    return `<section class="kaart">
      <div class="rij"><h2>Apparaten ${this._periodeNaam()}</h2>${legenda}</div>
      ${rijen.map(rij).join("")}
    </section>`;
  }

  // -- Stroom ---------------------------------------------------------------

  _stroom() {
    const b = this._bronnen;
    const c = this._cijfers();
    const zekering = this._data.hoofdzekering_a || 25;
    const fasen = [1, 2, 3].map((n) => ({
      naam: `L${n}`,
      w: this._watt(`fase_vermogen_${n}`),
      a: this._rolGetal(`fase_stroom_${n}`),
    })).filter((f) => f.w !== null || f.a !== null);
    const faseRijen = fasen.map((f) => {
      // 0 A in het midden: afname naar rechts, teruglevering naar links, elk tot de hoofdzekering.
      const deel = f.a === null ? 0 : Math.min(100, (Math.abs(f.a) / zekering) * 100);
      const richting = (f.w ?? f.a) < 0 ? "terug" : "afname";
      // Vanaf 85% van de hoofdzekering rood, in beide richtingen.
      const hoog = deel >= 85 ? " hoog" : "";
      return `<div class="fase">
        <div class="rij"><span class="rij-titel">${f.naam}</span><span class="sub">${f.a === null ? "" : `${fmt(f.a, 1)} A`}${f.w === null ? "" : ` · ${kw(f.w)}`}</span></div>
        <div class="fasebalk"><span class="${richting}${hoog}" style="width:${deel / 2}%"></span></div>
      </div>`;
    }).join("");
    const afname = this._staven(b.afname);
    const terug = this._staven(b.terug);
    const zon = this._staven(b.zon);
    const prijsNu = this._prijs(b.stroomprijs, b.vasteStroomprijs);
    const gemPrijs = c && c.afname && c.kostAfname !== null ? c.kostAfname / c.afname : null;

    return `
      ${this._live_kaart(false)}
      <section class="kaart">
        <div class="rij"><h2>Afgelopen uur</h2><span class="label">live</span></div>
        <div class="grafiek">${this._liveGrafiek(this._grafiekBreedte)}</div>
        <div class="legenda">
          <span><i style="background:var(--en-net)"></i>afname</span>
          <span><i style="background:var(--en-terug)"></i>teruglevering</span>
        </div>
      </section>
      ${fasen.length ? `<section class="kaart"><div class="rij"><h2>Belasting per fase</h2><span class="label">hoofdzekering ${fmt(zekering)} A</span></div>${faseRijen}<div class="fase-schaal"><span>teruglevering ${fmt(zekering)} A</span><span>0</span><span>afname ${fmt(zekering)} A</span></div></section>` : ""}
      ${this._segment()}
      <section class="raster">
        ${this._tegel("Afname", kwh(c?.afname), c?.kostAfname === null || !c ? "" : euro(c.kostAfname), "var(--en-net)")}
        ${b.terug.length ? this._tegel("Teruglevering", kwh(c?.terug), !c?.vergoeding ? "" : `${euro(c.vergoeding)} vergoed`, "var(--en-terug)") : ""}
        ${b.zon.length ? this._tegel("Zon zelf gebruikt", kwh(c?.zelf), c?.zon ? `van ${kwh(c.zon)} opgewekt` : "", "var(--en-zon)") : ""}
        ${this._tegel("Netto kosten", c?.kostStroom === null || !c ? "–" : euro(c.kostStroom), gemPrijs === null ? "" : `gemiddeld € ${fmt(gemPrijs, 3)}/kWh`)}
      </section>
      <section class="kaart">
        <h2>${{ dag: "Per uur", week: "Per dag", maand: "Per dag", jaar: "Per maand" }[this._periode]}</h2>
        <div class="grafiek">${this._stroomGrafiek(this._grafiekBreedte, afname, terug, zon)}</div>
        <div class="legenda">
          <span><i style="background:var(--en-net)"></i>afname</span>
          ${b.terug.length ? '<span><i style="background:var(--en-terug)"></i>teruglevering</span>' : ""}
          ${b.zon.length ? '<span><i class="lijn" style="border-color:var(--en-zon)"></i>zon</span>' : ""}
        </div>
      </section>
      ${b.stroomprijs || prijsNu !== null ? `<section class="kaart">
        <div class="rij"><h2>Stroomprijs ${this._prijsPlanning()?.some((p) => p.tot > middernacht(middernacht() + 36 * UUR)) ? "vandaag en morgen" : "vandaag"}</h2><span class="label">nu € ${fmt(prijsNu, 3)}/kWh</span></div>
        ${b.stroomprijs ? `<div class="grafiek">${this._prijsGrafiek(this._grafiekBreedte)}</div>` : '<p class="sub">Vaste prijs uit de energie-instellingen.</p>'}
      </section>` : ""}
      ${this._optiesKaart()}`;
  }

  // Netvermogen van het afgelopen uur, gebundeld per halve minuut.
  _liveGrafiek(breedte) {
    const punten = this._live;
    if (!this._extern("net_vermogen")) return '<p class="sub">Geen netvermogen gekoppeld (opties).</p>';
    if (punten.length < 2) return '<p class="sub">Wachten op metingen…</p>';
    const nu = Date.now();
    const t0 = nu - LIVE_VENSTER;
    const stap = 30_000;
    const vakken = [];
    let i = 0;
    let laatste = punten[0].v;
    for (let t = t0; t < nu; t += stap) {
      const waarden = [];
      while (i < punten.length && punten[i].t < t + stap) {
        if (punten[i].t >= t) waarden.push(punten[i].v);
        laatste = punten[i].v;
        i++;
      }
      if (t + stap < punten[0].t) continue;
      vakken.push({ t, v: waarden.length ? som(waarden) / waarden.length : laatste });
    }
    const W = Math.max(280, Math.round(breedte));
    const H = W < 500 ? 150 : 180;
    const m = { l: 36, r: 8, t: 20, b: 22 };
    const xt = (t) => m.l + ((t - t0) / LIVE_VENSTER) * (W - m.l - m.r);
    // Y-as mee met het vermogen; vanaf 0, zodat de staven kloppen.
    const hi = Math.max(100, ...vakken.map((v) => v.v));
    const lo = Math.min(0, ...vakken.map((v) => v.v));
    const schaal = [50, 100, 200, 500, 1000, 2000, 5000].find((s) => (hi - lo) / s <= 4) || 10000;
    const boven = Math.ceil(hi / schaal) * schaal;
    const onder = Math.floor(lo / schaal) * schaal;
    const y = (w) => m.t + (1 - (w - onder) / (boven - onder)) * (H - m.t - m.b);
    const delen = [];
    for (let w = onder; w <= boven; w += schaal) {
      delen.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${y(w)}" y2="${y(w)}" class="${w === 0 ? "nul-lijn" : "raster-lijn"}"/>`);
      delen.push(`<text x="${m.l - 5}" y="${y(w) + 4}" class="as as-l">${fmt(w / 1000, schaal < 100 ? 2 : schaal < 1000 ? 1 : 0)}</text>`);
    }
    const breed = Math.max(1, (W - m.l - m.r) / (LIVE_VENSTER / stap) - 0.6);
    for (const v of vakken) {
      const x = xt(v.t);
      if (v.v >= 0) delen.push(`<rect x="${x.toFixed(1)}" y="${y(v.v).toFixed(1)}" width="${breed.toFixed(1)}" height="${(y(0) - y(v.v)).toFixed(1)}" class="balk-net"/>`);
      else delen.push(`<rect x="${x.toFixed(1)}" y="${y(0).toFixed(1)}" width="${breed.toFixed(1)}" height="${(y(v.v) - y(0)).toFixed(1)}" class="balk-terug"/>`);
    }
    for (const min of [60, 45, 30, 15]) {
      const x = xt(nu - min * MIN);
      delen.push(`<text x="${x}" y="${H - 6}" class="as as-m">−${min} min</text>`);
    }
    delen.push(`<text x="${W - m.r}" y="${H - 6}" class="as as-e">nu</text>`);
    delen.push(`<text x="${m.l - 5}" y="10" class="as as-l">kW</text>`);
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Netvermogen afgelopen uur">${delen.join("")}</svg>`;
  }

  _vakLabel(s, i, aantal, W) {
    const vak = VAK[this._periode];
    if (vak === "hour") {
      const uur = new Date(s.t).getHours();
      return uur % (W < 500 ? 6 : 3) === 0 ? String(uur).padStart(2, "0") : "";
    }
    if (vak === "day") {
      if (aantal <= 7) return this._tijd(s.t, { weekday: "short" });
      const dag = new Date(s.t).getDate();
      return dag === 1 || dag % (W < 500 ? 5 : 3) === 0 ? String(dag) : "";
    }
    const naam = this._tijd(s.t, { month: "short" }).replace(".", "");
    return W < 420 ? naam.slice(0, 1) : naam;
  }

  // Afname omhoog, teruglevering omlaag, zon als lijn.
  _stroomGrafiek(breedte, afname, terug, zon) {
    if (!afname.length) return '<p class="sub">Laden…</p>';
    const W = Math.max(280, Math.round(breedte));
    const H = W < 500 ? 200 : 230;
    const m = { l: 36, r: 8, t: 20, b: 22 };
    const n = afname.length;
    const kolom = (W - m.l - m.r) / n;
    const balk = Math.max(2, kolom * 0.7);
    const terugW = (i) => terug[i]?.v || 0;
    const hi = Math.max(0.1, ...afname.map((s) => s.v || 0), ...zon.map((s) => s.v || 0));
    const lo = -Math.max(0, ...afname.map((_, i) => terugW(i)));
    const schaalStap = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((s) => (hi - lo) / s <= 5) || 5000;
    const boven = Math.ceil(hi / schaalStap) * schaalStap;
    const onder = Math.floor(lo / schaalStap) * schaalStap;
    const y = (k) => m.t + (1 - (k - onder) / (boven - onder)) * (H - m.t - m.b);
    const delen = [];
    for (let k = onder; k <= boven + 1e-9; k += schaalStap) {
      delen.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${y(k)}" y2="${y(k)}" class="${Math.abs(k) < 1e-9 ? "nul-lijn" : "raster-lijn"}"/>`);
      delen.push(`<text x="${m.l - 5}" y="${y(k) + 4}" class="as as-l">${fmt(k, schaalStap < 0.1 ? 2 : schaalStap < 1 ? 1 : 0)}</text>`);
    }
    afname.forEach((s, i) => {
      const x = m.l + i * kolom + (kolom - balk) / 2;
      const lopend = s.lopend;
      if (s.v) delen.push(`<rect x="${x.toFixed(1)}" y="${y(s.v).toFixed(1)}" width="${balk.toFixed(1)}" height="${(y(0) - y(s.v)).toFixed(1)}" class="balk-net ${lopend ? "lopend" : ""}"/>`);
      const t = terugW(i);
      if (t) delen.push(`<rect x="${x.toFixed(1)}" y="${y(0).toFixed(1)}" width="${balk.toFixed(1)}" height="${(y(-t) - y(0)).toFixed(1)}" class="balk-terug ${lopend ? "lopend" : ""}"/>`);
      const label = this._vakLabel(s, i, n, W);
      if (label) delen.push(`<text x="${x + balk / 2}" y="${H - 6}" class="as as-m">${label}</text>`);
    });
    const zonPunten = zon.filter((s) => s.v !== null);
    if (zonPunten.length > 1) {
      const pad = zonPunten.map((s, j) => `${j ? "L" : "M"}${(m.l + afname.findIndex((a) => a.t === s.t) * kolom + kolom / 2).toFixed(1)},${y(s.v).toFixed(1)}`).join("");
      delen.push(`<path d="${pad}" class="lijn" style="stroke:var(--en-zon)"/>`);
    }
    delen.push(`<text x="${m.l - 5}" y="10" class="as as-l">kWh</text>`);
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Afname en teruglevering in kWh">${delen.join("")}</svg>`;
  }

  // Bekende uurprijzen vanaf vannacht 00:00 uit het attribuut `prices` van de prijssensor
  // (Frank Energie: vandaag, en na de dagelijkse verversing rond 15:00 ook morgen).
  // Heeft de prijssensor uit de energie-instellingen zo'n lijst niet (bijv. een eigen
  // template-sensor), dan de sensor van de prijsleverancier zoeken die hem wel heeft.
  // Null als er geen lijst is; dan valt de grafiek terug op de geschiedenis.
  _prijsLijst() {
    const isLijst = (st) => {
      const p = st?.attributes?.prices;
      return Array.isArray(p) && p.length && p[0]?.from !== undefined && p[0]?.till !== undefined && p[0]?.price !== undefined;
    };
    const eigen = this._st(this._bronnen?.stroomprijs);
    if (isLijst(eigen)) return eigen.attributes.prices;
    if (!isLijst(this._st(this._prijsLijstId))) {
      const kandidaten = Object.keys(this._hass?.states || {})
        .filter((id) => id.startsWith("sensor.") && isLijst(this._hass.states[id]))
        // Stroom, niet gas; bij voorkeur de all-in prijs.
        .filter((id) => !id.includes("gas"))
        .sort((a, b) => (b.includes("all_in") ? 1 : 0) - (a.includes("all_in") ? 1 : 0));
      this._prijsLijstId = kandidaten[0] || null;
    }
    return this._st(this._prijsLijstId)?.attributes?.prices || null;
  }

  _prijsPlanning() {
    const lijst = this._prijsLijst();
    if (!Array.isArray(lijst)) return null;
    const t0 = middernacht();
    const blokken = lijst
      .map((p) => ({ van: Date.parse(p.from), tot: Date.parse(p.till), v: getal(p.price) }))
      .filter((p) => Number.isFinite(p.van) && Number.isFinite(p.tot) && p.tot > t0 && p.v !== null)
      .sort((x, y) => x.van - y.van);
    return blokken.length ? blokken : null;
  }

  // Staafdiagram van de stroomprijs vanaf vannacht tot de laatst bekende prijs: het lopende
  // uur in een afwijkende kleur met de prijs erbij. Past alles niet ruim naast elkaar
  // (mobiel), dan twee grafieken onder elkaar: vandaag en morgen, met dezelfde schaal.
  _prijsGrafiek(breedte) {
    const planning = this._prijsPlanning();
    const nu = Date.now();
    let blokken;
    if (planning) {
      blokken = planning;
    } else {
      const reeks = this._prijzen?.reeks || [];
      if (!this._prijzen) return '<p class="sub">Laden…</p>';
      if (!reeks.length) return '<p class="sub">Geen prijzen voor vandaag.</p>';
      blokken = reeks.map((p, i) => ({ van: p.t, tot: reeks[i + 1]?.t ?? nu, v: p.v }));
    }
    const W = Math.max(280, Math.round(breedte));
    const t0 = middernacht();
    const morgen = middernacht(t0 + 36 * UUR);
    const overmorgen = middernacht(morgen + 36 * UUR);
    const metMorgen = blokken.some((p) => p.tot > morgen);
    const waarden = blokken.map((p) => p.v);
    // Y-as rond de prijzen van vandaag: alleen tot 0 als de prijzen er dichtbij
    // komen of erdoorheen gaan, zodat de onderlinge verschillen zichtbaar zijn.
    const max = Math.max(...waarden);
    const min = Math.min(...waarden);
    const marge = Math.max((max - min) * 0.15, 0.01);
    const hi = max < 0 ? Math.min(0, max + marge) : max + marge;
    const lo = min > 0 ? Math.max(0, min - marge) : min - marge;
    const stap = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5].find((s) => Math.ceil(hi / s) - Math.floor(lo / s) <= 5) || 1;
    const onder = Math.floor(lo / stap + 1e-9) * stap;
    const schaal = { boven: Math.max(Math.ceil(hi / stap - 1e-9) * stap, onder + stap), onder, stap };
    // Tijdgewogen gemiddelde over alle bekende prijzen.
    const duur = som(blokken.map((p) => p.tot - p.van));
    const gem = som(blokken.map((p) => p.v * (p.tot - p.van))) / Math.max(1, duur);
    // Goedkoopste en duurste derde van alle bekende prijzen (gelijke prijzen
    // vallen altijd in dezelfde groep).
    const oplopend = [...waarden].sort((a, b) => a - b);
    const grensLaag = oplopend[Math.ceil(oplopend.length / 3) - 1];
    const grensHoog = oplopend[Math.ceil((oplopend.length * 2) / 3) - 1];
    const groep = (v) => (max === min ? "midden" : v <= grensLaag ? "goedkoop" : v <= grensHoog ? "midden" : "duur");
    blokken = blokken.map((p) => ({ ...p, groep: groep(p.v) }));
    // 48 staven naast elkaar alleen als elke staaf minstens 12 px breed wordt.
    const samen = metMorgen && W >= 640;
    const grafieken = !metMorgen
      ? [this._prijsStaven(blokken, t0, morgen, W, schaal, gem, nu, "")]
      : samen
        ? [this._prijsStaven(blokken, t0, overmorgen, W, schaal, gem, nu, "")]
        : [
            this._prijsStaven(blokken, t0, morgen, W, schaal, gem, nu, "Vandaag"),
            this._prijsStaven(blokken, morgen, overmorgen, W, schaal, gem, nu, new Date(morgen).toLocaleDateString("nl-NL", { weekday: "long" }).replace(/^./, (c) => c.toUpperCase())),
          ];
    const hint = planning && !metMorgen ? '<span>prijzen voor morgen volgen rond 15:00</span>' : "";
    return `${grafieken.join("")}
      <div class="legenda"><span><i style="background:var(--en-prijs-goedkoop)"></i>goedkoopste derde</span><span><i style="background:var(--en-prijs-midden)"></i>middelste derde</span><span><i style="background:var(--en-prijs-duur)"></i>duurste derde</span><span><i style="background:transparent;border:1.5px solid var(--primary-text-color);box-sizing:border-box"></i>nu</span><span><i class="lijn streep" style="border-color:var(--secondary-text-color)"></i>gemiddeld € ${fmt(gem, 3)}</span><span>laagst € ${fmt(Math.min(...waarden), 3)} · hoogst € ${fmt(Math.max(...waarden), 3)}</span>${hint}</div>`;
  }

  // Eén staafdiagram van t0 tot t1 met een vaste y-schaal.
  _prijsStaven(blokken, t0, t1, W, schaal, gem, nu, titel) {
    const H = 160;
    const m = { l: 40, r: 8, t: titel ? 40 : 24, b: 22 };
    const span = t1 - t0;
    const xt = (t) => m.l + ((Math.max(t0, Math.min(t1, t)) - t0) / span) * (W - m.l - m.r);
    const { boven, onder, stap } = schaal;
    const y = (v) => m.t + (1 - (v - onder) / (boven - onder)) * (H - m.t - m.b);
    const delen = [];
    if (titel) delen.push(`<text x="${m.l}" y="22" class="as as-b grafiek-titel">${esc(titel)}</text>`);
    for (let v = onder; v <= boven + 1e-9; v += stap) {
      delen.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="${Math.abs(v) < 1e-9 ? "nul-lijn" : "raster-lijn"}"/>`);
      delen.push(`<text x="${m.l - 5}" y="${y(v) + 4}" class="as as-l">${fmt(v, 2)}</text>`);
    }
    // Staven groeien vanaf 0, of vanaf de rand van de as als 0 erbuiten valt.
    const basis = Math.min(boven, Math.max(onder, 0));
    let huidig = null;
    for (const p of blokken) {
      if (p.tot <= t0 || p.van >= t1) continue;
      const x1 = xt(p.van);
      const x2 = xt(p.tot);
      const gat = Math.min(2, (x2 - x1) * 0.2);
      const boven0 = p.v >= basis;
      const ya = boven0 ? y(p.v) : y(basis);
      const hoog = Math.max(1, Math.abs(y(p.v) - y(basis)));
      const nuHier = p.van <= nu && nu < p.tot;
      const klasse = `prijs-staaf ${p.groep}${nuHier ? " nu" : p.tot <= nu ? " voorbij" : ""}`;
      delen.push(`<rect x="${(x1 + gat / 2).toFixed(1)}" y="${ya.toFixed(1)}" width="${Math.max(1, x2 - x1 - gat).toFixed(1)}" height="${hoog.toFixed(1)}" rx="1.5" class="${klasse}"/>`);
      if (nuHier) huidig = { x: (x1 + x2) / 2, top: boven0 ? y(p.v) : y(basis), v: p.v };
    }
    const xa = xt(Math.max(t0, blokken[0].van));
    const xb = xt(Math.min(t1, blokken[blokken.length - 1].tot));
    if (xb > xa) delen.push(`<line x1="${xa}" x2="${xb}" y1="${y(gem)}" y2="${y(gem)}" class="lijn streep" style="stroke:var(--secondary-text-color)"/>`);
    if (huidig) {
      const tx = Math.max(m.l + 26, Math.min(W - m.r - 26, huidig.x));
      delen.push(`<text x="${tx.toFixed(1)}" y="${(huidig.top - 6).toFixed(1)}" class="prijs-label">€ ${fmt(huidig.v, 3)}</text>`);
    }
    const uren = Math.round(span / UUR);
    const elk = uren > 24 ? (W < 900 ? 6 : 3) : W < 500 ? 6 : 3;
    for (let uur = 0; uur <= uren; uur += elk) {
      const t = t0 + uur * UUR;
      const tekst = uur > 0 && uur % 24 === 0 && uur < uren
        ? new Date(t).toLocaleDateString("nl-NL", { weekday: "short" })
        : `${String(uur % 24).padStart(2, "0")}:00`;
      delen.push(`<text x="${xt(t)}" y="${H - 6}" class="as ${uur === 0 ? "as-b" : uur === uren ? "as-e" : "as-m"}">${tekst}</text>`);
    }
    const svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Stroomprijs ${esc(titel || "vandaag")}">${delen.join("")}</svg>`;
    // Tooltip: het blok onder de muis met tijdvak en prijs.
    return this._tipVak(`prijs-${t0}`, W, svg, (x) => {
      if (x < m.l || x > W - m.r) return null;
      const t = t0 + ((x - m.l) / (W - m.l - m.r)) * span;
      const p = blokken.find((b) => b.van <= t && t < b.tot && b.tot > t0 && b.van < t1);
      if (!p) return null;
      const dag = this._tijd(p.van, { weekday: "short", day: "numeric", month: "short" });
      const verschil = gem ? ((p.v - gem) / Math.abs(gem)) * 100 : 0;
      const tov = Math.abs(verschil) < 0.5 ? "gelijk aan gemiddeld" : `${fmt(Math.abs(verschil))}% ${verschil < 0 ? "onder" : "boven"} gemiddeld`;
      const nuHier = p.van <= nu && nu < p.tot;
      const groepNaam = { goedkoop: "goedkoopste derde", midden: "middelste derde", duur: "duurste derde" }[p.groep];
      return {
        html: `<div class="kopregel">${esc(dag)}, ${esc(this._tijd(p.van))} – ${esc(this._tijd(p.tot))}${nuHier ? " (nu)" : ""}</div>
          <div class="waarde"><i style="background:var(--en-prijs-${p.groep})"></i>prijs<b>€ ${fmt(p.v, 3)} per kWh</b></div>
          <div class="bron">${groepNaam} · ${tov}</div>`,
        vlak: { x1: xt(p.van), x2: xt(p.tot), boven: m.t, onder: H - m.b },
        boven: m.t,
      };
    });
  }

  // Grafiek met tooltip: `vind(x)` geeft voor een x in svg-eenheden
  // { html, boven, vlak? } terug, of null voor geen tooltip.
  _tipVak(sleutel, W, svg, vind) {
    (this._tips ??= new Map()).set(sleutel, vind);
    return `<div class="tipvak" data-tip="${sleutel}" data-w="${W}">${svg}</div>`;
  }

  _tip(ev) {
    const vak = ev?.target?.closest?.(".tipvak");
    for (const oud of this.shadowRoot.querySelectorAll(".tip, .tip-vlak")) {
      if (!vak || oud.parentNode !== vak) oud.remove();
    }
    if (!vak) return;
    const vind = this._tips?.get(vak.dataset.tip);
    const svg = vak.querySelector("svg");
    if (!vind || !svg) return;
    const rect = svg.getBoundingClientRect();
    const schaal = rect.width / Number(vak.dataset.w);
    const uit = vind((ev.clientX - rect.left) / schaal);
    vak.querySelectorAll(".tip-vlak").forEach((e) => e.remove());
    if (!uit) {
      vak.querySelector(".tip")?.remove();
      return;
    }
    if (uit.vlak) {
      const vlak = document.createElement("div");
      vlak.className = "tip-vlak";
      vlak.style.cssText = `left:${uit.vlak.x1 * schaal}px;width:${(uit.vlak.x2 - uit.vlak.x1) * schaal}px;top:${uit.vlak.boven * schaal}px;height:${(uit.vlak.onder - uit.vlak.boven) * schaal}px`;
      vak.prepend(vlak);
    }
    let tip = vak.querySelector(".tip");
    if (!tip) {
      tip = document.createElement("div");
      tip.className = "tip";
      vak.appendChild(tip);
    }
    tip.innerHTML = uit.html;
    // Naast de muis, binnen de breedte van de grafiek.
    const px = ev.clientX - vak.getBoundingClientRect().left;
    const breed = tip.offsetWidth;
    tip.style.left = `${px + 14 + breed > vak.clientWidth ? Math.max(0, px - 14 - breed) : px + 14}px`;
    tip.style.top = `${(uit.boven ?? 0) * schaal}px`;
  }

  // -- Gas ------------------------------------------------------------------

  _gasTab() {
    const b = this._bronnen;
    if (!b.gas.length) return `<section class="kaart">Er staat geen gasmeter in de energie-instellingen van Home Assistant.</section>`;
    const c = this._cijfers();
    const vandaag = this._cijfers("dag");
    const uur = this._gasUur();
    const prijs = this._prijs(b.gasprijs, b.vasteGasprijs);
    const vj = this._vorigJaar[this._periode]?.gas;
    const verschil = c?.gas !== null && c?.gas !== undefined && vj ? procent(c.gas - vj, vj) : null;
    const chip = verschil === null ? "" : `<span class="chip ${verschil <= 0 ? "goed" : "let-op"}">${verschil >= 0 ? "+" : "−"}${fmt(Math.abs(verschil))}%</span>`;
    const staven = this._staven(b.gas);
    const dagen = this._dagen();
    return `
      <section class="kaart held-net">
        <div>
          <div class="label"><span class="live"></span>Gas vandaag</div>
          <div class="groot">${vandaag?.gas === null || !vandaag ? "–" : fmt(vandaag.gas, 2)} <small>m³</small></div>
          <div class="sub">${vandaag?.kostGas === null || !vandaag ? "" : euro(vandaag.kostGas)}</div>
        </div>
        <div class="rechts">
          <div class="sub">afgelopen uur ${uur === null ? "–" : m3(uur)}</div>
          <div class="sub">prijs ${prijs === null ? "–" : `€ ${fmt(prijs, 3)}/m³`}</div>
        </div>
      </section>
      ${this._segment()}
      <section class="raster">
        ${this._tegel(`Gas ${this._periodeNaam()}`, m3(c?.gas), vj ? `vorig jaar t/m vandaag ${m3(vj)} ${chip}` : "", "var(--en-gas)")}
        ${this._tegel("Kosten", c?.kostGas === null || !c ? "–" : euro(c.kostGas), this._periode === "dag" || !c?.kostGas ? "" : `${euro(c.kostGas / dagen)} per dag`)}
        ${this._periode === "dag" ? "" : this._tegel("Gemiddeld per dag", c?.gas === null || !c ? "–" : m3(c.gas / dagen), `${dagen} ${dagen === 1 ? "dag" : "dagen"}`)}
      </section>
      <section class="kaart">
        <h2>${{ dag: "Per uur", week: "Per dag", maand: "Per dag", jaar: "Per maand" }[this._periode]}</h2>
        <div class="grafiek">${this._gasGrafiek(this._grafiekBreedte, staven)}</div>
      </section>
      ${this._optiesKaart()}`;
  }

  _gasGrafiek(breedte, staven) {
    if (!staven.length) return '<p class="sub">Laden…</p>';
    const W = Math.max(280, Math.round(breedte));
    const H = 180;
    const m = { l: 36, r: 8, t: 20, b: 22 };
    const n = staven.length;
    const kolom = (W - m.l - m.r) / n;
    const balk = Math.max(2, kolom * 0.7);
    const hi = Math.max(0.05, ...staven.map((s) => s.v || 0));
    const stap = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500].find((s) => hi / s <= 4) || 1000;
    const boven = Math.ceil(hi / stap) * stap;
    const y = (v) => m.t + (1 - v / boven) * (H - m.t - m.b);
    const delen = [];
    for (let v = 0; v <= boven + 1e-9; v += stap) {
      delen.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="raster-lijn"/>`);
      delen.push(`<text x="${m.l - 5}" y="${y(v) + 4}" class="as as-l">${fmt(v, stap < 1 ? (stap < 0.1 ? 2 : 1) : 0)}</text>`);
    }
    staven.forEach((s, i) => {
      const x = m.l + i * kolom + (kolom - balk) / 2;
      const lopend = s.lopend;
      if (s.v) delen.push(`<rect x="${x.toFixed(1)}" y="${y(s.v).toFixed(1)}" width="${balk.toFixed(1)}" height="${(y(0) - y(s.v)).toFixed(1)}" rx="2" class="balk-gas ${lopend ? "lopend" : ""}"/>`);
      const label = this._vakLabel(s, i, n, W);
      if (label) delen.push(`<text x="${x + balk / 2}" y="${H - 6}" class="as as-m">${label}</text>`);
    });
    delen.push(`<text x="${m.l - 5}" y="10" class="as as-l">m³</text>`);
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gasverbruik in m³">${delen.join("")}</svg>`;
  }

  // -- Kosten ---------------------------------------------------------------

  _kostenTab() {
    const b = this._bronnen;
    const segment = this._segment();
    if (!b.kostAfname.length && !b.vergoeding.length && !b.kostGas.length) {
      return `${segment}<section class="kaart">Home Assistant houdt voor deze meters geen kosten bij. Stel in de energie-instellingen een prijs in bij stroom en gas. ${this._hass?.user?.is_admin ? '<div class="knoppen"><button class="knop" data-actie="instellingen">Energie-instellingen</button></div>' : ""}</section>`;
    }
    const c = this._cijfers();
    if (!c) return `${segment}<section class="kaart"><p class="sub">Laden…</p></section>`;
    const dagen = this._dagen();
    const perDag = this._periode !== "dag" && c.kosten !== null;
    const prijsPer = (kosten, hoeveelheid, eenheid) =>
      kosten === null || !hoeveelheid ? "" : `gemiddeld € ${fmt(kosten / hoeveelheid, 3)}/${eenheid}`;
    const deel = (w) => procent(Math.max(0, w ?? 0), Math.max(0, c.kostAfname ?? 0) + Math.max(0, c.kostGas ?? 0));
    const vak = VAK[this._periode];
    const afname = this._staven(b.kostAfname);
    const vergoeding = this._staven(b.vergoeding);
    const gas = this._staven(b.kostGas);
    const lengte = Math.max(afname.length, vergoeding.length, gas.length);
    const vakken = [];
    for (let i = 0; i < lengte; i++) {
      const s = afname[i] || vergoeding[i] || gas[i];
      const a = afname[i]?.v ?? null, v = vergoeding[i]?.v ?? null, g = gas[i]?.v ?? null;
      vakken.push({ ...s, afname: a || 0, vergoeding: v || 0, gas: g || 0, totaal: a === null && v === null && g === null ? null : (a || 0) - (v || 0) + (g || 0) });
    }
    const gevuld = vakken.filter((s) => s.totaal !== null && !s.toekomst);
    const afgerond = gevuld.filter((s) => !s.lopend);
    const vakNaam = (s) => vak === "hour"
      ? `${this._tijd(s.t)}–${this._tijd(volgendVak(vak, s.t))}`
      : vak === "day" ? this._tijd(s.t, { weekday: "short", day: "numeric", month: "short" }) : this._tijd(s.t, { month: "long" });
    const uiterst = (lijst, kies) => lijst.reduce((x, s) => (x === null || kies(s.totaal, x.totaal) ? s : x), null);
    const duurst = uiterst(afgerond, (a, b2) => a > b2);
    const goedkoopst = uiterst(afgerond, (a, b2) => a < b2);
    const vakWoord = { hour: "uur", day: "dag", month: "maand" }[vak];
    return `
      ${segment}
      <section class="kaart">
        <div class="label">Kosten ${this._periodeNaam()}</div>
        <div class="groot">${c.kosten === null ? "–" : euro(c.kosten)}</div>
        ${perDag ? `<div class="sub">gemiddeld ${euro(c.kosten / dagen)} per dag over ${dagen} ${dagen === 1 ? "dag" : "dagen"}</div>` : ""}
        ${c.kostAfname || c.kostGas ? `<div class="splits"><span style="width:${deel(c.kostAfname)}%;background:var(--en-net)"></span><span style="width:${deel(c.kostGas)}%;background:var(--en-gas)"></span></div>
        <div class="legenda"><span><i style="background:var(--en-net)"></i>stroom ${fmt(deel(c.kostAfname))}%</span><span><i style="background:var(--en-gas)"></i>gas ${fmt(deel(c.kostGas))}%</span></div>` : ""}
      </section>
      <section class="raster">
        ${b.kostAfname.length ? this._tegel("Stroom afname", euro(c.kostAfname), `${kwh(c.afname)}<br>${prijsPer(c.kostAfname, c.afname, "kWh")}`, "var(--en-net)") : ""}
        ${b.vergoeding.length ? this._tegel("Teruglevering", c.vergoeding === null ? "–" : euro(-c.vergoeding), `${kwh(c.terug)}<br>${prijsPer(c.vergoeding, c.terug, "kWh")}`, "var(--en-terug)") : ""}
        ${b.kostAfname.length && b.vergoeding.length ? this._tegel("Stroom netto", euro(c.kostStroom), perDag ? `${euro(c.kostStroom / dagen)} per dag` : "") : ""}
        ${b.kostGas.length ? this._tegel("Gas", euro(c.kostGas), `${m3(c.gas)}<br>${prijsPer(c.kostGas, c.gas, "m³")}`, "var(--en-gas)") : ""}
      </section>
      <section class="kaart">
        <h2>${{ dag: "Per uur", week: "Per dag", maand: "Per dag", jaar: "Per maand" }[this._periode]}</h2>
        <div class="grafiek">${this._kostenGrafiek(this._grafiekBreedte, vakken)}</div>
        <div class="legenda">
          ${b.kostAfname.length ? '<span><i style="background:var(--en-net)"></i>stroom</span>' : ""}
          ${b.kostGas.length ? '<span><i style="background:var(--en-gas)"></i>gas</span>' : ""}
          ${b.vergoeding.length ? '<span><i style="background:var(--en-terug)"></i>teruglevering</span>' : ""}
        </div>
        ${afgerond.length > 1 && duurst.totaal !== goedkoopst.totaal ? `<div class="kosten-rijen">
          <div class="rij"><span>Duurste ${vakWoord}</span><span>${esc(vakNaam(duurst))} · ${euro(duurst.totaal)}</span></div>
          <div class="rij"><span>Goedkoopste ${vakWoord}</span><span>${esc(vakNaam(goedkoopst))} · ${euro(goedkoopst.totaal)}</span></div>
        </div>` : ""}
      </section>
      ${this._optiesKaart()}`;
  }

  // Stroom en gas gestapeld omhoog, de terugleververgoeding omlaag, in euro.
  _kostenGrafiek(breedte, vakken) {
    if (!vakken.length) return '<p class="sub">Laden…</p>';
    const W = Math.max(280, Math.round(breedte));
    const H = W < 500 ? 200 : 230;
    const m = { l: 36, r: 8, t: 20, b: 22 };
    const n = vakken.length;
    const kolom = (W - m.l - m.r) / n;
    const balk = Math.max(2, kolom * 0.7);
    const hi = Math.max(0.05, ...vakken.map((s) => s.afname + s.gas));
    const lo = -Math.max(0, ...vakken.map((s) => s.vergoeding));
    const stap = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => (hi - lo) / s <= 5) || 2000;
    const boven = Math.ceil(hi / stap) * stap;
    const onder = Math.floor(lo / stap) * stap;
    const y = (k) => m.t + (1 - (k - onder) / (boven - onder)) * (H - m.t - m.b);
    const delen = [];
    for (let k = onder; k <= boven + 1e-9; k += stap) {
      delen.push(`<line x1="${m.l}" x2="${W - m.r}" y1="${y(k)}" y2="${y(k)}" class="${Math.abs(k) < 1e-9 ? "nul-lijn" : "raster-lijn"}"/>`);
      delen.push(`<text x="${m.l - 5}" y="${y(k) + 4}" class="as as-l">${fmt(k, stap < 0.1 ? 2 : stap < 1 ? 1 : 0)}</text>`);
    }
    const rect = (x, y1, y2, kleur, lopend) =>
      y2 - y1 > 0.2 ? `<rect x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${balk.toFixed(1)}" height="${(y2 - y1).toFixed(1)}" style="fill:${kleur}" class="${lopend ? "lopend" : ""}"/>` : "";
    vakken.forEach((s, i) => {
      const x = m.l + i * kolom + (kolom - balk) / 2;
      delen.push(rect(x, y(s.afname), y(0), "var(--en-net)", s.lopend));
      delen.push(rect(x, y(s.afname + s.gas), y(s.afname), "var(--en-gas)", s.lopend));
      delen.push(rect(x, y(0), y(-s.vergoeding), "var(--en-terug)", s.lopend));
      const label = this._vakLabel(s, i, n, W);
      if (label) delen.push(`<text x="${x + balk / 2}" y="${H - 6}" class="as as-m">${label}</text>`);
    });
    delen.push(`<text x="${m.l - 5}" y="10" class="as as-l">€</text>`);
    return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kosten in euro">${delen.join("")}</svg>`;
  }

  _optiesKaart() {
    if (!this._hass?.user?.is_admin) return "";
    return `<section class="kaart">
      <div class="knoppen">
        <button class="knop licht" data-actie="instellingen">Energie-instellingen</button>
        <button class="knop licht" data-actie="opties">Opties</button>
      </div>
      <p class="sub">Meters, apparaten en prijzen komen uit de energie-instellingen van Home Assistant. De totalen lopen live mee met de meters; de lichtere staaf is het lopende uur, de lopende dag of maand. Per apparaat is per vijf minuten (ouder dan de bewaartermijn: per uur) bepaald welk deel uit zon kwam: naar rato van de zon in het huisverbruik, voor de laadpaal volgens de Laadplanner.</p>
    </section>`;
  }
}

const CSS = `
  :host {
    --en-zon: #f2b705;
    --en-net: #4a90e2;
    --en-terug: #7cb342;
    --en-afname: #f57c00;
    --en-huis: #7e57c2;
    --en-gas: #e5732f;
    --en-prijs-goedkoop: var(--success-color, #2fb46e);
    --en-prijs-midden: var(--warning-color, #f2a20c);
    --en-prijs-duur: var(--error-color, #db4437);
    --en-groen: var(--success-color, #2fb46e);
    --en-rand: var(--divider-color, rgba(127,127,127,.25));
    --en-kaart: var(--card-background-color, var(--ha-card-background, #fff));
    display: flex;
    flex-direction: column;
    height: 100%;
    padding-left: var(--safe-area-content-inset-left, 0px);
    padding-right: var(--safe-area-content-inset-right, 0px);
    box-sizing: border-box;
    background: var(--primary-background-color);
    color: var(--primary-text-color);
    font-family: var(--paper-font-body1_-_font-family, Roboto, system-ui, sans-serif);
    -webkit-font-smoothing: antialiased;
  }
  * { box-sizing: border-box; }
  .kop {
    flex: none;
    display: flex; align-items: center; gap: 4px;
    --en-veilig-boven: var(--safe-area-inset-top, env(safe-area-inset-top, 0px));
    height: calc(var(--header-height, 56px) + var(--en-veilig-boven));
    padding: var(--en-veilig-boven) 12px 0;
    background: var(--app-header-background-color, var(--primary-color));
    color: var(--app-header-text-color, #fff);
  }
  .titel { font-size: 20px; font-weight: 400; margin-left: 4px; }
  .tabs {
    flex: none;
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px;
    padding: 8px max(8px, calc((100% - 944px) / 2));
    background: var(--primary-background-color);
    border-bottom: 1px solid var(--en-rand);
  }
  .scroll { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; }
  .tabs button {
    min-height: 40px; border-radius: 20px; border: 1px solid var(--en-rand);
    background: var(--en-kaart); color: var(--primary-text-color);
    font: inherit; font-size: 14px; cursor: pointer; padding: 0 6px;
  }
  .tabs button.actief { background: var(--en-groen); border-color: var(--en-groen); color: #fff; font-weight: 500; }
  main {
    max-width: 960px; margin: 0 auto;
    padding: 12px 12px calc(24px + env(safe-area-inset-bottom));
    display: grid; gap: 12px;
    grid-template-columns: minmax(0, 1fr);
  }
  h2 { font-size: 16px; font-weight: 500; margin: 0 0 8px; }
  .kaart {
    background: var(--en-kaart); border-radius: var(--ha-card-border-radius, 12px);
    border: 1px solid var(--en-rand); padding: 14px 16px;
    box-shadow: var(--ha-card-box-shadow, none);
  }
  .kaart.waarschuwing { border-color: var(--warning-color, #e6a100); }
  .label { font-size: 12px; color: var(--secondary-text-color); display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .sub { font-size: 13px; color: var(--secondary-text-color); margin: 4px 0 0; line-height: 1.4; }
  .groot { font-size: 28px; font-weight: 500; line-height: 1.15; margin: 2px 0 4px; }
  .groot small, .middel small { font-size: 15px; font-weight: 400; color: var(--secondary-text-color); margin-left: 2px; }
  .middel { font-size: 18px; font-weight: 500; margin-top: 2px; }
  .rij { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
  .rij h2 { margin: 0; }
  .rij-titel { font-size: 15px; font-weight: 500; }
  .rechts { text-align: right; }
  .rechts .sub { display: flex; align-items: center; justify-content: flex-end; gap: 6px; margin: 2px 0 0; }
  .chip {
    display: inline-block; font-size: 12px; padding: 2px 8px; border-radius: 10px;
    background: color-mix(in srgb, var(--secondary-text-color) 15%, transparent); color: var(--secondary-text-color);
  }
  .chip.goed { background: color-mix(in srgb, var(--en-groen) 18%, transparent); color: var(--en-groen); }
  .chip.let-op { background: color-mix(in srgb, var(--en-gas) 20%, transparent); color: var(--en-gas); }
  .stip { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
  .live { width: 8px; height: 8px; border-radius: 50%; background: var(--en-groen); display: inline-block; animation: puls 2s ease-in-out infinite; }
  @keyframes puls { 50% { opacity: .3; } }
  @media (prefers-reduced-motion: reduce) { .live { animation: none; } }

  .held-net { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; }
  .raster { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
  .raster.twee { grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
  .tegel { background: var(--en-kaart); border: 1px solid var(--en-rand); border-radius: var(--ha-card-border-radius, 12px); padding: 12px 14px; }
  .splits { display: flex; height: 10px; border-radius: 5px; overflow: hidden; background: var(--en-rand); margin-top: 10px; }
  .kosten-rijen { margin-top: 10px; display: grid; gap: 4px; }
  .kosten-rijen .rij span:first-child { display: flex; align-items: center; gap: 6px; }
  .kosten-rijen .rij.sub { margin: 0 0 4px 14px; }

  .apparaat { margin-top: 10px; }
  .apparaat .sub { margin: 0; }
  .apparaat-naam { font-size: 14px; }
  .fase { margin-top: 10px; }
  .fase .sub { margin: 0; }
  .fasebalk { position: relative; height: 8px; border-radius: 4px; background: var(--en-rand); margin-top: 6px; }
  .fasebalk::after { content: ""; position: absolute; left: 50%; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; border-radius: 1px; background: var(--primary-text-color); opacity: .6; }
  .fasebalk span { position: absolute; top: 0; bottom: 0; transition: width .6s; }
  .fasebalk span.afname { left: 50%; border-radius: 0 4px 4px 0; background: var(--en-afname); }
  .fasebalk span.terug { right: 50%; border-radius: 4px 0 0 4px; background: var(--en-terug); }
  .fasebalk span.hoog { background: var(--error-color, #db4437); }
  .fase-schaal { display: grid; grid-template-columns: 1fr auto 1fr; margin-top: 8px; font-size: 11px; color: var(--secondary-text-color); }
  .fase-schaal span:last-child { text-align: right; }
  .balk-bak { height: 8px; border-radius: 4px; background: var(--en-rand); overflow: hidden; margin-top: 6px; }
  .balk-bak span { display: block; height: 100%; border-radius: 4px; background: var(--en-net); transition: width .6s; }
  .balk-bak span.midden { background: var(--en-gas) !important; }
  .balk-bak span.hoog { background: var(--error-color, #db4437) !important; }
  .balk-bak span.overig { background: var(--secondary-text-color); opacity: .5; }
  .balk-bak span.vulling { display: flex; overflow: hidden; background: transparent; }
  .balk-bak span.vulling.overig { opacity: .75; }
  .vulling i { display: block; height: 100%; }
  .vulling i.zon { background: var(--en-zon); }
  .vulling i.net { flex: 1; background: var(--en-net); }
  .apparaat .herkomst { display: flex; flex-wrap: wrap; gap: 2px 14px; margin-top: 4px; font-size: 12px; }
  .herkomst span { display: inline-flex; align-items: center; gap: 5px; }

  .tabel { display: grid; gap: 6px; font-size: 14px; }
  .tabel > div { display: grid; grid-template-columns: 1fr 90px 90px; gap: 8px; }
  .tabel > div span:not(:first-child) { text-align: right; }
  .tabel .kopregel { font-size: 12px; color: var(--secondary-text-color); }

  .knop, .segment button, .link, .link-knop { -webkit-tap-highlight-color: transparent; }
  .knop {
    min-height: 40px; padding: 0 16px; border-radius: 20px; border: none;
    background: var(--en-groen); color: #fff; font: inherit; font-weight: 500; cursor: pointer;
  }
  .knop.licht { background: transparent; color: var(--en-groen); border: 1px solid var(--en-groen); }
  .knoppen { display: flex; gap: 8px; flex-wrap: wrap; }
  .link { background: none; border: none; color: var(--primary-color); font: inherit; text-decoration: underline; cursor: pointer; }
  .link-knop { background: none; border: none; color: var(--primary-color); font: inherit; font-size: 14px; cursor: pointer; padding: 6px 0 6px 8px; }

  .segment { display: grid; border: 1px solid var(--en-rand); border-radius: 22px; overflow: hidden; }
  .segment.vier { grid-template-columns: repeat(4, 1fr); background: var(--en-kaart); }
  .segment button { min-height: 38px; border: none; background: transparent; color: var(--primary-text-color); font: inherit; font-size: 14px; cursor: pointer; padding: 0 4px; }
  .segment button.actief { background: var(--en-groen); color: #fff; }

  .grafiek { width: 100%; overflow: hidden; }
  .grafiek:has(.tipvak) { overflow: visible; }
  .tipvak { position: relative; overflow-x: clip; overflow-y: visible; touch-action: pan-y; }
  .tipvak svg { position: relative; }
  .tip {
    position: absolute; z-index: 2; pointer-events: none; white-space: nowrap;
    background: var(--en-kaart); color: var(--primary-text-color);
    border: 1px solid var(--en-rand); border-radius: 8px; padding: 6px 10px;
    font-size: 12px; line-height: 1.5; box-shadow: 0 2px 8px rgba(0,0,0,.25);
  }
  .tip .kopregel { font-weight: 500; font-size: 13px; }
  .tip i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; }
  .tip .bron { color: var(--secondary-text-color); }
  .tip .waarde { display: flex; align-items: center; }
  .tip .waarde b { margin-left: auto; padding-left: 14px; font-weight: 500; }
  .tip-vlak { position: absolute; pointer-events: none; border-radius: 3px; background: color-mix(in srgb, var(--secondary-text-color) 18%, transparent); }
  .grafiek svg { display: block; }
  .raster-lijn { stroke: var(--en-rand); stroke-width: 1; }
  .nul-lijn { stroke: var(--secondary-text-color); stroke-width: 1; opacity: .6; }
  .nu-lijn { stroke: var(--secondary-text-color); stroke-width: 1; stroke-dasharray: 2 3; }
  .bol { fill: var(--en-kaart); stroke-width: 2.5; }
  .bol-ring { fill: none; stroke-width: 2.5; }
  .bol-lijn { fill: none; stroke-width: 1.5; opacity: .55; }
  .bol-naam { font-size: 10px; fill: var(--secondary-text-color); }
  .bol-waarde { font-size: 13px; font-weight: 500; fill: var(--primary-text-color); }
  .bol-label { font-size: 12px; fill: var(--primary-text-color); }
  .as { font-size: 11px; fill: var(--secondary-text-color); }
  .as-l { text-anchor: end; }
  .as-m { text-anchor: middle; }
  .as-b { text-anchor: start; }
  .as-e { text-anchor: end; }
  .prijs-staaf { fill: var(--en-prijs-midden); opacity: .8; }
  .prijs-staaf.goedkoop { fill: var(--en-prijs-goedkoop); }
  .prijs-staaf.duur { fill: var(--en-prijs-duur); }
  .prijs-staaf.voorbij { opacity: .3; }
  .prijs-staaf.nu { opacity: 1; stroke: var(--primary-text-color); stroke-width: 1.5px; }
  .prijs-label { font-size: 12px; font-weight: 600; text-anchor: middle; fill: var(--primary-text-color); paint-order: stroke; stroke: var(--en-kaart); stroke-width: 3px; stroke-linejoin: round; }
  .grafiek-titel { font-size: 12px; font-weight: 500; fill: var(--primary-text-color); }
  .lijn { fill: none; stroke-width: 2; stroke-linejoin: round; }
  .lijn.streep { stroke-width: 1.25; stroke-dasharray: 4 4; }
  .balk-net { fill: var(--en-net); }
  .balk-terug { fill: var(--en-terug); }
  .balk-gas { fill: var(--en-gas); }
  .lopend { opacity: .6; }
  .legenda { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 8px; font-size: 12px; color: var(--secondary-text-color); }
  .legenda i { display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin-right: 5px; vertical-align: -2px; }
  .legenda i.lijn { height: 0; border-radius: 0; border-top: 2px solid; background: none; vertical-align: 3px; }
  .legenda i.lijn.streep { border-top-style: dashed; }
  .legenda.kop { margin-top: 0; }

  @media (min-width: 700px) {
    main { padding: 8px 24px 32px; gap: 16px; }
  }
  @media (max-width: 380px) {
    .tabs button, .segment button { font-size: 13px; }
    .groot { font-size: 24px; }
  }
`;

if (!customElements.get("energie-panel")) {
  customElements.define("energie-panel", EnergiePanel);
}
