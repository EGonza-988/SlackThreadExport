(function () {
  const urlField = document.getElementById('url-field');
  const exportBtn = document.getElementById('export-btn');
  const exportPdfBtn = document.getElementById('export-pdf-btn');
  const statusEl = document.getElementById('status');

  function setStatus(message, type) {
    statusEl.textContent = message;
    statusEl.className = 'status' + (type ? ' ' + type : '');
  }

  function clearStatus() {
    setStatus('');
  }

  async function loadClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      const trimmed = text.trim();
      if (trimmed && (trimmed.startsWith('http://') || trimmed.startsWith('https://'))) {
        urlField.value = trimmed;
      } else if (trimmed) {
        urlField.value = trimmed;
      }
    } catch (err) {
      console.debug('Clipboard read:', err.message);
    }
  }

  function getDefaultFilename(ext) {
    ext = ext || 'md';
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    return `slack-thread-${dateStr}.${ext}`;
  }

  function formatTimestamp(ts) {
    if (!ts) return '';
    if (/ at \d{1,2}:\d{2} (AM|PM)$/i.test(ts.trim())) return ts.trim();
    var m = ts.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})/);
    if (m) {
      var d = new Date(ts);
      if (!isNaN(d.getTime())) {
        var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        var hour = d.getHours();
        var ampm = hour >= 12 ? 'PM' : 'AM';
        hour = hour % 12 || 12;
        var min = String(d.getMinutes()).padStart(2, '0');
        return days[d.getDay()] + ' at ' + hour + ':' + min + ' ' + ampm;
      }
    }
    return ts;
  }

  function buildMarkdownContent(url, messages) {
    const lines = [
      '# Slack Thread',
      '',
      '- **Link:** ' + url,
      '- **Exported:** ' + new Date().toISOString(),
      '',
      '---',
      '',
    ];

    if (messages && messages.length > 0) {
      for (var idx = 0; idx < messages.length; idx++) {
        const msg = messages[idx];
        const name = msg.name || 'Unknown';
        const timeStr = formatTimestamp(msg.timestamp) || msg.timestamp || '';
        const timeDisplay = msg.messageLink && timeStr
          ? ' [' + timeStr + '](' + msg.messageLink + ')'
          : (timeStr ? ' *' + timeStr + '*' : '');

        if (msg.avatarUrl) {
          lines.push('<img src="' + String(msg.avatarUrl).replace(/"/g, '&quot;') + '" width="36" height="36" alt="" style="border-radius: 4px;" />');
        }
        lines.push('**' + escapeMd(name) + '**' + timeDisplay);
        lines.push('');
        if (msg.body) {
          lines.push(msg.body);
          lines.push('');
        }
        if (msg.reactions && msg.reactions.length > 0) {
          var reactionParts = msg.reactions.map(function (r) {
            return '<img src="' + String(r.url).replace(/"/g, '&quot;') + '" width="18" height="18" alt="" style="vertical-align: middle;" />' + (r.count || '1');
          });
          lines.push(reactionParts.join(' '));
          lines.push('');
        }
        if (msg.edited) {
          lines.push('_(edited)_');
          lines.push('');
        }
        if (msg.attachments && msg.attachments.length > 0) {
          msg.attachments.forEach(function (att) {
            if (att.thumbUrl) {
              lines.push('<a href="' + String(att.url).replace(/"/g, '&quot;') + '"><img src="' + String(att.thumbUrl).replace(/"/g, '&quot;') + '" width="120" height="120" alt="" style="max-width: 120px; max-height: 120px; object-fit: contain;" /></a>');
            } else {
              lines.push('[' + (att.name || 'attachment') + '](' + att.url + ')');
            }
          });
          lines.push('');
        }
        if (idx === 0 && messages.length > 1) {
          lines.push((messages.length - 1) + ' replies');
          lines.push('');
        }
        lines.push('* * * * *');
        lines.push('');
      }
    } else {
      lines.push('*(スレッドの内容を取得できませんでした。Slackのスレッドページを開いたタブでExportしてください)*');
      lines.push('');
    }

    return lines.join('\n');
  }

  function escapeMd(s) {
    if (!s) return '';
    return String(s).replace(/\*/g, '\\*').replace(/#/g, '\\#').replace(/\[/g, '\\[');
  }
  function escapeHtml(s) {
    if (!s) return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function escapeTablePipe(s) {
    if (!s) return '';
    return String(s).replace(/\|/g, '\\|');
  }

  function buildHtmlForPrint(url, messages) {
    var parts = [
      '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Slack Thread</title>',
      '<style>',
      'body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 12px; line-height: 1.5; color: #1d1c1d; max-width: 700px; margin: 20px auto; padding: 0 16px; }',
      'h1 { font-size: 18px; margin-bottom: 8px; }',
      '.meta { color: #616061; font-size: 11px; margin-bottom: 16px; }',
      '.message { margin-bottom: 20px; padding-bottom: 16px; border-bottom: 1px solid #e8e8e8; }',
      '.message:last-child { border-bottom: none; }',
      '.msg-header { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }',
      '.msg-avatar { width: 36px; height: 36px; border-radius: 4px; flex-shrink: 0; }',
      '.msg-name { font-weight: 600; }',
      '.msg-time { color: #616061; font-size: 11px; margin-left: 4px; }',
      '.msg-body { margin-left: 44px; white-space: pre-wrap; word-break: break-word; }',
      '.msg-reactions { margin-left: 44px; margin-top: 4px; font-size: 11px; }',
      '.msg-reactions img { width: 18px; height: 18px; vertical-align: middle; }',
      '.msg-edited { margin-left: 44px; font-size: 11px; color: #616061; font-style: italic; }',
      '.msg-attachments { margin-left: 44px; margin-top: 6px; }',
      '.msg-attachments img { max-width: 120px; max-height: 120px; object-fit: contain; }',
      '.replies-note { font-size: 11px; color: #616061; margin: 8px 0; }',
      '@media print { body { margin: 12px; } .message { break-inside: avoid; } }',
      '</style></head><body>',
      '<h1>Slack Thread</h1>',
      '<p class="meta">Link: ' + escapeHtml(url) + '<br>Exported: ' + new Date().toISOString() + '</p>',
    ];
    if (messages && messages.length > 0) {
      for (var idx = 0; idx < messages.length; idx++) {
        var msg = messages[idx];
        var name = escapeHtml(msg.name || 'Unknown');
        var timeStr = formatTimestamp(msg.timestamp) || escapeHtml(msg.timestamp || '');
        parts.push('<div class="message">');
        parts.push('<div class="msg-header">');
        if (msg.avatarUrl) {
          parts.push('<img class="msg-avatar" src="' + escapeHtml(msg.avatarUrl) + '" alt="" />');
        }
        parts.push('<span class="msg-name">' + name + '</span><span class="msg-time">' + timeStr + '</span></div>');
        if (msg.body) {
          parts.push('<div class="msg-body">' + escapeHtml(msg.body) + '</div>');
        }
        if (msg.reactions && msg.reactions.length > 0) {
          parts.push('<div class="msg-reactions">');
          msg.reactions.forEach(function (r) {
            parts.push('<img src="' + escapeHtml(r.url) + '" alt="" />' + (r.count || '1') + ' ');
          });
          parts.push('</div>');
        }
        if (msg.edited) parts.push('<div class="msg-edited">(edited)</div>');
        if (msg.attachments && msg.attachments.length > 0) {
          msg.attachments.forEach(function (att) {
            if (att.thumbUrl) {
              parts.push('<div class="msg-attachments"><a href="' + escapeHtml(att.url) + '"><img src="' + escapeHtml(att.thumbUrl) + '" alt="" /></a></div>');
            } else {
              parts.push('<div class="msg-attachments"><a href="' + escapeHtml(att.url) + '">' + escapeHtml(att.name || 'attachment') + '</a></div>');
            }
          });
        }
        if (idx === 0 && messages.length > 1) {
          parts.push('<p class="replies-note">' + (messages.length - 1) + ' replies</p>');
        }
        parts.push('</div>');
      }
    } else {
      parts.push('<p>(スレッドの内容を取得できませんでした)</p>');
    }
    parts.push('</body></html>');
    return parts.join('');
  }

  function downloadMarkdown(content, filename) {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function getThreadMessages() {
    var url = urlField.value.trim();
    if (!url) return { url: null, messages: [] };
    var tab = (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    var messages = [];
    if (tab && tab.id && tab.url && tab.url.includes('slack.com')) {
      try {
        var results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: typeof scrapeSlackThread === 'function' ? scrapeSlackThread : function () { return []; },
        });
        if (results && results[0] && results[0].result && Array.isArray(results[0].result)) {
          messages = results[0].result;
        }
      } catch (e) {
        console.debug('Script injection failed:', e);
      }
    }
    return { url: url, messages: messages };
  }

  exportBtn.addEventListener('click', async function () {
    clearStatus();
    var url = urlField.value.trim();
    if (!url) {
      setStatus('リンクを入力してください。', 'error');
      return;
    }
    setStatus('スレッドを取得しています…', '');
    try {
      var data = await getThreadMessages();
      var content = buildMarkdownContent(data.url, data.messages);
      var filename = getDefaultFilename('md');
      downloadMarkdown(content, filename);
      setStatus('ダウンロードを開始しました。', 'success');
    } catch (err) {
      setStatus('エラー: ' + (err.message || 'スレッドを取得できませんでした'), 'error');
    }
  });

  exportPdfBtn.addEventListener('click', async function () {
    clearStatus();
    var url = urlField.value.trim();
    if (!url) {
      setStatus('リンクを入力してください。', 'error');
      return;
    }
    setStatus('スレッドを取得しています…', '');
    try {
      var data = await getThreadMessages();
      var html = buildHtmlForPrint(data.url, data.messages);
      var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      var blobUrl = URL.createObjectURL(blob);
      var w = window.open(blobUrl, '_blank', 'noopener');
      if (w) {
        function doPrint() {
          setTimeout(function () {
            w.print();
            URL.revokeObjectURL(blobUrl);
          }, 250);
        }
        if (w.document && w.document.readyState === 'complete') {
          doPrint();
        } else {
          w.onload = doPrint;
        }
        setStatus('印刷ダイアログで「PDFに保存」を選んでください。', 'success');
      } else {
        URL.revokeObjectURL(blobUrl);
        setStatus('ポップアップがブロックされました。ブラウザでポップアップを許可してください。', 'error');
      }
    } catch (err) {
      setStatus('エラー: ' + (err.message || 'PDFを開けませんでした'), 'error');
    }
  });

  loadClipboard();
})();
