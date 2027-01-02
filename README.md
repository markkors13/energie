# Energie

Home Assistant-integratie met een eigen zijbalkpaneel voor stroom, gas en water, als
alternatief voor het standaard energiedashboard, in dezelfde stijl als de
Laadplanner, Warmtepomp, Zonnepanelen en Woning.

## Bijna realtime

Het standaard energiedashboard toont alleen afgeronde statistieken. Dit paneel
telt de statistieken op tot de laatste grens van vijf minuten en daar bovenop
wat de meters sindsdien live zijn opgelopen. Totalen, kosten en de lopende
staaf in de grafieken bewegen zo mee met elke meting van de P1-meter. Een
meter of kostensensor die terugspringt (bijvoorbeeld na een herstart) telt
voor het live deel niet mee; de statistieken vangen dat bij de volgende grens
weer op.

## Bronnen

Meters, apparaten en prijzen komen uit de energie-instellingen van Home
Assistant (`energy/get_prefs`); de kostensensoren die Home Assistant daarvoor
maakt uit `energy/info`. Wat in het standaard dashboard staat, staat hier ook.
In de integratie zelf kies je alleen de momentwaarden: netvermogen,
zonnevermogen, thuisverbruik en per fase het vermogen en de stroom. Ook de
watermeter en het watertarief stel je daar in (zie hieronder).

## Paneel

- **Overzicht**: netvermogen nu, kosten (stroom, gas en water), verbruik met het deel
  uit zon, gas, een getekend huis (zon, net, gas en
  water → huis → verwarming, warm water, laadpaal en overig, met teruglevering;
  streepjes lopen waar nu iets stroomt) en het verbruik per
  apparaat, voor vandaag, deze week, maand of dit jaar. De groepen worden
  herkend aan de apparaatnamen in de energie-instellingen.

- **Stroom**: het netvermogen van het afgelopen uur (live), de belasting per
  fase, afname en teruglevering per uur, dag of maand met de zon als lijn, de
  verdeling over dal- en normaaltarief, netto kosten en de stroomprijs van
  vandaag (bij een vast contract: het tarief).
- **Gas**: gas vandaag en het afgelopen uur, kosten, het gemiddelde per dag,
  vergelijking met dezelfde periode vorig jaar en het verbruik per uur, dag of
  maand.

- **Water** (alleen met een gekoppelde watermeter): water vandaag, de
  doorstroming nu en het afgelopen uur, een lijndiagram van de doorstroming over
  4, 8, 12 of 24 uur, kosten, het gemiddelde per dag,
  vergelijking met vorig jaar en het verbruik per uur, dag of maand.

- **Kosten**: de kosten van vandaag, deze week, maand of dit jaar: stroom
  (afname en teruglevering), gas, water en vaste kosten, met het tarief of bij een dynamisch
  contract de gemiddelde prijs die je betaalde,
  een grafiek per uur, dag of maand en de duurste en goedkoopste periode.

## Water

Bij Opties (Settings → Devices & services → Energie → Configure, of de knop
*Opties* onderaan het tabblad Kosten) staan vier velden:

- **Watermeter: totaalstand** (m³): voor verbruik en kosten. Leeg: de
  waterbron uit de energie-instellingen, als die er is.
- **Watermeter: doorstroming** (L/min): optioneel, voor de waarde "nu" en
  het lijndiagram van de doorstroming.
- **Watertarief** (€/m³): de prijs per m³ inclusief belastingen, zonder
  vastrecht. Staat het watertarief in Configuratie, dan geldt dat en is dit veld
  verborgen. Leeg: de kosten die Home Assistant voor de waterbron bijhoudt, of
  geen kosten.
- **Eerder waterverbruik**: verbruik van voor de meter, bijvoorbeeld van de
  jaarafrekening. Eén periode per regel: `01-01-2024 31-12-2024 100`
  (begindatum, einddatum t/m, m³), zonder overlap.

