"use strict";
// Geen externe code en niets wordt bewaard: het inlogbewijs staat alleen in het geheugen van deze pagina.
// De publiceerbare sleutel is bedoeld om openbaar te zijn en geeft zelf nergens toegang toe.
(() => {
  const SUPABASE = "https://wiflkrteflvdbekjrjmw.supabase.co";
  const SLEUTEL = "sb_publishable_GMTp8tMOdRfE5fL5TnYtCA_H_2-MBss";
  const TERUG_NAAR = "https://claude.ai";          // nergens anders heen

  const $ = (id) => document.getElementById(id);
  const main = document.querySelector("main");
  if (window.top !== window.self) return;          // niet in een frame van een andere site tonen
  main.hidden = false;

  const meld = (tekst) => { $("melding").textContent = tekst; };
  const toon = (id) => { for (const k of ["inloggen", "toestemming"]) $(k).hidden = k !== id; };
  const id = new URLSearchParams(location.search).get("authorization_id") ?? "";
  let bewijs = "";

  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) {
    meld("Deze link klopt niet. Begin opnieuw vanuit Claude.");
    return;
  }

  async function vraag(pad, methode, inhoud) {
    const antwoord = await fetch(`${SUPABASE}/auth/v1/${pad}`, {
      method: methode, credentials: "omit", cache: "no-store",
      headers: { apikey: SLEUTEL, "Content-Type": "application/json", ...(bewijs && { Authorization: `Bearer ${bewijs}` }) },
      body: inhoud && JSON.stringify(inhoud),
    });
    return { ok: antwoord.ok, status: antwoord.status, data: await antwoord.json().catch(() => ({})) };
  }

  function veilig(url) {
    try { return new URL(url).origin === TERUG_NAAR; } catch { return false; }
  }

  function ga(url) {
    if (!veilig(url)) { toon(""); meld("Het adres om naar terug te gaan is niet van Claude. Er is niets doorgestuurd."); return; }
    location.replace(url);
  }

  async function bezig(knoppen, werk) {
    meld("");
    knoppen.forEach((k) => { k.disabled = true; });
    try { await werk(); } catch { meld("Er ging iets mis met de verbinding. Probeer het opnieuw."); }
    knoppen.forEach((k) => { k.disabled = false; });
  }

  $("inloggen").addEventListener("submit", (e) => {
    e.preventDefault();
    bezig([e.target.querySelector("button")], async () => {
      const r = await vraag("token?grant_type=password", "POST", { email: $("email").value.trim(), password: $("wachtwoord").value });
      $("wachtwoord").value = "";
      if (!r.ok || !r.data.access_token) {
        meld(r.status === 429 ? "Te veel pogingen. Wacht even en probeer het opnieuw." : "E-mailadres of wachtwoord klopt niet.");
        return;
      }
      bewijs = r.data.access_token;
      const d = await vraag(`oauth/authorizations/${encodeURIComponent(id)}`, "GET");
      if (!d.ok) { toon(""); meld("Deze aanvraag is verlopen. Begin opnieuw vanuit Claude."); return; }
      if (d.data.redirect_url) { ga(d.data.redirect_url); return; }
      if (!veilig(d.data.redirect_uri)) { toon(""); meld("Deze aanvraag komt niet van Claude. Geef geen toegang en sluit deze pagina."); return; }
      $("wie").textContent = d.data.user?.email ?? "";
      $("app").textContent = d.data.client?.name ?? "Onbekende app";
      $("terug").textContent = new URL(d.data.redirect_uri).host;
      toon("toestemming");
      $("ja").focus();
    });
  });

  const besluit = (actie) => bezig([$("ja"), $("nee")], async () => {
    const r = await vraag(`oauth/authorizations/${encodeURIComponent(id)}/consent`, "POST", { action: actie });
    if (!r.ok || !r.data.redirect_url) { toon(""); meld("Dat lukte niet. Begin opnieuw vanuit Claude."); return; }
    ga(r.data.redirect_url);
  });
  $("ja").addEventListener("click", () => besluit("approve"));
  $("nee").addEventListener("click", () => besluit("deny"));

  toon("inloggen");
  $("email").focus();
})();
