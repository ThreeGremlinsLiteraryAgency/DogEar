/* Paper Gremlin — club community-book picker */
(() => {
  "use strict";
  if (window.__pgClubCommunityPicker) return;
  const modal = document.getElementById("searchModal");
  const input = document.getElementById("bookSearch");
  const results = document.getElementById("results");
  const button = document.getElementById("searchBtn");
  if (!modal || !input || !results || !button ||
      typeof supabaseClient === "undefined" ||
      typeof renderSearchResults !== "function" ||
      typeof hasLeadershipAccess !== "function") return;
  window.__pgClubCommunityPicker = true;
  let requestNumber = 0;
  let saving = false;
  const make = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const heading = modal.querySelector(".modal-head h2");
  if (heading) heading.textContent = "Find a Club Book";
  const hint = modal.querySelector(".search-help");
  if (hint) hint.textContent =
    "Search the Paper Gremlin catalog and community-added books by title, author, or ISBN. Unverified books may be used by clubs but are not automatically approved.";
  function permitted() {
    return hasLeadershipAccess() && !ballotIsOpen() && !ballotIsClosed() && !ballotIsFinalized();
  }
  function statusText(status) {
    if (status === "verified" || status === "manually_verified") return "Community-added · Verified";
    return "Community-added · Unverified";
  }
  function errorLine(text) {
    const item = make("p",text,"no-results");
    item.setAttribute("role","status");
    return item;
  }
  async function selectBook(book, action) {
    if (saving) return;
    if (!permitted() || ![1,2,3].includes(Number(selectedSlot))) {
      showMessage("Only active club leadership can change a draft ballot.","error");
      return;
    }
    const slot = Number(selectedSlot);
    // Confirm the action separately from any decision to verify a book globally.
    if (!window.confirm("Use "+book.title+" as ballot choice "+slot+"?")) return;
    saving = true; action.disabled = true;
    let saved = false;
    try {
      if (!ballotId) {
        await ensureBallot();
        await loadExistingBallot();
      }
      if (!permitted() || !ballotId) throw new Error("This ballot is no longer editable.");
      const {error} = await supabaseClient.rpc("pg_club_choose_submitted_book",{
        p_club_id:Number(clubId),p_ballot_id:Number(ballotId),p_slot:slot,p_book_id:Number(book.id)
      });
      if (error) throw error;
      saved = true;
      closeSearch();
      await reloadBallot();
      showMessage(book.title+" is now Choice "+slot+".","success");
    } catch (err) {
      const message = saved
        ? "Book saved. Refresh the ballot to display the change."
        : "Could not save this community book: "+(err.message || "Unknown error");
      showMessage(message,"error");
      if (!saved && modal.classList.contains("show")) {
        results.prepend(errorLine(message));
      }
    } finally {
      saving = false;
      action.disabled = false;
    }
  }
  function card(book) {
    const result=make("article",undefined,"result");
    const cover=make("div","PG","result-cover");
    const info=make("div");
    info.append(make("h3",book.title||"Untitled book"));
    info.append(make("div",Array.isArray(book.authors)?book.authors.join(", "):"Unknown author","result-author"));
    info.append(make("div",statusText(book.verification_status),"result-meta"));
    const detail=[book.isbn_13||book.isbn_10,book.publisher,book.published_date].filter(Boolean).join(" · ");
    if(detail)info.append(make("div",detail,"result-meta"));
    const action=make("button","Use Book","btn secondary");
    action.type="button";
    action.addEventListener("click",()=>selectBook(book,action));
    result.append(cover,info,action);
    return result;
  }
  async function search() {
    if (saving || !permitted()) return;
    const query=input.value.trim();
    const n=++requestNumber;
    results.replaceChildren(errorLine(query.length<2?"Enter at least two characters.":"Searching Paper Gremlin…"));
    if(query.length<2)return;
    const calls=await Promise.allSettled([
      supabaseClient.rpc("pg_club_submission_search",{p_club_id:Number(clubId),p_query:query.slice(0,120)}),
      searchOpenLibraryWorks(supabaseClient,query.slice(0,120),20)
    ]);
    if(n!==requestNumber || !modal.classList.contains("show") || input.value.trim()!==query)return;
    const community=calls[0], imported=calls[1];
    const books=community.status==="fulfilled"&&!community.value.error&&Array.isArray(community.value.data)?community.value.data:[];
    const catalog=imported.status==="fulfilled"&&Array.isArray(imported.value)?imported.value:[];
    const communityFailed=community.status!=="fulfilled"||!!community.value?.error;
    const catalogFailed=imported.status!=="fulfilled";
    if(catalog.length) {
      renderSearchResults(catalog);
      results.prepend(make("h3","Imported catalog"));
    } else {
      results.replaceChildren();
      if(catalogFailed)results.append(errorLine("Imported catalog search is temporarily unavailable."));
    }
    const panel=document.createElement("section");
    panel.style.display="grid";panel.style.gap="10px";
    if(books.length){
      panel.append(make("h3","Community-added books"));
      books.forEach(book=>panel.append(card(book)));
      results.prepend(panel);
    }
    if(communityFailed)results.prepend(errorLine("Community-book search is temporarily unavailable. Please retry."));
    if(!books.length&&!catalog.length&&!communityFailed&&!catalogFailed)
      results.replaceChildren(errorLine("No titles matched. Try a shorter title or author."));
  }
  // Capture these events before the legacy imported-only handlers can run.
  button.addEventListener("click",event=>{event.preventDefault();event.stopImmediatePropagation();void search();},true);
  input.addEventListener("keydown",event=>{
    if(event.key==="Enter"){event.preventDefault();event.stopImmediatePropagation();void search();}
  },true);
  input.addEventListener("input",()=>{
    requestNumber++;
    results.replaceChildren(errorLine("Press Search to find a club book."));
  });
  // Closing or reopening a picker cancels late responses from the previous slot.
  new MutationObserver(()=>{requestNumber++;}).observe(modal,{attributes:true,attributeFilter:["class"]});
})();