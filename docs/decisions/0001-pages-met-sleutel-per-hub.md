# 0001: Pagina op GitHub Pages, met een sleutel per Hub

Datum: 2026-12-22 · Status: aangenomen

## Context

DashCast laadt een webadres op de Hub. Die pagina moet via HTTPS komen en heeft gegevens van de Homey nodig, zonder dat de Hub kan inloggen. Homey biedt HTTPS met een geldig certificaat op `<ip-met-streepjes>.homey.homeylocal.com`, staat verzoeken van andere origins toe en kan app-eindpunten zonder token aanbieden.

## Besluit

- De pagina is statisch en staat op GitHub Pages, in dezelfde openbare repo als de app.
- De app maakt per Hub een willekeurige sleutel. De Homey, de Hub en de sleutel staan in het fragment van het adres (`#homey=...&hub=...&key=...`). Alleen het versienummer van de app staat ervoor, zodat een bijgewerkte app de pagina opnieuw laadt.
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

## Local Network Access

Chrome vraagt sinds versie 142 toestemming als een openbare pagina een adres in het thuisnetwerk aanspreekt. Op een Nest Hub (Chrome 152) is op 2026-12-22 gemeten dat dit geen belemmering is: een openbare HTTPS-pagina las via het adres op `homeylocal.com` gegevens van de Homey. Ook de CORS-controle vooraf voor `PUT` met JSON staat Homey toe.

De meting geldt voor een pagina die zelf het hoofdvenster is. In het iframe van DashCast is het niet gemeten, en daar zou DashCast het recht moeten doorgeven, wat het niet doet. Daarom cast de app met `force: true`; zie [0002](0002-dashcast-met-eigen-cast-framework.md).

Dwingt Google de controle later wel af, dan is de uitweg de pagina vanaf de Homey zelf aan te bieden.
