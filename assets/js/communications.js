(() => {
  const apiBase = window.UR_BANGLA_API_BASE;
  const byId = (id) => document.getElementById(id);
  const signInForm = byId("signInForm");
  const mailForm = byId("mailForm");
  const mailEditor = byId("mailEditor");
  const { bind, sanitizeHtml, plainText } = window.URBanglaEmailComposer;
  const announcementForm = byId("announcementForm");
  const mailReview = byId("mailReview");
  const panels = [...document.querySelectorAll("[data-panel]")];
  const tokenKey = "urBanglaCommunicationsToken";
  const requestKey = "urBanglaCommunicationsRequest";
  const announcementKey = "urBanglaAnnouncementRequest";
  let token = sessionStorage.getItem(tokenKey) || "";
  let review = null;
  let editingAnnouncement = null;
  let historyTimer;

  bind(mailEditor, mailForm.querySelectorAll("[data-format]"));
  mailForm.addEventListener("reset", () => mailEditor.replaceChildren());

  async function api(path, { method = "GET", body, blob = false } = {}) {
    const session = token;
    const headers = session ? { Authorization: `Bearer ${session}` } : {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`${apiBase}/api/communications${path}`, {
      method,
      headers,
      cache: "no-store",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      const message = typeof data?.detail === "string" ? data.detail : "Request failed. Check the form and try again.";
      if (response.status === 401 && session && session === token) showSignIn(message);
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
    return blob ? response.blob() : response.json();
  }

  function showSignIn(message = "") {
    clearTimeout(historyTimer);
    token = "";
    review = null;
    sessionStorage.removeItem(tokenKey);
    if (mailReview.open) mailReview.close();
    for (const id of ["mailGroups", "mailHistoryList", "pendingPosts", "publishedAnnouncements"]) {
      byId(id).replaceChildren();
    }
    for (const id of ["mailStatus", "announcementStatus", "reviewStatus", "workspaceStatus"]) {
      byId(id).textContent = "";
    }
    mailForm.reset();
    resetAnnouncement();
    byId("signIn").hidden = false;
    byId("managerWorkspace").hidden = true;
    byId("signOut").hidden = true;
    byId("signInStatus").textContent = message;
  }

  async function perform(button, status, work) {
    button.disabled = true;
    status.textContent = "";
    try {
      await work();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function button(label, handler, primary = false) {
    const control = node("button", label, primary ? "button primary" : "button secondary");
    control.type = "button";
    control.addEventListener("click", handler);
    return control;
  }

  function readableDate(value) {
    return new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" });
  }

  async function openPanel(id) {
    for (const control of panels) {
      const active = control.dataset.panel === id;
      byId(control.dataset.panel).hidden = !active;
      control.setAttribute("aria-pressed", String(active));
    }
    const status = byId("workspaceStatus");
    status.textContent = "";
    try {
      if (id === "groupEmail") {
        await loadGroups();
        if (byId("mailHistory").open) await loadHistory();
      }
      if (id === "announcements") await loadAnnouncements();
      if (id === "reviewPosts") await loadPosts();
    } catch (error) {
      if (token) status.textContent = error.message;
    }
  }

  function showWorkspace(manager) {
    byId("managerAccount").textContent = manager.email;
    byId("signIn").hidden = true;
    byId("managerWorkspace").hidden = false;
    byId("signOut").hidden = false;
    openPanel("groupEmail");
  }

  byId("requestCode").addEventListener("click", (event) => {
    if (!signInForm.elements.email.reportValidity()) return;
    perform(event.currentTarget, byId("signInStatus"), async () => {
      const email = signInForm.elements.email.value.trim();
      await api("/access/request-code", { method: "POST", body: { email } });
      byId("signInStatus").textContent = "If this is the appointed email, check its inbox for a code.";
      signInForm.elements.code.focus();
    });
  });

  signInForm.addEventListener("submit", (event) => {
    event.preventDefault();
    perform(event.submitter, byId("signInStatus"), async () => {
      const body = Object.fromEntries(new FormData(signInForm));
      const manager = await api("/access/verify", { method: "POST", body });
      token = manager.token;
      sessionStorage.setItem(tokenKey, token);
      signInForm.elements.code.value = "";
      showWorkspace(manager);
    });
  });

  byId("signOut").addEventListener("click", (event) => {
    perform(event.currentTarget, byId("workspaceStatus"), async () => {
      try {
        await api("/session", { method: "DELETE" });
      } finally {
        showSignIn("Signed out.");
      }
    });
  });

  panels.forEach((control) => control.addEventListener("click", () => openPanel(control.dataset.panel)));

  async function loadGroups() {
    const groups = await api("/groups");
    const selected = new Set(new FormData(mailForm).getAll("group"));
    const labels = groups.map((group) => {
      const input = node("input");
      input.type = "checkbox";
      input.name = "group";
      input.value = group.id;
      input.disabled = group.recipient_count === 0;
      input.checked = !input.disabled && selected.has(input.value);
      const label = node("label");
      label.append(input, document.createTextNode(`${group.name} (${group.recipient_count})`));
      return label;
    });
    byId("mailGroups").replaceChildren(...(labels.length ? labels : [node("p", "Ask an admin to create a mailing group.")]));
  }

  function composeEmail() {
    const entries = new FormData(mailForm);
    const html = sanitizeHtml(mailEditor.innerHTML);
    const message = plainText(html);
    if (!message) {
      mailEditor.focus();
      throw new Error("Write a message before sending.");
    }
    if (message.length > 8000 || html.length > 12000) {
      throw new Error("Shorten the message or remove some formatting before sending.");
    }
    return {
      group_ids: entries.getAll("group").map(Number),
      subject: entries.get("subject").trim(),
      message,
      html_message: html,
    };
  }

  mailForm.addEventListener("submit", (event) => {
    event.preventDefault();
    perform(event.submitter, byId("mailStatus"), async () => {
      const body = composeEmail();
      if (!body.group_ids.length) throw new Error("Choose at least one mailing group.");
      const details = await api("/mail/preview", { method: "POST", body });
      const saved = JSON.parse(sessionStorage.getItem(requestKey) || "null");
      const requestId = saved?.preview === details.preview ? saved.id : crypto.randomUUID();
      review = { ...body, preview: details.preview, request_id: requestId };
      const recipientLabel = `${details.recipient_count} recipient${details.recipient_count === 1 ? "" : "s"}`;
      byId("mailReviewAudience").textContent = `${details.groups.join(", ")} · ${recipientLabel}`;
      byId("mailReviewFrom").textContent = `From ${details.from}`;
      byId("mailReviewSubject").textContent = body.subject;
      const previewHtml = sanitizeHtml(details.html_message || "");
      const previewMessage = byId("mailReviewMessage");
      previewMessage.classList.toggle("communications-copy", !previewHtml);
      if (previewHtml) previewMessage.innerHTML = previewHtml;
      else previewMessage.textContent = body.message;
      byId("mailReviewStatus").textContent = "";
      byId("confirmSend").textContent = `Send to ${recipientLabel}`;
      mailReview.showModal();
      byId("cancelSend").focus();
    });
  });

  byId("sendTest").addEventListener("click", (event) => {
    if (!mailForm.reportValidity()) return;
    perform(event.currentTarget, byId("mailStatus"), async () => {
      const { subject, message, html_message } = composeEmail();
      await api("/mail/test", { method: "POST", body: { subject, message, html_message } });
      byId("mailStatus").textContent = "Test email accepted for delivery to your sign-in address.";
    });
  });

  byId("cancelSend").addEventListener("click", () => mailReview.close());
  mailReview.addEventListener("cancel", (event) => {
    if (byId("confirmSend").disabled) event.preventDefault();
  });

  byId("confirmSend").addEventListener("click", (event) => {
    const cancel = byId("cancelSend");
    perform(event.currentTarget, byId("mailReviewStatus"), async () => {
      if (!review) return;
      cancel.disabled = true;
      try {
        sessionStorage.setItem(requestKey, JSON.stringify({ preview: review.preview, id: review.request_id }));
        const result = await api("/mail", { method: "POST", body: review });
        sessionStorage.removeItem(requestKey);
        mailReview.close();
        mailForm.reset();
        byId("mailStatus").textContent = `Campaign #${result.campaign_id} queued for ${result.recipient_count} recipients.`;
        if (byId("mailHistory").open) refreshHistory();
        else byId("mailHistory").open = true;
      } finally {
        cancel.disabled = false;
      }
    });
  });

  async function loadHistory() {
    clearTimeout(historyTimer);
    const campaigns = await api("/mail");
    const entries = campaigns.map((campaign) => {
      const article = node("article");
      article.append(
        node("h3", campaign.subject),
        node("p", `#${campaign.id} · ${readableDate(campaign.created_at)} · ${campaign.groups.join(", ")}`),
        node("p", `${campaign.sent} accepted · ${campaign.pending} pending · ${campaign.failed} failed · ${campaign.skipped} skipped · ${campaign.unknown} unconfirmed`),
      );
      return article;
    });
    byId("mailHistoryList").replaceChildren(...(entries.length ? entries : [node("p", "No group emails sent yet.")]));
    if (byId("mailHistory").open && campaigns.some((campaign) => campaign.pending)) {
      historyTimer = setTimeout(refreshHistory, 5000);
    }
  }

  function refreshHistory() {
    loadHistory().catch((error) => {
      if (token) byId("mailHistoryList").textContent = error.message;
    });
  }

  byId("mailHistory").addEventListener("toggle", () => {
    if (byId("mailHistory").open && token) refreshHistory();
    else clearTimeout(historyTimer);
  });

  async function loadAnnouncements() {
    const announcements = await api("/announcements");
    const entries = announcements.map((item) => {
      const article = node("article");
      const actions = node("div", "", "communications-actions");
      const edit = button("Edit", () => {
        if (byId("publishAnnouncement").disabled) return;
        editingAnnouncement = item.id;
        announcementForm.elements.title.value = item.title;
        announcementForm.elements.body.value = item.body;
        byId("announcementEditorTitle").textContent = "Edit announcement";
        byId("publishAnnouncement").textContent = "Save changes";
        byId("cancelAnnouncementEdit").hidden = false;
        byId("announcementStatus").textContent = "";
        announcementForm.elements.title.focus();
      });
      const withdraw = button("Unpublish", (event) => {
        if (!window.confirm(`Unpublish “${item.title}” from the website?`)) return;
        perform(event.currentTarget, byId("announcementStatus"), async () => {
          await api(`/announcements/${item.id}`, { method: "DELETE" });
          if (editingAnnouncement === item.id) resetAnnouncement();
          byId("announcementStatus").textContent = "Announcement unpublished.";
          await loadAnnouncements();
        });
      });
      actions.append(edit, withdraw);
      article.append(node("h3", item.title), node("p", readableDate(item.published_at)),
        node("p", item.body, "communications-copy"), actions);
      return article;
    });
    byId("publishedAnnouncements").replaceChildren(...(entries.length ? entries : [node("p", "No published announcements.")]));
  }

  function resetAnnouncement() {
    editingAnnouncement = null;
    announcementForm.reset();
    byId("announcementEditorTitle").textContent = "Publish an announcement";
    byId("publishAnnouncement").textContent = "Publish to website";
    byId("cancelAnnouncementEdit").hidden = true;
  }

  byId("cancelAnnouncementEdit").addEventListener("click", () => {
    if (!byId("publishAnnouncement").disabled) resetAnnouncement();
  });

  announcementForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const id = editingAnnouncement;
    if (!window.confirm(id ? "Update this announcement on the website?" : "Publish this announcement on the public website?")) return;
    perform(event.submitter, byId("announcementStatus"), async () => {
      const body = Object.fromEntries(new FormData(announcementForm));
      if (id) {
        await api(`/announcements/${id}`, { method: "PUT", body });
      } else {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(body)));
        const hash = [...new Uint8Array(digest)].join(".");
        const saved = JSON.parse(sessionStorage.getItem(announcementKey) || "null");
        const requestId = saved?.hash === hash ? saved.id : crypto.randomUUID();
        sessionStorage.setItem(announcementKey, JSON.stringify({ hash, id: requestId }));
        await api("/announcements", { method: "POST", body: { ...body, request_id: requestId } });
        sessionStorage.removeItem(announcementKey);
      }
      resetAnnouncement();
      byId("announcementStatus").textContent = id ? "Announcement updated." : "Announcement published.";
      await loadAnnouncements();
    });
  });

  function renderPost(post) {
    const article = node("article");
    const status = node("p", "", "communications-status");
    status.setAttribute("role", "status");
    const author = post.visibility === "anonymous" ? "Anonymous" : post.name || "Community member";
    article.append(
      node("h3", post.title || "Untitled post"),
      node("p", `${post.section_title} · ${author} · ${readableDate(post.created_at)}`),
      node("p", post.experience, "communications-copy"),
    );
    if (post.image_url) {
      const image = node("img");
      image.alt = "Image submitted with the post";
      image.src = post.image_url;
      image.loading = "lazy";
      article.append(image);
    }

    const actions = node("div", "", "communications-actions");
    if (post.attachment_name) {
      actions.append(button("Download PDF", (event) => {
        perform(event.currentTarget, status, async () => {
          const pdf = await api(`/posts/${post.id}/attachment`, { blob: true });
          const url = URL.createObjectURL(pdf);
          const link = node("a");
          link.href = url;
          link.download = post.attachment_name;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        });
      }));
    }

    for (const [label, decision] of [["Approve", "approved"], ["Decline", "rejected"]]) {
      actions.append(button(label, (event) => {
        if (!window.confirm(`${label} “${post.title || "Untitled post"}”?`)) return;
        perform(event.currentTarget, status, async () => {
          await api(`/posts/${post.id}`, { method: "PATCH", body: { status: decision } });
          byId("reviewStatus").textContent = decision === "approved" ? "Post approved and published." : "Post declined.";
          await loadPosts();
        });
      }, decision === "approved"));
    }
    article.append(actions, status);
    return article;
  }

  async function loadPosts() {
    const posts = await api("/posts");
    const entries = posts.map(renderPost);
    byId("pendingPosts").replaceChildren(...(entries.length ? entries : [node("p", "No posts waiting for review.")]));
  }

  byId("refreshReviews").addEventListener("click", (event) => {
    perform(event.currentTarget, byId("reviewStatus"), loadPosts);
  });

  if (token) {
    api("/session").then(showWorkspace).catch((error) => showSignIn(error.message));
  }
})();
