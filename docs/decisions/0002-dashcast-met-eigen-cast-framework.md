# 0002: DashCast als ontvanger, met een eigen start van het Cast-framework

Datum: 2026-12-22 · Status: aangenomen

## Context

Een eigen Cast-ontvanger vraagt een registratie bij Google. DashCast (app-id `84912283`) is een bestaande ontvanger die een willekeurig adres laadt: in een iframe, of met `force: true` door er zelf heen te navigeren. Een gewone pagina in DashCast heeft op een Nest Hub twee problemen, gemeten op 2026-12-22: de Hub sluit haar na ongeveer tien minuten, en tikken komen niet aan.

## Besluit

De app start DashCast en stuurt het adres met `force: true`. DashCast maakt dan plaats voor de pagina, die daarmee zelf de ontvanger is. Alle metingen (tikken, blijven staan, gegevens van de Homey lezen) zijn zo gedaan.

De pagina start daarnaast zelf het Cast-framework (CAF):

1. met `disableIdleTimeout` en `touchScreenOptimizedApp`;
2. CSS verbergt de laag `<touch-controls>` die CAF toevoegt en die alle tikken opvangt;
3. elke negen minuten laadt de pagina een afbeelding van 1x1 als media, zodat de Hub haar niet als inactief afsluit.

De app praat met een kleine eigen implementatie van het Cast v2-protocol. De bestaande npm-pakketten (`castv2`, `castv2-client`) krijgen sinds 2022 geen updates meer, en de app heeft maar vier berichten nodig.

## Overwogen opties

| Optie | Voor | Tegen |
|---|---|---|
| DashCast met CAF in de pagina (gekozen) | Geen registratie, gemeten op een echte Hub | Afhankelijk van twee dingen van derden |
| DashCast met de pagina in een iframe (`force: false`) | DashCast bevestigt de ontvangst van het adres | Niet gemeten; CAF draait dan niet als ontvanger en het iframe krijgt geen recht op het thuisnetwerk |
| Eigen ontvanger registreren | Volledige controle, geen iframe | Ontwikkelaarsaccount bij Google, registratie per apparaat of publicatie |
| DashCast zonder CAF | Eenvoudigste pagina | De Hub sluit de pagina na ongeveer tien minuten |

## Gevolgen

- Met deze combinatie bleef de pagina in de meting langer dan een kwartier staan en kwamen tikken aan.
- Met `force: true` bevestigt DashCast niets. De app kijkt daarom acht seconden na het versturen of de sessie nog bestaat, en begint anders bij de volgende controle opnieuw. Of de pagina zelf goed is geladen, ziet de app niet.
- De app bewaart de sessie die ze zelf startte. Een DashCast-sessie van iemand anders laat ze met rust.
- DashCast en CAF zijn van derden. Verandert Google het gedrag van CAF, dan kan een van de drie stappen breken.
