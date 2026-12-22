# 0003: Voto blijft de klimaatregelaar

Datum: 2026-12-22 · Status: aangenomen

## Context

De Homey-app Voto regelt per kamer de verwarming en koeling. Het dashboard bedient dezelfde kamer.

## Besluit

Het dashboard zet alleen `target_temperature` en `thermostat_mode` op het gekoppelde Voto-apparaat, net als de draaiknop van de thermostaat. Het bevat geen regellogica en stuurt nooit rechtstreeks airco's of radiatorkranen aan.

## Overwogen opties

| Optie | Voor | Tegen |
|---|---|---|
| Alleen het Voto-apparaat bedienen (gekozen) | Eén regelaar, klein schrijfbereik | Werkt niet zonder Voto |
| Airco en radiatorkranen rechtstreeks bedienen | Ook bruikbaar zonder Voto | Twee regelaars die elkaar tegenwerken |

## Gevolgen

- Er is één plek die beslist wat er verwarmt of koelt.
- De app begrenst het setpoint op het bereik en de stap van het Voto-apparaat en zet alleen modi die dat apparaat zelf kent.
- De pagina stuurt alleen aan of uit, nooit een modus. Aan betekent: terug naar de laatste modus anders dan uit, of automatisch als die er niet is. De app onthoudt die modus per Hub en volgt ook wijzigingen van buiten het dashboard.
- Koppelen kan alleen aan apparaten van `net.dongen.voto`. Bij elk schrijfverzoek controleert de app dat opnieuw.
- Raam open en comfort zijn alleen ter informatie.
