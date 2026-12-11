# Energie

Home Assistant-integratie met een eigen zijbalkpaneel voor stroom en gas, als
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
zonnevermogen, thuisverbruik en per fase het vermogen en de stroom.

## Paneel

- **Overzicht**: netvermogen nu, kosten (stroom en gas), verbruik met het deel
  uit eigen zon, gas, bollen zoals in het energiedashboard (zon, net en gas →
  huis → verwarming, warm water, laadpaal en overig, met teruglevering) en het verbruik per
  apparaat, voor vandaag, deze week, maand of dit jaar. De groepen worden
  herkend aan de apparaatnamen in de energie-instellingen.
- **Stroom**: het netvermogen van het afgelopen uur (live), de belasting per
  fase, afname en teruglevering per uur, dag of maand met de zon als lijn, de
  verdeling over dal- en normaaltarief, netto kosten en de stroomprijs van
  vandaag.
- **Gas**: gas vandaag en het afgelopen uur, kosten, het gemiddelde per dag,
  vergelijking met dezelfde periode vorig jaar en het verbruik per uur, dag of
  maand.

- **Kosten**: de kosten van vandaag, deze week, maand of dit jaar: stroom
  (afname en teruglevering) en gas met de gemiddelde prijs die je betaalde,
  een grafiek per uur, dag of maand en de duurste en goedkoopste periode.

## Installeren

Kopieer `custom_components/energie` naar `config/custom_components`, herstart
Home Assistant en voeg de integratie toe via Settings → Devices & services →
Add integration → Energie. De sensoren zijn vooraf ingevuld.

## Licentie

[PolyForm Noncommercial 1.0.0](LICENSE): vrij te gebruiken, aan te passen en te delen voor privé- en ander niet-commercieel gebruik. Commercieel gebruik is niet toegestaan.
