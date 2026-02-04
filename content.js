/**
 * Slackのスレッドパネルからメッセージを取得する。
 * SlackのDOMはバージョンで変わるため、複数のセレクタを試す。
 */

function getTextContent(el) {
  if (!el) return '';
  return el.textContent || el.innerText || '';
}

function getMarkdownFromNode(node) {
  if (!node) return '';
  const buf = [];
  const walk = (n) => {
    if (n.nodeType === Node.TEXT_NODE) {
      buf.push(n.textContent || '');
      return;
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return;
    const tag = n.tagName.toLowerCase();
    const text = getTextContent(n);
    if (tag === 'a' && n.href) {
      buf.push(`[${text.trim() || n.href}](${n.href})`);
      return;
    }
    if (tag === 'br') {
      buf.push('\n');
      return;
    }
    if (tag === 'code' && !n.querySelector('code')) {
      buf.push('`' + text.replace(/`/g, '') + '`');
      return;
    }
    if (tag === 'pre') {
      buf.push('\n```\n' + text + '\n```\n');
      return;
    }
    if (tag === 'b' || tag === 'strong') {
      buf.push('**' + text + '**');
      return;
    }
    if (tag === 'i' || tag === 'em') {
      buf.push('*' + text + '*');
      return;
    }
    if (tag === 'blockquote') {
      buf.push('\n> ' + text.split('\n').join('\n> ') + '\n');
      return;
    }
    for (let i = 0; i < n.childNodes.length; i++) {
      walk(n.childNodes[i]);
    }
  };
  walk(node);
  return buf.join('').replace(/\n{3,}/g, '\n\n').trim();
}

function extractMessages() {
  const messages = [];

  // スレッド内のメッセージを探す。複数のパターンを試す。
  const threadSelectors = [
    '[data-qa="virtual-list"]',
    '[data-qa="slack_kit_list"]',
    '.c-virtual_list',
    '[class*="ThreadPanel"]',
    '[class*="thread_panel"]',
    '.p-thread_view',
    '[class*="MessageList"]',
    'main',
  ];

  let threadRoot = document;
  for (const sel of threadSelectors) {
    const el = document.querySelector(sel);
    if (el && el.querySelector('[class*="message"], [data-qa*="message"], [class*="Message"]')) {
      threadRoot = el;
      break;
    }
  }

  // メッセージ行の候補（Slackは1メッセージが1ブロック）
  const messageBlockSelectors = [
    '[data-qa="message-container"]',
    '[data-qa="message_content"]',
    '.c-message_kit__message',
    '.c-message_kit__message--thread',
    '[class*="message_kit__message"]',
    '[class*="MessageKitMessage"]',
    'div[class*="message"][class*="row"]',
    '.c-message',
  ];

  let messageBlocks = [];
  for (const sel of messageBlockSelectors) {
    const nodes = threadRoot.querySelectorAll(sel);
    if (nodes.length > 0) {
      messageBlocks = Array.from(nodes);
      break;
    }
  }

  // 上記で取れない場合は、アバター＋テキストのパターンで行を推測
  if (messageBlocks.length === 0) {
    const allRows = threadRoot.querySelectorAll('[class*="message"], [class*="Message"], [data-qa*="message"]');
    messageBlocks = Array.from(allRows).filter((el) => {
      const hasAvatar = el.querySelector('img[class*="avatar"], img[src*="avatar"], [class*="Avatar"]');
      const hasText = el.textContent && el.textContent.trim().length > 2;
      return hasAvatar || hasText;
    });
  }

  for (const block of messageBlocks) {
    const msg = { avatarUrl: '', name: '', timestamp: '', body: '' };

    // アバター
    const avatarImg = block.querySelector('img[class*="avatar"], img[src*="avatar"], img[src*="gravatar"], .c-avatar__img');
    if (avatarImg && avatarImg.src) {
      msg.avatarUrl = avatarImg.src;
    }
    if (!msg.avatarUrl) {
      const anyImg = block.querySelector('img[width][height]');
      if (anyImg && anyImg.src && /avatar|gravatar|profile/i.test(anyImg.src)) {
        msg.avatarUrl = anyImg.src;
      }
    }

    // 送信者名（data-qa や class で送信者を表す要素）
    const senderEl = block.querySelector('[data-qa="message_sender"], [data-qa="message-sender"], .c-message__sender, .c-message_kit__sender, [class*="message_sender"], [class*="Sender"]');
    if (senderEl) {
      msg.name = getTextContent(senderEl).trim();
    }
    if (!msg.name) {
      const link = block.querySelector('a[href*="/team/"], a[class*="sender"], .c-message_kit__sender a');
      if (link) msg.name = getTextContent(link).trim();
    }
    if (!msg.name) {
      const firstBold = block.querySelector('.c-message__sender, strong, b');
      if (firstBold) msg.name = getTextContent(firstBold).trim();
    }

    // タイムスタンプ
    const timeEl = block.querySelector('time[datetime]');
    if (timeEl) {
      msg.timestamp = timeEl.getAttribute('datetime') || getTextContent(timeEl).trim();
    }
    if (!msg.timestamp) {
      const tsEl = block.querySelector('[class*="timestamp"], [data-qa*="timestamp"], .c-timestamp');
      if (tsEl) msg.timestamp = getTextContent(tsEl).trim();
    }

    // 本文
    const bodySelectors = [
      '[data-qa="message_content"]',
      '.c-message__body',
      '.c-message_kit__body',
      '.c-message_kit__blocks',
      '[class*="message_body"]',
      '[class*="message_content"]',
      '[class*="MessageBody"]',
      '.p-block_kit_renderer',
    ];
    let bodyEl = null;
    for (const sel of bodySelectors) {
      bodyEl = block.querySelector(sel);
      if (bodyEl) break;
    }
    if (bodyEl) {
      msg.body = getMarkdownFromNode(bodyEl);
      if (!msg.body) msg.body = getTextContent(bodyEl).trim();
    }
    if (!msg.body) {
      // 送信者・時刻の次にあるテキストブロックを本文とみなす
      const skip = block.querySelector('[class*="sender"], [class*="timestamp"], time, .c-message_kit__sender');
      const walkForBody = (parent) => {
        for (const child of parent.children) {
          if (skip && (skip === child || skip.contains(child))) continue;
          const t = getTextContent(child).trim();
          if (t.length > 0 && t !== msg.name && t !== msg.timestamp) {
            msg.body = getMarkdownFromNode(child) || t;
            return true;
          }
          if (walkForBody(child)) return true;
        }
        return false;
      };
      walkForBody(block);
    }

    if (msg.name || msg.body || msg.timestamp) {
      messages.push(msg);
    }
  }

  // 1件も取れない場合: スレッドパネル全体のテキストを1ブロックとして返す
  if (messages.length === 0) {
    const panel = document.querySelector('[class*="thread"], [class*="Thread"], [data-qa*="thread"], .p-thread_view, main');
    if (panel) {
      const fullText = (panel.innerText || panel.textContent || '').trim();
      if (fullText.length > 50) {
        messages.push({
          avatarUrl: '',
          name: 'Thread',
          timestamp: '',
          body: fullText,
        });
      }
    }
  }

  return messages;
}

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.action === 'getThreadContent') {
    try {
      const messages = extractMessages();
      sendResponse({ ok: true, messages });
    } catch (err) {
      sendResponse({ ok: false, error: err.message });
    }
  }
  return true;
});
