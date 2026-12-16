(() => {
  const allowedTags = new Set(["A", "B", "BR", "DIV", "EM", "I", "LI", "OL", "P", "STRONG", "U", "UL"]);

  function normalizeUrl(rawUrl) {
    const link = String(rawUrl || "").trim();
    if (!link) return "";
    if (/^(https?:\/\/|mailto:)/i.test(link)) return link;
    if (/^[a-z][a-z\d+.-]*:/i.test(link) && !/^[a-z\d.-]+:\d+(?:\/|$)/i.test(link)) return "";
    return `https://${link}`;
  }

  function sanitizeHtml(value) {
    const template = document.createElement("template");
    template.innerHTML = value;
    template.content.querySelectorAll("script, style, iframe, object, embed").forEach((node) => node.remove());

    template.content.querySelectorAll("*").forEach((node) => {
      if (!allowedTags.has(node.tagName)) {
        node.replaceWith(...node.childNodes);
        return;
      }

      const originalHref = node.tagName === "A" ? node.getAttribute("href") : "";
      [...node.attributes].forEach((attribute) => node.removeAttribute(attribute.name));
      if (node.tagName === "A") {
        const href = normalizeUrl(originalHref);
        if (!href) {
          node.replaceWith(...node.childNodes);
          return;
        }
        node.setAttribute("href", href);
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
      }
    });

    return template.innerHTML.trim();
  }

  function plainText(safeHtml) {
    const template = document.createElement("template");
    template.innerHTML = safeHtml;

    function childrenText(parent, depth) {
      return [...parent.childNodes].map((child) => render(child, depth)).join("");
    }

    function render(node, depth) {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent;
      if (node.tagName === "BR") return "\n";

      if (node.tagName === "UL" || node.tagName === "OL") {
        const items = [...node.children].map((item, i) => {
          const marker = node.tagName === "OL" ? `${i + 1}.` : "-";
          return `${"  ".repeat(depth)}${marker} ${childrenText(item, depth + 1).trim()}`;
        });
        return `\n${items.join("\n")}\n`;
      }

      const content = childrenText(node, depth);
      if (node.tagName === "A") {
        const href = node.getAttribute("href");
        return href && href !== content ? `${content} (${href})` : content;
      }
      if (node.tagName === "P" || node.tagName === "DIV") return `\n${content}\n`;
      return content;
    }

    return childrenText(template.content, 0).replaceAll("\u00a0", " ").replace(/\n{3,}/g, "\n\n").trim();
  }

  function askForLink(callback) {
    const dialog = document.createElement("dialog");
    dialog.className = "email-link-dialog";
    dialog.setAttribute("aria-label", "Add email link");
    dialog.innerHTML = `
      <form method="dialog">
        <label>Website or email link <input name="url" type="text" required /></label>
        <div>
          <button class="button primary" type="submit" value="add">Add link</button>
          <button class="button secondary" type="submit" value="cancel" formnovalidate>Cancel</button>
        </div>
      </form>
    `;
    const form = dialog.querySelector("form");
    const input = form.elements.url;
    form.addEventListener("submit", (event) => {
      if (event.submitter.value !== "add" || normalizeUrl(input.value)) return;
      event.preventDefault();
      input.setCustomValidity("Enter a website URL or a mailto link.");
      input.reportValidity();
    });
    input.addEventListener("input", () => input.setCustomValidity(""));
    dialog.addEventListener("close", () => {
      const url = dialog.returnValue === "add" ? normalizeUrl(input.value) : "";
      dialog.remove();
      callback(url);
    });
    document.body.append(dialog);
    dialog.showModal();
    input.focus();
  }

  function bind(editor, buttons, onChange = () => {}) {
    if (!editor) return;
    let lastSelection;

    function rememberSelection() {
      const selection = window.getSelection();
      if (selection?.rangeCount && editor.contains(selection.anchorNode) && editor.contains(selection.focusNode)) {
        lastSelection = selection.getRangeAt(0).cloneRange();
      }
    }

    function focusSelection(range = lastSelection, restore = false) {
      const selection = window.getSelection();
      if (!restore && document.activeElement === editor && editor.contains(selection?.anchorNode ?? null)) return;
      editor.focus();
      if (range && editor.contains(range.commonAncestorContainer)) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }

    function updateToolbar() {
      const selected = editor.contains(window.getSelection()?.anchorNode ?? null);
      buttons.forEach((button) => {
        if (button.hasAttribute("aria-pressed")) {
          button.setAttribute("aria-pressed", String(selected && document.queryCommandState(button.dataset.format)));
        }
      });
    }

    function changed() {
      rememberSelection();
      updateToolbar();
      onChange();
    }

    document.addEventListener("selectionchange", () => {
      rememberSelection();
      updateToolbar();
    });

    buttons.forEach((button) => {
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => {
        const command = button.dataset.format;
        if (command === "createLink") {
          rememberSelection();
          const range = lastSelection;
          askForLink((url) => {
            focusSelection(range, true);
            if (!url) return;
            if (window.getSelection().isCollapsed) {
              const link = document.createElement("a");
              link.href = url;
              link.textContent = url;
              document.execCommand("insertHTML", false, link.outerHTML);
            } else {
              document.execCommand("createLink", false, url);
            }
            changed();
          });
          return;
        }
        focusSelection();
        document.execCommand(command, false, null);
        changed();
      });
    });

    editor.addEventListener("input", changed);
    editor.addEventListener("paste", (event) => {
      event.preventDefault();
      const text = event.clipboardData?.getData("text/plain") || "";
      document.execCommand("insertText", false, text);
      changed();
    });
  }

  window.URBanglaEmailComposer = { bind, normalizeUrl, sanitizeHtml, plainText };
})();