Het eerdere verbruik telt niet mee in totalen, kosten of grafieken. Het tabblad
Water toont het gemiddelde per dag ernaast. Dekt het dezelfde maand of hetzelfde
jaar een jaar eerder volledig, dan staat er ook een vergelijking met "ongeveer":
het verbruik is dan gelijk over de dagen verdeeld. Gemeten cijfers gaan voor.

Kosten zijn verbruik × het tarief. De grafieken op Stroom, Gas en Water
wisselen tussen verbruik en kosten.

Zonder watermeter blijft het paneel zoals het was: geen tabblad en geen kaarten
voor water. Zolang er nog geen statistieken zijn, staat er "–" en geen 0.

De HomeWizard-watermeter (integratie *HomeWizard*) levert beide sensoren,
"Total water usage" en "Water usage". Dat werkt alleen met voeding via USB-C: op
batterijen is de lokale API niet beschikbaar.

## Tarieven uit Configuratie

Met de integratie [Configuratie](https://github.com/markkors13/configuratie) komen
de watertarieven daarvandaan, met ingangsdatum: elk verbruik telt met het tarief
dat toen gold. Een watertarief bij Opties geldt dan alleen nog als er in
Configuratie geen staat. Verder toont het paneel dan:

- **Vaste kosten** van stroom, gas en water, gelijk verdeeld over het jaar.
  Water telt vanaf de eerste dag met metingen. Ze tellen op elk tabblad mee in
  de totalen en hebben in de kostengrafieken een eigen kleur. De verdeling in
  variabel en vast staat op Stroom, Gas, Water en Kosten; Overzicht toont alleen
  totalen. Zijn ze voor een periode niet ingevuld, dan
  staat dat op het tabblad Kosten. Tarieven en gemiddelde prijzen per kWh en m³
  zijn zonder vaste kosten.
- **Vast tarief**: geldt nu een vast contract, dan staat overal het tarief in
  plaats van een gemiddelde prijs of een prijsgrafiek.
- **Maandbedrag**: bij *Maand* een balk met de kosten tot nu toe tegenover wat je
  per maand vooruitbetaalt, voor stroom en gas samen en voor water.

Zonder Configuratie werkt het paneel met de eigen instelling, zonder vaste kosten
en maandbedragen.

## Zon of net per apparaat

Elke balk bij "Apparaten" is gesplitst in het deel uit zon (geel) en
het deel van het net (blauw). De integratie rekent dat uit met het
websocket-commando `energie/herkomst`, per vijf minuten zolang de recorder die
statistieken bewaart en daarvoor per uur:

- zon = opwek − teruglevering (wat je zelf gebruikt), huisverbruik = afname + zon;
- de laadpaal krijgt het zon-deel dat de Laadplanner telde
  (`sensor.laadplanner_laadenergie_zon`, in te stellen bij Opties): alleen het
  overschot na het huis;
- de andere apparaten delen naar rato in de zon die daarna overblijft;
- "Overig" krijgt de rest, zodat geel opgeteld gelijk is aan de zon bij Stroom.

Wat er sinds de laatste vijfminutengrens bij kwam, telt mee naar het aandeel
zon van dit moment.

## Testen

```
pip install -r requirements_test.txt
pytest
```

De tests dekken de verdeling over zon en net (`herkomst.py`), de opties
(`opties.py`) en de tarieven uit Configuratie (`configuratie.py`) en draaien zonder Home Assistant.

## Installeren

Kopieer `custom_components/energie` naar `config/custom_components`, herstart
Home Assistant en voeg de integratie toe via Settings → Devices & services →
Add integration → Energie. De sensoren zijn vooraf ingevuld.

## Licentie

[PolyForm Noncommercial 1.0.0](LICENSE): vrij te gebruiken, aan te passen en te delen voor privé- en ander niet-commercieel gebruik. Commercieel gebruik is niet toegestaan.
