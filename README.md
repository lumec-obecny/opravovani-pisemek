# Opravování písemek

Webová aplikace pro učitele: vytvoří odpovědní archy pro každého žáka, přečte vyplněné archy kamerou telefonu nebo z fotek, oboduje je a výsledky vyexportuje do Excelu.

- Úlohy: výběr z možností (i více správných), ano/ne (i svazek tvrzení), přiřazování, seřazení, číselná odpověď, jednoslovná a volná odpověď (hodnotí učitel z výřezů).
- Znění otázek i obrázky (vzorce, schémata) lze tisknout přímo na arch, vedle políček pro odpovědi.
- Skupiny A/B na jednom archu, náhradní archy bez jména, A4 / A5 / 2× A5 na A4, vícestránkové archy.
- Míchání pro každého žáka (při znění otázek na archu): každý arch má jiné pořadí úloh a možností, klíč se přepočítá sám. Míchají se řádky otázky označené `A  …`, `1  …` nebo `a)  …` (počet musí odpovídat počtu možností / řádků úlohy); úlohu lze přišpendlit na místo nebo jí míchání možností vypnout. Výsledky se vždy vykazují podle původního číslování.
- Všechna data zůstávají v prohlížeči zařízení (IndexedDB). Volitelně se dají synchronizovat přes skrytou složku aplikace na Google Disku uživatele.

Aplikace je statická (HTML + JavaScript), stačí ji hostovat např. na GitHub Pages.

## Synchronizace s Google Diskem

Na úvodní stránce tlačítko „Zapnout synchronizaci s Google Diskem“ přihlásí učitele přes Google (Google Identity Services, rozsah `drive.appdata`) a data (třídy, písemky, ruční body a opravy, skeny) se ukládají do skryté složky aplikace v jeho Disku. Ostatní soubory na Disku aplikace nevidí. Na všech zařízeních přihlášených stejným účtem se data slučují (novější změna vyhrává).

Výchozí OAuth Client ID je v `js/sync.js` (`GOOGLE_CLIENT_ID_DEFAULT`), v aplikaci jde v Pokročilém nastavení zadat vlastní. Client secret se nepoužívá a do repozitáře nepatří.

Nastavení v [Google Cloud Console](https://console.cloud.google.com/):

1. **APIs & Services → Library**: zapnout **Google Drive API**.
2. **Credentials → OAuth 2.0 Client ID** (typ *Web application*) → **Authorized JavaScript origins**: přidat adresu, kde aplikace běží, jen schéma a doménu bez cesty, např. `https://lumec-obecny.github.io`. Pro testování na počítači i `http://localhost:8000`. Redirect URI se nevyplňují.
3. **OAuth consent screen / Audience**: dokud je aplikace v režimu *Testing*, mohou se přihlásit jen účty uvedené v *Test users*.
