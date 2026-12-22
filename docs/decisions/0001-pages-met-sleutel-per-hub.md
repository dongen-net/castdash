# 0001: Pagina op GitHub Pages, met een sleutel per Hub

Datum: 2026-12-22 · Status: aangenomen

## Context

DashCast laadt een webadres op de Hub. Die pagina moet via HTTPS komen en heeft gegevens van de Homey nodig, zonder dat de Hub kan inloggen. Homey biedt HTTPS met een geldig certificaat op `<ip-met-streepjes>.homey.homeylocal.com`, staat verzoeken van andere origins toe en kan app-eindpunten zonder token aanbieden.

## Besluit

- De pagina is statisch en staat op GitHub Pages, in dezelfde openbare repo als de app.
- De app maakt per Hub een willekeurige sleutel. De Homey, de Hub en de sleutel staan in het fragment van het adres (`#homey=...&hub=...&key=...`).
- De openbare eindpunten vereisen Hub en sleutel, en vergelijken die in constante tijd.

## Overwogen opties

| Optie | Voor | Tegen |
|---|---|---|
| GitHub Pages met sleutel per Hub (gekozen) | Geldig HTTPS, geen eigen server, pagina los van de app bij te werken | Openbare pagina die het thuisnetwerk aanspreekt; internet nodig |
| Pagina vanaf de Homey aanbieden | Alles binnen het thuisnetwerk | Eigen webserver in de app, die zelf voor HTTPS moet zorgen |
| Homey-token in de pagina | Geen eigen toegangscontrole nodig | Geeft de Hub toegang tot veel meer dan één kamer |

## Gevolgen

- In de repo en op Pages staat niets over het huis. Browsers sturen het fragment niet mee naar GitHub.
- Een sleutel geeft alleen toegang tot het setpoint en de modus van één Voto en tot de kosten van vandaag. Vernieuwen kan los per Hub; het dashboard wordt daarna opnieuw gecast.
- De sleutel gaat bij `GET /state` als queryparameter naar de Homey en blijft dus binnen het thuisnetwerk.
- DashCast toont tijdens het laden kort het volledige adres op het scherm. Wie bij de Hub staat kan de kamer toch al bedienen.
- De Hub heeft internet nodig om de pagina te laden.

## Open risico: Local Network Access

Chrome vraagt sinds versie 142 toestemming als een openbare pagina een adres in het thuisnetwerk aanspreekt. In een iframe moet de omliggende pagina dat recht bovendien doorgeven, en DashCast doet dat niet. De Hub draait Chrome 152. Of Google deze controle ook in Cast-ontvangers afdwingt, is niet gedocumenteerd en nog niet gemeten.

Toont de Hub "Geen verbinding met Homey" terwijl een browser in huis de gegevens wel krijgt, dan is dit de waarschijnlijke oorzaak. Uitwegen, in volgorde van ingreep: casten met `force: true`, zodat de pagina niet in een iframe draait, of de pagina vanaf de Homey zelf aanbieden, zodat alles binnen het thuisnetwerk blijft.
