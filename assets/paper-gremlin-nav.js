(() => {
  if (document.querySelector(".pg-global-bar")) return;

  const file = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  const isClub = /^(club-|club\.html|create-club|discussion\.html)/.test(file);
  const isBeta = /^beta-/.test(file);
  const isBook = /^(book-detail|book|books|search|ratings)\.html$/.test(file);
  const items = [
    ["explore.html", "Explore"], ["discover.html", "Books"], ["clubs.html", "Clubs"],
    ["reading-tracker.html", "Tracker"], ["dogears.html", "DogEars"], ["badges.html", "Badges"],
    ["beta-reading.html", "Beta Reading"], ["marketplace.html", "Marketplace"]
  ];
  const active = href => file === href || (href === "clubs.html" && isClub) ||
    (href === "beta-reading.html" && isBeta) || (href === "discover.html" && isBook);

  // Keep the homepage and print-friendly analytics styling intact.
  if (!["index.html", "admin-analytics.html"].includes(file) &&
      !document.querySelector('link[href*="paper-gremlin-app.css"]')) {
    const skin = document.createElement("link");
    skin.rel = "stylesheet";
    skin.href = "assets/paper-gremlin-app.css?v=20261223c";
    document.head.insertBefore(skin, document.querySelector('link[href*="paper-gremlin-header.css"]') || null);
  }
  if (!document.querySelector('link[href*="paper-gremlin-header.css"]')) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "assets/paper-gremlin-header.css?v=20261225";
    document.head.appendChild(css);
  }

  const bar = document.createElement("header");
  bar.className = "pg-global-bar";
  bar.innerHTML = `
    <a class="pg-global-brand" href="index.html" aria-label="Paper Gremlin home">
      <span class="pg-global-mark" aria-hidden="true">✦</span><span>Paper Gremlin</span>
    </a>
    <nav class="pg-global-nav" id="pgMainNav" aria-label="Main navigation">
      ${items.map(([href, label]) => `<a href="${href}"${active(href) ? ' class="active" aria-current="page"' : ""}>${label}</a>`).join("")}
    </nav>
    <button class="pg-nav-toggle" type="button" aria-label="Toggle navigation" aria-controls="pgMainNav" aria-expanded="false">☰</button>
    <div class="pg-global-account">
      <details class="pg-account-menu">
        <summary aria-label="Account menu"><span id="pgAccountName">Account</span><span aria-hidden="true" class="pg-account-arrow">▾</span></summary>
        <div class="pg-account-links">
          <a id="pgProfileLink" href="profile.html" hidden>Profile</a>
          <a id="pgClubsLink" href="clubs.html" hidden>Clubs</a>
          <a id="pgAdminLink" href="admin-dashboard.html" hidden>Admin</a>
          <button id="pgSignOut" type="button" hidden>Sign Out</button>
          <a id="pgSignIn" href="auth.html#login">Sign In</a>
          <a id="pgJoin" href="auth.html#signup">Join</a>
        </div>
      </details>
    </div>`;

  document.body.prepend(bar);
  document.body.classList.add("pg-has-global-nav");
  if (!/^(index|explore|auth|admin-analytics)\.html$/.test(file)) {
    if (!getComputedStyle(document.body).backgroundImage.includes("url(")) {
      document.body.classList.add("pg-campfire-background");
    }
  }
  document.querySelectorAll("body > header:not(.pg-global-bar), body > .topbar, body > .top").forEach(el => el.classList.add("pg-legacy-nav"));
  const menu = bar.querySelector(".pg-account-menu");
  const summary = menu.querySelector("summary");
  const toggle = bar.querySelector(".pg-nav-toggle");
  const name = bar.querySelector("#pgAccountName");
  const profile = bar.querySelector("#pgProfileLink");
  const clubs = bar.querySelector("#pgClubsLink");
  const admin = bar.querySelector("#pgAdminLink");
  const out = bar.querySelector("#pgSignOut");
  const signIn = bar.querySelector("#pgSignIn");
  const join = bar.querySelector("#pgJoin");

  function closeNav() {
    bar.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
  }
  toggle.addEventListener("click", () => {
    menu.open = false;
    toggle.setAttribute("aria-expanded", String(bar.classList.toggle("open")));
  });
  menu.addEventListener("toggle", () => { if (menu.open) closeNav(); });
  document.addEventListener("pointerdown", event => {
    if (!bar.contains(event.target)) { menu.open = false; closeNav(); }
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    if (menu.open) { menu.open = false; summary.focus(); }
    else if (bar.classList.contains("open")) { closeNav(); toggle.focus(); }
  });

  function setName(value) {
    name.textContent = value;
    summary.setAttribute("aria-label", value + " account menu");
  }

  let generation = 0;
  let authClient;
  async function renderSession(session) {
    const current = ++generation;
    const user = session?.user;
    profile.hidden = clubs.hidden = out.hidden = !user;
    signIn.hidden = join.hidden = !!user;
    admin.hidden = true;
    if (!user) { setName("Account"); return; }
    const metadata = user.user_metadata || {};
    const fallback = metadata.display_name || metadata.full_name || metadata.name || metadata.username || "My account";
    setName(String(fallback));
    // Both reads are restricted to the authenticated user's existing permissions.
    const [identity, role] = await Promise.allSettled([
      authClient.from("profiles").select("display_name,username").eq("id", user.id).maybeSingle(),
      authClient.rpc("is_site_admin")
    ]);
    if (current !== generation) return;
    if (identity.status === "fulfilled" && !identity.value.error) {
      const data = identity.value.data;
      setName(String(data?.display_name || data?.username || fallback));
    }
    // Never infer an admin role from editable profile or user metadata.
    if (role.status === "fulfilled" && !role.value.error && role.value.data === true) {
      admin.hidden = false;
      if (file.startsWith("admin-")) admin.setAttribute("aria-current", "page");
    }
  }

  async function getClient() {
    // Reuse the existing page's client where available to avoid competing auth refreshes.
    const findClient = getter => { try { return getter(); } catch { return null; } };
    const existing = [
      findClient(() => supabaseClient), findClient(() => sb), findClient(() => client)
    ].find(candidate => candidate?.auth && typeof candidate.from === "function" && typeof candidate.rpc === "function");
    if (existing) return existing;
    if (!window.supabase?.createClient) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
        const timeout = setTimeout(() => { script.remove(); reject(new Error("Navigation dependency timed out")); }, 15000);
        script.onload = () => { clearTimeout(timeout); resolve(); };
        script.onerror = () => { clearTimeout(timeout); reject(new Error("Navigation dependency failed to load")); };
        document.head.appendChild(script);
      });
    }
    return window.supabase.createClient("https://nrtutxjznkfvvbmaagum.supabase.co", "sb_publishable_C2t5VVsQQGqHhniETEky6A_XDK1Oycu");
  }

  out.addEventListener("click", async () => {
    if (!authClient || out.disabled) return;
    out.disabled = true;
    try {
      const { error } = await authClient.auth.signOut();
      if (error) throw error;
      location.replace("index.html");
    } catch (error) {
      out.disabled = false;
      alert("Unable to sign out. Please try again.");
    }
  });

  (async () => {
    try {
      authClient = await getClient();
      // Leave the auth callback before querying the database to avoid auth-lock deadlocks.
      authClient.auth.onAuthStateChange((event, session) => {
        if (event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION") return;
        setTimeout(() => renderSession(session).catch(console.warn), 0);
      });
      const { data, error } = await authClient.auth.getSession();
      if (error) throw error;
      await renderSession(data.session);
    } catch (error) {
      console.warn("Paper Gremlin account navigation:", error);
    }
  })();
})();
