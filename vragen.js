"use strict";
// Alle tekst gaat via textContent de pagina in, nooit als HTML. Het inlogbewijs staat in het geheugen;
// alleen het vernieuwingsbewijs staat in sessionStorage en verdwijnt als dit tabblad sluit.
(() => {
  const SUPABASE = "https://wiflkrteflvdbekjrjmw.supabase.co";
  const SLEUTEL = "sb_publishable_GMTp8tMOdRfE5fL5TnYtCA_H_2-MBss";
  const BEWAAR = "certano-sessie";
  const $ = (id) => document.getElementById(id);
  if (window.top !== window.self) return;

  let bewijs = "", geldigTot = 0, huidig = null, loop = 0;
  const bewaar = (x) => { try { x ? sessionStorage.setItem(BEWAAR, x) : sessionStorage.removeItem(BEWAAR); } catch { /* dan blijft het bij dit venster */ } };
  const bewaard = () => { try { return sessionStorage.getItem(BEWAAR); } catch { return null; } };
  const wacht = (ms) => new Promise((r) => setTimeout(r, ms));

  function el(naam, tekst, klasse) {
    const e = document.createElement(naam);
    if (tekst !== undefined && tekst !== null) e.textContent = tekst;
    if (klasse) e.className = klasse;
    return e;
  }
  const datum = (d) => d ? String(d).slice(0, 10).split("-").reverse().join("-") : "";

  // --- inloggen ---
  async function inlog(soort, inhoud) {
    const r = await fetch(`${SUPABASE}/auth/v1/token?grant_type=${soort}`, {
      method: "POST", credentials: "omit", headers: { apikey: SLEUTEL, "Content-Type": "application/json" }, body: JSON.stringify(inhoud),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.access_token) return r.status;
    neem(d);
    return 200;
  }
  function neem(d) {
    bewijs = d.access_token;
    geldigTot = Date.now() + ((d.expires_in ?? 3600) - 60) * 1000;
    bewaar(compleet() ? d.refresh_token : null);     // een halve inlog bewaren we niet
  }
  // Alleen om het juiste scherm te tonen; de functie controleert dit zelf aan het getekende token.
  function compleet() {
    try { return JSON.parse(atob(bewijs.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).aal === "aal2"; } catch { return false; }
  }

  // --- tweede stap: code uit de authenticator-app ---
  let factor = null;
  async function auth(methode, pad, inhoud) {
    const r = await fetch(`${SUPABASE}/auth/v1/${pad}`, {
      method: methode, credentials: "omit", headers: { apikey: SLEUTEL, Authorization: `Bearer ${bewijs}`, "Content-Type": "application/json" },
      body: inhoud && JSON.stringify(inhoud),
    });
    return { status: r.status, d: await r.json().catch(() => ({})) };
  }
  async function tweedeStap() {
    const { status, d } = await auth("GET", "user");
    if (status !== 200) throw new Melding("Inloggen is niet gelukt. Probeer het opnieuw.");
    const totp = (d.factors ?? []).filter((f) => f.factor_type === "totp");
    factor = totp.find((f) => f.status === "verified")?.id ?? null;
    const eerste = !factor;
    if (eerste) {
      for (const f of totp) await auth("DELETE", `factors/${f.id}`);   // eerder begonnen en niet afgemaakt
      const n = await auth("POST", "factors", { factor_type: "totp", friendly_name: "Certano", issuer: "Certano" });
      if (n.status !== 200 || !n.d.totp) throw new Melding("De tweede stap kon niet worden ingesteld. Probeer het opnieuw.");
      factor = n.d.id;
      $("qr").src = `data:image/svg+xml;utf-8,${encodeURIComponent(n.d.totp.qr_code)}`;
      $("geheim").textContent = n.d.totp.secret.replace(/(.{4})(?=.)/g, "$1 ");
    }
    $("tweedekop").textContent = eerste ? "Stel de tweede stap in" : "Vul je code in";
    $("instellen").hidden = !eerste;
    $("inloggen").hidden = true; $("tweede").hidden = false; $("inlog").hidden = false; $("code").value = ""; $("code").focus();
  }
  function wisTweede() {
    factor = null;
    $("tweede").hidden = true; $("inloggen").hidden = false;
    $("qr").removeAttribute("src"); $("geheim").textContent = ""; $("code").value = "";
  }
  let vernieuwing = null;
  async function zorgVoorBewijs() {
    if (bewijs && Date.now() < geldigTot) return true;
    vernieuwing ??= (async () => {
      const x = bewaard();
      return Boolean(x) && (await inlog("refresh_token", { refresh_token: x })) === 200;
    })().finally(() => { vernieuwing = null; });
    return await vernieuwing;
  }
  function uit(tekst = "") {
    loop++;
    bewijs = ""; huidig = null; bewaar(null); wisTweede();
    $("werk").hidden = true; $("inlog").hidden = false; $("inlogmelding").textContent = tekst;
    $("antwoorden").replaceChildren(); $("lijst").replaceChildren(); $("vraag").value = "";
    $("email").focus();
  }

  class Melding extends Error {}
  async function doe(opdracht) {
    if (!await zorgVoorBewijs()) { uit("Je bent uitgelogd. Log opnieuw in."); throw new Melding(""); }
    let r;
    try {
      r = await fetch(`${SUPABASE}/functions/v1/vraag`, {
        method: "POST", credentials: "omit", headers: { Authorization: `Bearer ${bewijs}`, "Content-Type": "application/json" }, body: JSON.stringify(opdracht),
      });
    } catch { throw Object.assign(new Melding("Geen verbinding. Je onderzoek is bewaard; probeer het zo opnieuw."), { tijdelijk: true }); }
    const d = await r.json().catch(() => ({}));
    if (r.ok) return d;
    if (r.status === 401) { uit("Je bent uitgelogd. Log opnieuw in."); throw new Melding(""); }
    if (d.tweede_stap) { uit("Log opnieuw in en bevestig met de code uit je app."); throw new Melding(""); }
    throw Object.assign(new Melding(d.melding ?? "Er ging iets mis. Probeer het opnieuw."), { tijdelijk: r.status === 504 || r.status === 546 || r.status === 502 });
  }

  // --- antwoord tonen ---
  function lijst(titel, items, ouder) {
    if (!items?.length) return;
    ouder.append(el("h2", titel));
    const ul = el("ul");
    for (const i of items) ul.append(el("li", i));
    ouder.append(ul);
  }
  function link(b) {
    let goed = false;
    try { goed = new URL(b.link).origin === "https://wetten.overheid.nl"; } catch { /* geen link */ }
    const a = el(goed ? "a" : "span", `${b.nr} · ${b.bronvermelding}`);
    if (goed) { a.href = b.link; a.target = "_blank"; a.rel = "noopener noreferrer"; }
    return a;
  }
  function getal(v, eenheid) {
    const t = new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 }).format(v);
    return eenheid === "EUR" ? `€ ${t}` : eenheid === "%" ? `${t}%` : t;
  }
  function memo(ronde, bronnen, vervolg) {
    const a = ronde.antwoord, m = el("section", null, "memo"), bij = new Map(bronnen.map((b) => [b.nr, b]));
    if (vervolg) m.append(el("h2", ronde.vraag));
    m.append(el("p", "CONCEPT – NIET GEREVIEWD", "concept"), el("p", a.kort_antwoord, "kort"));
    const z = el("p"); z.append(el("strong", "Zekerheid: "), a.zekerheid); m.append(z);
    lijst("Feiten", a.feiten, m);
    lijst("Aannames", a.aannames, m);
    m.append(el("h2", "Analyse"));
    for (const p of a.analyse) {
      const d = el("div", null, "punt");
      d.append(el("h3", p.vraagpunt), el("p", p.regel));
      for (const c of p.citaten) {
        const q = el("blockquote"), b = bij.get(c.bron);
        q.append(el("p", c.citaat));
        q.append(b ? link(b) : el("span", c.bron));
        if (b?.waarschuwing) q.append(el("p", b.waarschuwing, "fout"));
        d.append(q);
      }
      d.append(el("p", p.toepassing));
      const s = el("p"); s.append(el("strong", "Conclusie: "), p.conclusie, ` (${p.zekerheid})`); d.append(s);
      m.append(d);
    }
    if (a.berekening.length) {
      m.append(el("h2", "Berekening"));
      const w = el("div", null, "tabel"), t = el("table"), k = el("tr");
      for (const x of ["Stap", "Formule", "Uitkomst"]) k.append(el("th", x));
      t.append(k);
      for (const r of a.berekening) {
        const rij = el("tr"), f = el("td");
        f.append(el("code", r.formule));
        rij.append(el("td", r.omschrijving), f, el("td", getal(r.uitkomst, r.eenheid), "getal"));
        t.append(rij);
      }
      w.append(t); m.append(w);
    }
    m.append(el("h2", "Sterkste tegenargument"), el("p", a.tegenargument));
    m.append(el("h2", "Andere belastingen"), el("p", a.aangrenzend));
    lijst("Risico's", a.risicos, m);
    lijst("Open punten", a.open_punten, m);
    lijst("Voor de reviewer", a.reviewer, m);
    m.append(el("h2", "Automatische controles"));
    const w = el("div", null, "tabel"), t = el("table");
    for (const p of ronde.punten) {
      const rij = el("tr"), klasse = { OK: "ok", "NIET OK": "niet", NAKIJKEN: "nakijken" }[p.uitslag] ?? "";
      rij.append(el("td", p.naam), el("td", p.uitslag, `uitslag ${klasse}`), el("td", p.toelichting ?? ""));
      t.append(rij);
    }
    w.append(t); m.append(w);
    m.append(el("p", "Deze controles kijken of citaten, sommen en verwijzingen kloppen. Of de uitleg fiscaal juist is, beoordeelt een fiscalist.", "zacht klein"));
    return m;
  }

  const SOORT = { zoeken: "Zoekt", lezen: "Leest", controle: "Controle", antwoord: "Klaar" };
  function toon(v) {
    huidig = v;
    $("vraagformulier").hidden = true; $("dossier").hidden = false;
    const rondes = v.antwoorden ?? [];
    $("titel").textContent = rondes[0]?.vraag ?? v.vraag;
    $("gegevens").textContent = `Peildatum ${datum(v.peildatum)} · kosten ongeveer $ ${v.kosten_usd.toFixed(2).replace(".", ",")}`;
    const vak = $("antwoorden");
    if (vak.childElementCount !== rondes.length || vak.dataset.id !== v.id) {
      vak.replaceChildren(...rondes.map((r, i) => memo(r, v.bronnen, i > 0)));
      vak.dataset.id = v.id;
      if (rondes.length) {
        const d = el("div");
        d.append(el("h2", "Gelezen bronnen"));
        for (const b of v.bronnen) {
          const x = el("details");
          x.append(el("summary", `${b.nr} · ${b.bronvermelding}`));
          const p = el("p"); p.append(link(b)); x.append(p);
          if (b.waarschuwing) x.append(el("p", b.waarschuwing, "fout"));
          x.append(el("pre", b.tekst)); d.append(x);
        }
        vak.lastElementChild.append(d);
      }
    }
    const bezig = v.status === "bezig";
    $("voortgang").hidden = !bezig && v.status !== "fout";
    $("voortgangkop").textContent = bezig ? "Onderzoek loopt" : "Onderzoek gestopt";
    const st = v.stappen.map((s) => { const li = el("li"); li.append(el("b", SOORT[s.soort] ?? s.soort), el("span", s.tekst)); return li; });
    if (bezig) { const li = el("li", null, "nu"); li.append(el("b", "Bezig"), el("span", v.melding ?? "Denkt na over de volgende stap. Dit kan een minuut duren.")); st.push(li); }
    $("stappen").replaceChildren(...st);
    $("probleem").hidden = v.status !== "fout";
    $("probleemtekst").textContent = v.status === "fout" ? v.melding ?? "" : "";
    $("vervolg").hidden = v.status !== "klaar"; $("oordeelformulier").hidden = v.status !== "klaar";
    for (const r of document.getElementsByName("oordeel")) r.checked = r.value === v.oordeel;
    $("toelichting").value = v.toelichting ?? ""; $("oordeelmelding").textContent = "";
    for (const b of $("lijst").querySelectorAll("button")) b.dataset.id === v.id ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current");
  }

  async function volg(id) {
    const ik = ++loop;
    let mis = 0;
    $("melding").textContent = "";
    while (ik === loop) {
      let v;
      try { v = await doe({ actie: "stap", id }); mis = 0; } catch (e) {
        if (ik !== loop) return;
        if (e.tijdelijk && ++mis < 4) { await wacht(4000 * mis); continue; }
        $("melding").textContent = e.message;
        return;
      }
      if (ik !== loop) return;
      toon(v);
      if (v.status !== "bezig") { await lijstLaden(); if (v.status === "klaar" && ik === loop) $("titel").focus({ preventScroll: true }); return; }
      if (v.elders || v.melding) await wacht(5000);
    }
  }

  async function open(id) {
    const ik = ++loop;
    $("melding").textContent = "";
    try {
      const v = await doe({ actie: "haal", id });
      if (ik !== loop) return;
      toon(v); scrollTo(0, 0);
      if (v.status === "bezig") volg(id);
    } catch (e) { $("melding").textContent = e.message; }
  }
  async function lijstLaden() {
    try {
      const { vragen } = await doe({ actie: "lijst" });
      $("leeg").hidden = vragen.length > 0;
      $("lijst").replaceChildren(...vragen.map((v) => {
        const li = el("li"), b = el("button");
        b.type = "button"; b.dataset.id = v.id;
        if (v.id === huidig?.id) b.setAttribute("aria-current", "true");
        const stand = v.status === "bezig" ? "loopt" : v.status === "fout" ? "gestopt" : v.oordeel ? `oordeel: ${v.oordeel}` : "nog geen oordeel";
        b.append(el("span", v.vraag), el("small", `${datum(v.peildatum)} · ${stand}`));
        b.addEventListener("click", () => open(v.id));
        li.append(b); return li;
      }));
    } catch (e) { $("melding").textContent = e.message; }
  }
  function nieuw() {
    loop++; huidig = null;
    $("dossier").hidden = true; $("vraagformulier").hidden = false; $("melding").textContent = "";
    for (const b of $("lijst").querySelectorAll("button")) b.removeAttribute("aria-current");
    if (!$("peildatum").value) { const n = new Date(); $("peildatum").value = new Date(n - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
    $("vraag").focus();
  }
  async function begin() { $("inlog").hidden = true; $("werk").hidden = false; nieuw(); await lijstLaden(); }

  function formulier(id, werk) {
    $(id).addEventListener("submit", async (e) => {
      e.preventDefault();
      const k = e.target.querySelector("button[type=submit]");
      if (k.disabled) return;
      k.disabled = true;
      try { await werk(); } catch (x) { $(id === "inloggen" || id === "tweede" ? "inlogmelding" : "melding").textContent = x instanceof Melding ? x.message : "Er ging iets mis met de verbinding. Probeer het opnieuw."; }
      k.disabled = false;
    });
  }
  formulier("inloggen", async () => {
    $("inlogmelding").textContent = "";
    const s = await inlog("password", { email: $("email").value.trim(), password: $("wachtwoord").value });
    $("wachtwoord").value = "";
    if (s !== 200) throw new Melding(s === 429 ? "Te veel pogingen. Wacht even en probeer het opnieuw." : "E-mailadres of wachtwoord klopt niet.");
    await tweedeStap();
  });
  formulier("tweede", async () => {
    $("inlogmelding").textContent = "";
    const code = $("code").value.replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) throw new Melding("Vul de 6 cijfers uit je app in.");
    const c = await auth("POST", `factors/${factor}/challenge`, {});
    const v = c.status === 200 ? await auth("POST", `factors/${factor}/verify`, { challenge_id: c.d.id, code }) : c;
    if (v.status === 200 && v.d.access_token) {
      neem(v.d);
      if (compleet()) { wisTweede(); return await begin(); }
    }
    $("code").value = ""; $("code").focus();
    if (v.status === 401) { uit("Dat duurde te lang. Log opnieuw in."); return; }
    throw new Melding(v.status === 429 ? "Te veel pogingen. Wacht even en probeer het opnieuw." : "Deze code klopt niet. Wacht op een nieuwe code en probeer het opnieuw.");
  });
  $("terug").addEventListener("click", () => uit());
  formulier("vraagformulier", async () => {
    $("melding").textContent = "";
    if ($("vraag").value.trim().length < 5 || !$("peildatum").value) throw new Melding("Vul een vraag en een peildatum in.");
    const vraag = $("vraag").value.trim(), peildatum = $("peildatum").value;
    const { id } = await doe({ actie: "nieuw", vraag, peildatum });
    $("vraag").value = "";
    toon({ id, vraag, peildatum, status: "bezig", stappen: [], antwoorden: [], bronnen: [], kosten_usd: 0 });
    scrollTo(0, 0); await lijstLaden(); volg(id);
  });
  formulier("vervolg", async () => {
    const vraag = $("vervolgvraag").value.trim(), id = huidig.id;
    if (vraag.length < 5) throw new Melding("Vul een vervolgvraag in.");
    await doe({ actie: "vervolg", id, vraag });
    $("vervolgvraag").value = "";
    toon({ ...huidig, status: "bezig", melding: null });
    $("voortgang").scrollIntoView({ block: "center" }); volg(id);
  });
  formulier("oordeelformulier", async () => {
    const gekozen = [...document.getElementsByName("oordeel")].find((r) => r.checked);
    if (!gekozen) throw new Melding("Kies eerst goed, deels goed of fout.");
    $("melding").textContent = "";
    await doe({ actie: "oordeel", id: huidig.id, oordeel: gekozen.value, toelichting: $("toelichting").value.trim() });
    huidig.oordeel = gekozen.value; huidig.toelichting = $("toelichting").value.trim();
    $("oordeelmelding").textContent = "Opgeslagen."; await lijstLaden();
  });
  $("hervat").addEventListener("click", async () => {
    try { await doe({ actie: "hervat", id: huidig.id }); toon({ ...huidig, status: "bezig", melding: null }); volg(huidig.id); } catch (e) { $("melding").textContent = e.message; }
  });
  $("nieuw").addEventListener("click", nieuw);
  $("uitloggen").addEventListener("click", () => {
    if (bewijs) fetch(`${SUPABASE}/auth/v1/logout?scope=local`, { method: "POST", headers: { apikey: SLEUTEL, Authorization: `Bearer ${bewijs}` } }).catch(() => {});
    uit();
  });

  (async () => {
    if (bewaard() && await zorgVoorBewijs().catch(() => false) && compleet()) await begin();
    else uit();
  })();
})();
