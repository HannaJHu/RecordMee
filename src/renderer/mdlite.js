// Turns the AI's simple markdown (**bold**, "- " bullets, "1. " lists) into safe HTML for Call reports.
(function (root) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,!?:;]|$)/g, '$1<i>$2</i>');
  function mdLite(text) {
    const out = []; let list = '';
    const close = () => { if (list) { out.push(`</${list}>`); list = ''; } };
    let prevRaw = '';
    for (const raw of String(text || '').split('\n')) {
      const line = raw.trim(); const before = prevRaw; prevRaw = raw;
      if (!line) { close(); continue; }
      const head = line.match(/^#{1,6}\s+(.+)$/) || line.match(/^\*\*([^*]+)\*\*:?$/);
      if (head) { close(); out.push(`<h3>${inline(head[1].replace(/:$/, ''))}</h3>`); continue; }
      const ul = line.match(/^[-*•]\s+(.+)$/); const ol = line.match(/^\d+[.)]\s+(.+)$/);
      if (ul || ol) { const kind = ul ? 'ul' : 'ol'; if (list !== kind) { close(); out.push(`<${kind}>`); list = kind; } out.push(`<li>${inline((ul || ol)[1])}</li>`); continue; }
      // Lines right after each other (like an email sign-off) stay together, one line each.
      if (!list && out.length && /<\/p>$/.test(out[out.length - 1]) && before.trim() && !/^#|^\*\*[^*]+\*\*:?$/.test(before.trim())) { out[out.length - 1] = out[out.length - 1].replace(/<\/p>$/, `<br>${inline(line)}</p>`); continue; }
      close(); out.push(`<p>${inline(line)}</p>`);
    }
    close();
    return out.join('');
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { mdLite };
  else root.mdLite = mdLite;
})(typeof window !== 'undefined' ? window : globalThis);
