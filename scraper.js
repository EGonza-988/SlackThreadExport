/**
 * Export時に executeScript で注入するスクレイパー。
 * ページコンテキストで実行され、スレッド内容を返す。
 * 参照は document のみ使用（クロージャ禁止）。
 */
function scrapeSlackThread() {
  function getText(el) {
    if (!el) return '';
    return (el.textContent || el.innerText || '').trim();
  }

  function toMarkdown(node) {
    if (!node) return '';
    const buf = [];
    function walk(n) {
      if (n.nodeType === Node.TEXT_NODE) {
        buf.push(n.textContent || '');
        return;
      }
      if (n.nodeType !== Node.ELEMENT_NODE) return;
      const tag = (n.tagName || '').toLowerCase();
      const text = getText(n);
      if (tag === 'a' && n.href) {
        buf.push('[' + (text || n.href) + '](' + n.href + ')');
        return;
      }
      if (tag === 'br') { buf.push('\n'); return; }
      if (tag === 'code' && !n.querySelector('code')) {
        buf.push('`' + (text || '').replace(/`/g, '') + '`');
        return;
      }
      if (tag === 'pre') { buf.push('\n```\n' + text + '\n```\n'); return; }
      if (tag === 'b' || tag === 'strong') { buf.push('**' + text + '**'); return; }
      if (tag === 'i' || tag === 'em') { buf.push('*' + text + '*'); return; }
      if (tag === 'blockquote') {
        buf.push('\n> ' + (text || '').split('\n').join('\n> ') + '\n');
        return;
      }
      for (let i = 0; i < (n.childNodes || []).length; i++) {
        walk(n.childNodes[i]);
      }
    }
    walk(node);
    return buf.join('').replace(/\n{3,}/g, '\n\n').trim();
  }

  const messages = [];

  // サイドバー系のテキスト（除外する）
  const SIDEBAR_LABELS = [
    'Direct messages',
    'Channels',
    'Apps',
    'Threads',
    'DMs',
    'ダイレクトメッセージ',
    'チャンネル',
    'アプリ',
    'スレッド',
    'Search',
    '検索',
  ];

  function isSidebarLike(text) {
    if (!text || text.length < 2) return true;
    const t = text.trim();
    for (let i = 0; i < SIDEBAR_LABELS.length; i++) {
      if (t === SIDEBAR_LABELS[i] || t.indexOf(SIDEBAR_LABELS[i] + '\n') === 0) return true;
    }
    if (t.length < 25 && !/\d{1,2}:\d{2}|AM|PM|昨日|今日|\d+月/.test(t)) return false;
    return false;
  }

  function looksLikeSidebar(el) {
    const t = getText(el);
    if (t.length > 5000) return false;
    const lower = t.toLowerCase();
    if (lower.indexOf('direct messages') >= 0 && t.length < 500) return true;
    if (lower.indexOf('channels') >= 0 && lower.indexOf('reply') < 0 && t.length < 300) return true;
    return false;
  }

  function looksLikeChannelList(text) {
    if (!text || text.length < 100) return false;
    var lower = text.toLowerCase();
    if (lower.indexOf('direct messages') < 0 || lower.indexOf('channels') < 0) return false;
    var lines = text.split(/\n/).filter(function (l) { return l.trim().length > 0; });
    var channelLike = lines.filter(function (l) {
      return /^[a-z0-9_-]+$/.test(l.trim()) || /^[a-z0-9-]+-[a-z0-9-]+$/i.test(l.trim());
    }).length;
    return channelLike > 15 || (lower.indexOf('starred') >= 0 && lower.indexOf('apps') >= 0);
  }

  var root = null;

  // 1) スレッドを開いているときは必ず返信入力がある → そこから親を遡ってスレッドコンテナを特定（クラス名に依存しない）
  var replyCandidates = document.querySelectorAll(
    'textarea, [contenteditable="true"], [data-qa*="composer"], [data-qa*="message_input"]'
  );
  var bestRoot = null;
  var bestLen = 999999;
  for (var i = 0; i < replyCandidates.length; i++) {
    var el = replyCandidates[i];
    var parent = el.parentElement;
    var depth = 0;
    while (parent && depth < 30) {
      var pt = getText(parent);
      if (pt.length > 200 && pt.length < 100000 && !looksLikeChannelList(pt)) {
        if (pt.length < bestLen) {
          bestLen = pt.length;
          bestRoot = parent;
        }
        break;
      }
      parent = parent.parentElement;
      depth++;
    }
  }
  if (bestRoot) root = bestRoot;

  // 2) 従来のセレクタ（右パネル・スレッド用クラス）
  if (!root) {
    var rootCandidates = [
      '.p-workspace__secondary_pane',
      '[class*="secondary_pane"]',
      '.p-thread_view',
      '[class*="ThreadPanel"]',
      '[class*="thread_panel"]',
      '[class*="ThreadPane"]',
      '[class*="thread_pane"]',
      '[data-qa="slack_kit_list"]',
      '[data-qa="virtual-list"]',
      '.c-virtual_list',
      '[class*="MessageList"]',
    ];
    for (var s = 0; s < rootCandidates.length; s++) {
      try {
        var cel = document.querySelector(rootCandidates[s]);
        if (cel && getText(cel).length > 30 && !looksLikeSidebar(cel)) {
          root = cel;
          break;
        }
      } catch (_) {}
    }
  }
  if (!root) {
    var secondary = document.querySelector('.p-workspace__secondary_pane, [class*="secondary_pane"]');
    if (secondary && getText(secondary).length > 50 && !looksLikeChannelList(getText(secondary))) {
      root = secondary;
    }
  }
  if (!root) {
    var workspace = document.querySelector('.p-workspace, [class*="workspace"]');
    if (workspace && workspace.children && workspace.children.length >= 2) {
      var panes = Array.from(workspace.children);
      var rightmost = panes.reduce(function (best, el) {
        var r = el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 0 };
        return r.left > (best.left || -1) ? { left: r.left, el: el } : best;
      }, { left: -1, el: null });
      if (rightmost.el) {
        var candidate = rightmost.el;
        var t = getText(candidate);
        if (t.length > 100 && !looksLikeChannelList(t)) root = candidate;
      }
    }
  }
  if (!root) return [];

  // メッセージブロック候補（Slackのクラス名は変わりやすいので広めに）
  const blockSelectors = [
    '[data-qa="message-container"]',
    '[data-qa="message_content"]',
    '.c-message_kit__message',
    '.c-message_kit__message--thread',
    '[class*="message_kit__message"]',
    '[class*="MessageKitMessage"]',
    '.c-message',
    '[class*="c-message"][class*="message"]',
    '[class*="MessageRow"]',
    '[class*="message_row"]',
    'div[class*="message"][class*="block"]',
    '[class*="MessageBlock"]',
    '[class*="message_block"]',
    '[data-qa*="message"]',
  ];

  let blocks = [];
  for (const sel of blockSelectors) {
    try {
      const list = root.querySelectorAll(sel);
      if (list.length > 0) {
        blocks = Array.from(list);
        break;
      }
    } catch (_) {}
  }

  // アバター＋テキストのパターンで行を推測（サイドバーっぽいブロックは除外）
  if (blocks.length === 0) {
    const all = root.querySelectorAll('[class*="message"], [class*="Message"], [class*="block"], [class*="Block"]');
    blocks = Array.from(all).filter(function (el) {
      const t = getText(el);
      if (looksLikeSidebar(el) || t === 'Direct messages' || t === 'Channels') return false;
      const hasImg = el.querySelector('img');
      const textLen = t.length;
      return (hasImg || textLen > 20) && textLen < 50000;
    });
  }

  blocks = blocks.filter(function (el) {
    const t = getText(el);
    return t !== 'Direct messages' && t !== 'Channels' && !looksLikeSidebar(el);
  });

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const msg = { avatarUrl: '', name: '', timestamp: '', messageLink: '', body: '', reactions: [], edited: false, attachments: [] };

    function isStampOrThumbnail(src) {
      if (!src) return true;
      if (/emoji|emoji-assets|1f[0-9a-f]{3}|2x\.png|google-small|google-medium|apple-large/i.test(src)) return true;
      if (/files\.slack\.com\/files-tmb|files-tmb/i.test(src)) return true;
      return false;
    }
    function isProfileAvatar(src) {
      if (!src || isStampOrThumbnail(src)) return false;
      if (/slack-edge\.com\/[A-Z0-9]+-[A-Z0-9]+-[a-f0-9]+-\d{2,3}(\?|$)/i.test(src)) return true;
      if (/avatars|gravatar|profile|googleusercontent.*photo/i.test(src)) return true;
      if (/slack-edge\.com/i.test(src) && !/emoji/i.test(src)) return true;
      return false;
    }
    var avatarContainers = block.querySelectorAll('[class*="avatar"], [class*="Avatar"], [class*="member_avatar"], [data-qa*="avatar"]');
    for (var ac = 0; ac < avatarContainers.length && !msg.avatarUrl; ac++) {
      var avatarContainer = avatarContainers[ac];
      var avImg = avatarContainer.querySelector('img');
      if (avImg && avImg.src && !isStampOrThumbnail(avImg.src)) {
        msg.avatarUrl = avImg.src;
        break;
      }
      var bg = (avatarContainer.style && avatarContainer.style.backgroundImage) || (window.getComputedStyle && window.getComputedStyle(avatarContainer).backgroundImage) || '';
      var m = bg.match(/url\(["']?([^"')]+)["']?\)/);
      if (m && m[1] && !isStampOrThumbnail(m[1])) msg.avatarUrl = m[1];
    }
    if (!msg.avatarUrl) {
      var imgs = block.querySelectorAll('img');
      var firstNonStamp = null;
      for (var ii = 0; ii < imgs.length; ii++) {
        var img = imgs[ii];
        if (!img.src) continue;
        if (isStampOrThumbnail(img.src)) continue;
        if (isProfileAvatar(img.src)) {
          msg.avatarUrl = img.src;
          break;
        }
        var w = img.width || img.clientWidth || img.naturalWidth || 0;
        var h = img.height || img.clientHeight || img.naturalHeight || 0;
        if (w > 0 && w <= 96 && h <= 96) {
          msg.avatarUrl = img.src;
          break;
        }
        if (!firstNonStamp) firstNonStamp = img.src;
      }
      if (!msg.avatarUrl && firstNonStamp) msg.avatarUrl = firstNonStamp;
    }
    if (!msg.avatarUrl) {
      var firstCol = block.firstElementChild || block.children[0];
      if (firstCol) {
        var fcImg = firstCol.querySelector && firstCol.querySelector('img');
        if (fcImg && fcImg.src && !isStampOrThumbnail(fcImg.src)) msg.avatarUrl = fcImg.src;
        if (!msg.avatarUrl && firstCol.style) {
          var fcbg = firstCol.style.backgroundImage || (window.getComputedStyle && window.getComputedStyle(firstCol).backgroundImage) || '';
          var fcm = fcbg.match(/url\(["']?([^"')]+)["']?\)/);
          if (fcm && fcm[1] && !isStampOrThumbnail(fcm[1])) msg.avatarUrl = fcm[1];
        }
      }
    }
    if (!msg.avatarUrl && block.previousElementSibling) {
      var prevImg = block.previousElementSibling.querySelector && block.previousElementSibling.querySelector('img');
      if (prevImg && prevImg.src && !isStampOrThumbnail(prevImg.src)) msg.avatarUrl = prevImg.src;
    }

    const senderSel = [
      '[data-qa="message_sender"]',
      '[data-qa="message-sender"]',
      '.c-message__sender',
      '.c-message_kit__sender',
      '[class*="message_sender"]',
      '[class*="Sender"]',
      'a[href*="/team/"]',
      'strong',
      'b',
    ];
    for (const sel of senderSel) {
      const el = block.querySelector(sel);
      if (el && getText(el).length > 0 && getText(el).length < 100) {
        msg.name = getText(el);
        break;
      }
    }

    const timeEl = block.querySelector('time[datetime]');
    if (timeEl) {
      msg.timestamp = timeEl.getAttribute('datetime') || getText(timeEl);
      var timeLink = timeEl.closest ? timeEl.closest('a[href*="slack.com"]') : (timeEl.parentElement && timeEl.parentElement.tagName === 'A' ? timeEl.parentElement : null);
      if (timeLink && timeLink.href) msg.messageLink = timeLink.href;
    }
    if (!msg.timestamp) {
      const ts = block.querySelector('[class*="timestamp"], [data-qa*="timestamp"]');
      if (ts) {
        msg.timestamp = getText(ts);
        var alink = ts.closest ? ts.closest('a[href*="slack.com"]') : (ts.parentElement && ts.parentElement.tagName === 'A' ? ts.parentElement : null);
        if (alink && alink.href) msg.messageLink = alink.href;
      }
    }

    var editedEl = block.querySelector('[class*="edited"], [data-qa*="edited"]');
    if (editedEl || /\(edited\)|edited/i.test(getText(block))) msg.edited = true;

    var reactionBlocks = block.querySelectorAll('[class*="reaction"], [class*="Reaction"], [data-qa*="reaction"], [class*="emoji_reaction"]');
    for (var r = 0; r < reactionBlocks.length; r++) {
      var rb = reactionBlocks[r];
      var rimgs = rb.querySelectorAll('img');
      var rcount = getText(rb).replace(/\D/g, '') || '1';
      if (rimgs.length > 0 && rimgs[0].src) {
        msg.reactions.push({ url: rimgs[0].src, count: rcount });
      }
    }
    if (msg.reactions.length === 0) {
      var anyEmoji = block.querySelectorAll('[class*="reaction"] img, [class*="emoji"] img');
      for (var e = 0; e < anyEmoji.length; e++) {
        if (anyEmoji[e].src && /emoji|slack-edge\.com.*emoji/i.test(anyEmoji[e].src)) {
          var parent = anyEmoji[e].closest ? anyEmoji[e].closest('[class*="reaction"], [class*="Reaction"], button, [role="button"]') : anyEmoji[e].parentElement;
          var cnt = parent ? getText(parent).replace(/\D/g, '') || '1' : '1';
          msg.reactions.push({ url: anyEmoji[e].src, count: cnt });
        }
      }
    }

    var fileLinks = block.querySelectorAll('a[href*="files.slack.com"], a[href*="slack.com/files"]');
    var seenUrls = {};
    for (var f = 0; f < fileLinks.length; f++) {
      var fl = fileLinks[f];
      var href = (fl.href || '').split('?')[0];
      if (!href || seenUrls[href]) continue;
      seenUrls[href] = true;
      var thumb = fl.querySelector('img');
      msg.attachments.push({ url: fl.href || href, thumbUrl: thumb && thumb.src ? thumb.src : '', name: getText(fl).trim() || 'file' });
    }

    const bodySels = [
      '[data-qa="message_content"]',
      '.c-message__body',
      '.c-message_kit__body',
      '.c-message_kit__blocks',
      '[class*="message_body"]',
      '[class*="message_content"]',
      '[class*="MessageBody"]',
      '.p-block_kit_renderer',
      '[class*="block_kit"]',
    ];
    let bodyEl = null;
    for (const sel of bodySels) {
      bodyEl = block.querySelector(sel);
      if (bodyEl) break;
    }
    if (bodyEl) {
      msg.body = toMarkdown(bodyEl) || getText(bodyEl);
    }
    if (!msg.body) {
      const skip = block.querySelector('[class*="sender"], [class*="timestamp"], time, img');
      function findBody(parent) {
        const children = parent.children || [];
        for (let j = 0; j < children.length; j++) {
          const c = children[j];
          if (skip && (skip === c || skip.contains(c))) continue;
          const t = getText(c);
          if (t.length > 2 && t !== msg.name && t !== msg.timestamp) {
            msg.body = toMarkdown(c) || t;
            return true;
          }
          if (findBody(c)) return true;
        }
        return false;
      }
      findBody(block);
    }

    if (!msg.name && !msg.body && !msg.timestamp) continue;
    if (isSidebarLike(msg.body) || isSidebarLike(msg.name)) continue;
    if (msg.body === 'Direct messages' || msg.body === 'Channels' || msg.body === 'Threads') continue;
    if (msg.name === 'Unknown' && msg.body && msg.body.length < 50 && !/\d|@|http/.test(msg.body)) continue;
    messages.push(msg);
  }

  // 1件も取れない場合のみ: ルートのテキストを1ブロックとして返す（チャンネル一覧は絶対に返さない）
  if (messages.length === 0) {
    var fullText = (root.innerText || root.textContent || '').trim();
    if (fullText.length > 30 && !looksLikeChannelList(fullText)) {
      messages.push({
        avatarUrl: '',
        name: 'Thread',
        timestamp: '',
        messageLink: '',
        body: fullText,
        reactions: [],
        edited: false,
        attachments: [],
      });
    }
  }

  return messages;
}
