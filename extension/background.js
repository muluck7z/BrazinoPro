// ─── Brazino Merged Background Service Worker (API Version) ───
const API_BASE = "https://brazinopro-api.vercel.app/api"; // O usuário deve substituir pela URL real do Vercel após o deploy

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.remove(['proxyEnabled', 'proxyConfig']);
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'brazinoGlobalInbox') {
    await checkGlobalInbox();
  } else if (alarm.name.startsWith('brazinoAccInbox_')) {
    await checkAccountInbox(alarm.name.slice('brazinoAccInbox_'.length));
  }
});

async function checkGlobalInbox() {
  const data = await chrome.storage.local.get(['tempToken', 'tempLastMsgId', 'tempVerifyDone']);
  if (!data.tempToken) { chrome.alarms.clear('brazinoGlobalInbox'); return; }
  
  try {
    const res = await fetch(`${API_BASE}/mail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'check', token: data.tempToken })
    }).then(r => r.json());

    if (!res.latestId || res.latestId === data.tempLastMsgId) return;

    const full = (res.text || '') + (res.html ? res.html.join('') : '');
    const vm = full.match(/https?:\/\/(www\.)?roblox\.com\/[^\s"'>]+verify[^\s"'>]*/i);
    const rm = full.match(/https?:\/\/(www\.)?roblox\.com\/[^\s"'>]+revert[^\s"'>]*/i);
    const cm = (res.text || '').match(/\b\d{6}\b/);

    if (vm && !data.tempVerifyDone) {
      const link = vm[0].replace(/&amp;/g, '&');
      await chrome.storage.local.set({ tempLastMsgId: res.latestId, tempVerifyDone: true });
      chrome.tabs.create({ url: link });
    } else if (rm) {
      await chrome.storage.local.set({ tempLastMsgId: res.latestId });
    } else if (cm) {
      const code = cm[0];
      await chrome.storage.local.set({ lastTempCode: code, lastTempCodeTime: Date.now(), tempLastMsgId: res.latestId });
      chrome.tabs.query({ url: '*://*.roblox.com/*' }, (tabs) => {
        tabs.forEach(t => chrome.tabs.sendMessage(t.id, { action: 'codeCaptured', code }).catch(() => {}));
      });
    }
  } catch (e) { console.error(e); }
}

async function checkAccountInbox(uid) {
  const data = await chrome.storage.local.get(['brazinoAccounts']);
  const accs = data.brazinoAccounts || [];
  const acc = accs.find(a => String(a.userId) === uid);
  if (!acc?.tempToken) { chrome.alarms.clear(`brazinoAccInbox_${uid}`); return; }

  try {
    const res = await fetch(`${API_BASE}/mail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'check', token: acc.tempToken })
    }).then(r => r.json());

    if (!res.latestId || res.latestId === acc.tempLastMsgId) return;

    const idx = accs.findIndex(a => String(a.userId) === uid);
    const full = (res.text || '') + (res.html ? res.html.join('') : '');
    const vm = full.match(/https?:\/\/(www\.)?roblox\.com\/[^\s"'>]+verify[^\s"'>]*/i);
    const cm = (res.text || '').match(/\b\d{6}\b/);

    if (vm && !acc.tempVerifyDone) {
      accs[idx].tempLastMsgId = res.latestId;
      accs[idx].tempVerifyDone = true;
      await chrome.storage.local.set({ brazinoAccounts: accs });
      chrome.tabs.create({ url: vm[0].replace(/&amp;/g, '&') });
    } else if (cm) {
      accs[idx].tempLastMsgId = res.latestId;
      await chrome.storage.local.set({ brazinoAccounts: accs, lastTempCode: cm[0], lastTempCodeTime: Date.now() });
    }
  } catch (e) { console.error(e); }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "login") {
    fetch(`${API_BASE}/roblox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'auth_details', cookie: request.cookie })
    })
    .then(r => r.json())
    .then(user => {
      chrome.storage.local.set({ lastLoggedUserId: String(user.id) });
      sendResponse({ success: true, user });
    })
    .catch(e => sendResponse({ success: false, error: e.message }));
    return true;
  }

  if (request.action === 'searchUser') {
    fetch(`${API_BASE}/roblox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'search', username: request.username })
    })
    .then(r => r.json())
    .then(user => sendResponse({ success: true, user }))
    .catch(e => sendResponse({ success: false, error: e.message }));
    return true;
  }

  if (request.action === 'generateTempEmail') {
    fetch(`${API_BASE}/mail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'generate' })
    })
    .then(r => r.json())
    .then(data => {
      chrome.storage.local.set({ tempToken: data.token, email: data.address, tempVerifyDone: false, tempLastMsgId: null });
      chrome.alarms.create('brazinoGlobalInbox', { periodInMinutes: 1 });
      sendResponse({ success: true, email: data.address });
    })
    .catch(e => sendResponse({ success: false, error: e.message }));
    return true;
  }

  if (request.action === "getTotp") {
    fetch(`${API_BASE}/totp?secret=${request.secret}`)
      .then(r => r.json())
      .then(data => sendResponse({ token: data.token }))
      .catch(e => sendResponse({ error: e.message }));
    return true;
  }
  
  if (request.action === "closeTab" && sender.tab?.id) {
    setTimeout(() => chrome.tabs.remove(sender.tab.id), 2000);
  }
  
  if (request.action === "getCookie") {
    chrome.cookies.get({ url: 'https://www.roblox.com', name: '.ROBLOSECURITY' }, (cookie) => {
      sendResponse({ cookie: cookie ? cookie.value : null });
    });
    return true;
  }
});
