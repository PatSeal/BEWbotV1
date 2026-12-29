// Turns the Markdown that AI models write into page elements.
// It never uses innerHTML, so a reply cannot inject HTML or scripts.
(function () {
  const FENCE = /^\s*(`{3,}|~{3,})\s*([\w-]*)/;
  const HEADING = /^#{1,6}\s+(.*)$/;
  const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
  const QUOTE = /^\s*>\s?/;
  const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
  const TABLE_LINE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
  const INLINE = /(`+)([\s\S]*?[^`])\1(?!`)|\*\*([\s\S]+?)\*\*|\*([^\s*][^*]*)\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"*])/;

  function make(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) inline(node, text);
    return node;
  }

  function link(url, label) {
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = label;
    return a;
  }

  function inline(parent, text) {
    let match;
    while ((match = INLINE.exec(text))) {
      parent.append(text.slice(0, match.index));
      if (match[2] !== undefined) {
        const code = document.createElement("code");
        code.textContent = match[2];
        parent.append(code);
      } else if (match[3] !== undefined) parent.append(make("strong", match[3]));
      else if (match[4] !== undefined) parent.append(make("em", match[4]));
      else if (match[5] !== undefined) parent.append(link(match[6], match[5]));
      else parent.append(link(match[7], match[7]));
      text = text.slice(match.index + match[0].length);
    }
    parent.append(text);
  }

  const indent = (line) => line.match(/^\s*/)[0].length;

  function isTable(lines, i) {
    return lines[i].includes("|") && i + 1 < lines.length &&
      lines[i + 1].includes("|") && TABLE_LINE.test(lines[i + 1]);
  }

  function startsBlock(lines, i) {
    const line = lines[i];
    return !line.trim() || FENCE.test(line) || HEADING.test(line) || RULE.test(line) ||
      LIST_ITEM.test(line) || QUOTE.test(line) || isTable(lines, i);
  }

  function cells(line) {
    return line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
  }

  function blocks(lines) {
    const out = document.createDocumentFragment();
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      let match;

      if (!line.trim()) {
        i++;
      } else if ((match = line.match(FENCE))) {
        const base = indent(line);
        const body = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(match[1])) {
          body.push(lines[i].slice(Math.min(base, indent(lines[i]))));
          i++;
        }
        i++;
        const pre = document.createElement("pre");
        const code = document.createElement("code");
        pre.tabIndex = 0;
        if (match[2]) pre.dataset.language = match[2].toLowerCase();
        code.textContent = body.join("\n");
        pre.append(code);
        out.append(pre);
      } else if ((match = line.match(HEADING))) {
        out.append(make(/^##?\s/.test(line) ? "h3" : "h4", match[1]));
        i++;
      } else if (RULE.test(line)) {
        out.append(document.createElement("hr"));
        i++;
      } else if (LIST_ITEM.test(line)) {
        i = list(out, lines, i);
      } else if (QUOTE.test(line)) {
        const body = [];
        while (i < lines.length && QUOTE.test(lines[i])) body.push(lines[i++].replace(QUOTE, ""));
        const quote = document.createElement("blockquote");
        quote.append(blocks(body));
        out.append(quote);
      } else if (isTable(lines, i)) {
        i = table(out, lines, i);
      } else {
        const body = [line.trim()];
        i++;
        while (i < lines.length && !startsBlock(lines, i)) body.push(lines[i++].trim());
        out.append(make("p", body.join("\n")));
      }
    }
    return out;
  }

  function list(out, lines, i) {
    const first = lines[i].match(LIST_ITEM);
    const base = first[1].length;
    const ordered = /\d/.test(first[2]);
    const node = document.createElement(ordered ? "ol" : "ul");
    if (ordered) node.start = parseInt(first[2], 10);

    const isSibling = (line) => {
      const match = line.match(LIST_ITEM);
      return match && match[1].length === base && /\d/.test(match[2]) === ordered && !RULE.test(line);
    };

    while (i < lines.length && isSibling(lines[i])) {
      const body = [lines[i].match(LIST_ITEM)[3]];
      const children = [];
      i++;
      while (i < lines.length && (!lines[i].trim() || indent(lines[i]) > base)) children.push(lines[i++]);
      const filled = children.filter((child) => child.trim());
      const cut = filled.length ? Math.min(...filled.map(indent)) : 0;
      const item = document.createElement("li");
      item.append(blocks(body.concat(children.map((child) => child.slice(cut)))));
      node.append(item);
    }
    out.append(node);
    return i;
  }

  function table(out, lines, i) {
    const node = document.createElement("table");
    const addRow = (parent, line, tag) => {
      const row = document.createElement("tr");
      cells(line).forEach((cell) => row.append(make(tag, cell)));
      parent.append(row);
    };
    const head = document.createElement("thead");
    const body = document.createElement("tbody");
    addRow(head, lines[i], "th");
    i += 2;
    while (i < lines.length && lines[i].trim() && lines[i].includes("|")) addRow(body, lines[i++], "td");
    node.append(head, body);
    const wrap = document.createElement("div");
    wrap.className = "table-wrap";
    wrap.append(node);
    out.append(wrap);
    return i;
  }

  window.renderMarkdown = (text) => blocks(text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"));
})();
