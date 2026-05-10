// ══════════════════════════════════════════════════════════
//  BRAZINO v5.0 — Popup Script
// ══════════════════════════════════════════════════════════

document.addEventListener('DOMContentLoaded', async function () {

    // ── Navegação ──
    document.querySelectorAll('.nav-btn').forEach(btn =>
        btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab'))));

    function switchTab(tabName) {
        document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
        document.getElementById(tabName + 'Tab').classList.add('active');
        document.querySelector(`[data-tab="${tabName}"]`).classList.add('active');
        if (tabName === 'contas') { renderAccounts(); checkAndShowAlerts(); }
        if (tabName !== 'login') {
            document.getElementById('profileView').style.display = 'none';
            document.getElementById('loginCard').style.display = 'block';
        }
    }

    // ── Utilitários ──
    function showAlert(message, type, alertId) {
        const el = document.getElementById(alertId);
        if (!el) return;
        const icon = type === 'success' ? 'check-circle' : type === 'error' ? 'exclamation-circle' : 'info-circle';
        el.innerHTML = `<div class="alert alert-${type}"><div class="alert-main"><i class="fas fa-${icon}"></i> ${message}</div></div>`;
    }
    function showStatus(msg, type) {
        const el = document.getElementById('status-msg');
        el.className = type === 'success' ? 'msg-success' : 'msg-error';
        el.textContent = msg;
        el.style.display = 'block';
        setTimeout(() => { el.style.display = 'none'; }, 2500);
    }
    function copyText(text) {
        if (!text) return;
        navigator.clipboard.writeText(String(text)).catch(() => {
            const ta = document.createElement('textarea');
            ta.value = String(text); document.body.appendChild(ta);
            ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
        });
    }
    function escapeHtml(s) {
        return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }
    function isValidTotpSecret(s) {
        return typeof s === 'string' && s.length >= 8 && s.length <= 64 && /^[A-Z2-7=]+$/i.test(s.replace(/\s/g,''));
    }

    // ── Limpeza de storage legado (cookie guardado por engano na chave TOTP) ──
    async function cleanupLegacyStorage() {
        const data = await chrome.storage.local.get(['robloxSecret','brazinoTotpSecret']);
        const toRemove = [];
        if (data.robloxSecret && isValidTotpSecret(data.robloxSecret) && !data.brazinoTotpSecret)
            await chrome.storage.local.set({ brazinoTotpSecret: data.robloxSecret });
        if (data.robloxSecret) toRemove.push('robloxSecret');
        if (data.brazinoTotpSecret && !isValidTotpSecret(data.brazinoTotpSecret)) toRemove.push('brazinoTotpSecret');
        if (toRemove.length) await chrome.storage.local.remove(toRemove);
    }

    await cleanupLegacyStorage();

    // ── Remove alertas falsos salvos (strings que não são TOTP válido) ──
    async function cleanupFalseAlerts() {
        const d = await chrome.storage.local.get(['brazinoAlerts']);
        const alerts = d.brazinoAlerts || [];
        const clean = alerts.filter(a => {
            if (a.type !== 'newAuthKey') return true;
            const s = (a.secret || '').replace(/\s/g,'').toUpperCase();
            if (![16,24,32].includes(s.length)) return false;
            if (!/^[A-Z2-7]+$/.test(s)) return false;
            const digits = (s.match(/[2-7]/g)||[]).length;
            return digits >= 2 && digits / s.length >= 0.10;
        });
        if (clean.length !== alerts.length)
            await chrome.storage.local.set({ brazinoAlerts: clean });
    }
    await cleanupFalseAlerts();

    // ══════════════════════════════
    //  CONTAS — armazenamento
    // ══════════════════════════════
    let savedAccounts = [];
    let contasTotpIntervals  = {};
    let accountInboxIntervals = {};
    let editingUserId  = null;
    let deletingUserId = null;
    const accountDataMap = new Map();

    async function loadAccounts() {
        const d = await chrome.storage.local.get(['brazinoAccounts']);
        savedAccounts = d.brazinoAccounts || [];
        accountDataMap.clear();
        savedAccounts.forEach(a => accountDataMap.set(String(a.userId), a));
        return savedAccounts;
    }
    async function persistAccounts() {
        await chrome.storage.local.set({ brazinoAccounts: savedAccounts });
        accountDataMap.clear();
        savedAccounts.forEach(a => accountDataMap.set(String(a.userId), a));
    }
    function findAccount(uid) { return savedAccounts.find(a => String(a.userId) === String(uid)); }

    async function upsertAccount(fields) {
        await loadAccounts();
        const uid = String(fields.userId);
        const clean = {};
        Object.entries(fields).forEach(([k,v]) => { if (v !== undefined && v !== null && v !== '') clean[k] = v; });
        clean.userId = uid;
        const idx = savedAccounts.findIndex(a => String(a.userId) === uid);
        if (idx >= 0) savedAccounts[idx] = { ...savedAccounts[idx], ...clean, updatedAt: Date.now() };
        else savedAccounts.push({ ...clean, createdAt: Date.now(), updatedAt: Date.now() });
        await persistAccounts();
    }
    async function deleteAccount(uid) {
        await loadAccounts();
        savedAccounts = savedAccounts.filter(a => String(a.userId) !== String(uid));
        await persistAccounts();
    }
    async function getCurrentLoggedUserId() {
        try {
            const r = await fetch('https://users.roblox.com/v1/users/authenticated', { credentials: 'include' });
            if (!r.ok) return null;
            const d = await r.json();
            return d.id ? String(d.id) : null;
        } catch { return null; }
    }

    // ── Delegação global de cópia ──
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-copy-uid][data-copy-field]');
        if (!btn) return;
        e.stopPropagation();
        const uid   = btn.dataset.copyUid;
        const field = btn.dataset.copyField;
        if (field === 'totp') {
            const el = document.getElementById(`totp-code-${uid}`);
            if (el) { copyText(el.textContent); showStatus('Código copiado!', 'success'); }
            return;
        }
        if (field === 'tempEmail') {
            const acc = accountDataMap.get(uid);
            if (acc?.tempEmail) { copyText(acc.tempEmail); showStatus('E-mail copiado!', 'success'); }
            return;
        }
        const acc = accountDataMap.get(uid);
        if (acc?.[field]) { copyText(acc[field]); showStatus('Copiado!', 'success'); }
    });

    // ══════════════════════════════
    //  ALERTAS de Auth Key
    // ══════════════════════════════
    document.getElementById('clearAlertsBtn').addEventListener('click', async () => {
        await chrome.storage.local.set({ brazinoAlerts: [] });
        checkAndShowAlerts();
        showStatus('Alertas limpos.', 'success');
    });

    async function checkAndShowAlerts() {
        const area = document.getElementById('contasAlertArea');
        if (!area) return;
        const d = await chrome.storage.local.get(['brazinoAlerts']);
        const alerts = d.brazinoAlerts || [];
        const clearBtn = document.getElementById('clearAlertsBtn');
        if (clearBtn) clearBtn.style.display = alerts.length ? 'inline-flex' : 'none';
        if (!alerts.length) { area.innerHTML = ''; return; }
        area.innerHTML = '';
        alerts.forEach((alert, idx) => {
            const div = document.createElement('div');
            if (alert.type === 'authRemoved') {
                div.className = 'auth-alert-banner danger';
                div.innerHTML = `
                    <i class="fas fa-exclamation-triangle"></i>
                    <div class="auth-alert-body">
                        <strong>Autenticador Removido</strong>
                        <span>A chave 2FA da conta <b>${escapeHtml(alert.username || alert.userId)}</b> foi removida do Roblox. Auth Key limpa dos dados salvos.</span>
                        <div class="auth-alert-actions">
                            <button class="auth-alert-dismiss" data-dismiss="${idx}"><i class="fas fa-times"></i> Fechar</button>
                        </div>
                    </div>`;
            } else if (alert.type === 'newAuthKey') {
                div.className = 'auth-alert-banner';
                div.innerHTML = `
                    <i class="fas fa-shield-alt"></i>
                    <div class="auth-alert-body">
                        <strong>Nova Chave Autenticador Detectada</strong>
                        <span>Conta <b>${escapeHtml(alert.username || alert.userId)}</b> — nova chave: <code style="font-size:10px;color:var(--primary);">${escapeHtml(alert.secret)}</code></span>
                        <div class="auth-alert-actions">
                            <button class="auth-alert-accept" data-accept="${idx}" data-uid="${alert.userId}" data-secret="${escapeHtml(alert.secret)}">
                                <i class="fas fa-save"></i> Salvar nova chave
                            </button>
                            <button class="auth-alert-dismiss" data-dismiss="${idx}"><i class="fas fa-times"></i> Ignorar</button>
                        </div>
                    </div>`;
            }
            area.appendChild(div);
        });

        area.querySelectorAll('[data-accept]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const idx  = parseInt(btn.dataset.accept);
                const uid  = btn.dataset.uid;
                const secret = btn.dataset.secret;
                await upsertAccount({ userId: uid, authKey: secret });
                await chrome.storage.local.set({ brazinoTotpSecret: secret });
                await dismissAlert(idx);
                showStatus('Nova chave salva!', 'success');
                renderAccounts();
            });
        });
        area.querySelectorAll('[data-dismiss]').forEach(btn => {
            btn.addEventListener('click', async () => { await dismissAlert(parseInt(btn.dataset.dismiss)); });
        });
    }

    async function dismissAlert(idx) {
        const d = await chrome.storage.local.get(['brazinoAlerts']);
        const alerts = d.brazinoAlerts || [];
        alerts.splice(idx, 1);
        await chrome.storage.local.set({ brazinoAlerts: alerts });
        checkAndShowAlerts();
    }

    // ══════════════════════════════
    //  TAB: LOGIN
    // ══════════════════════════════
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const cookie = document.getElementById('cookie').value.trim();
        if (!cookie) return;
        showAlert('Iniciando sessão...', 'info', 'login-alert');
        chrome.runtime.sendMessage({ action: 'login', cookie }, async (res) => {
            if (res?.success) {
                showAlert('Sucesso! Redirecionando...', 'success', 'login-alert');
                const user = res.user;
                await upsertAccount({
                    userId: String(user.id),
                    username: user.name,
                    displayName: user.displayName,
                    cookie: cookie
                });
                setTimeout(() => showProfile(user), 1000);
            } else {
                showAlert('Erro: ' + (res?.error || 'Cookie inválido'), 'error', 'login-alert');
            }
        });
    });

    function showProfile(user) {
        document.getElementById('loginCard').style.display = 'none';
        document.getElementById('profileView').style.display = 'block';
        document.getElementById('userAvatar').src = user.avatar || 'https://www.roblox.com/headshot-thumbnail/image?userId=1&width=420&height=420&format=png';
        document.getElementById('userName').textContent = user.displayName || user.name;
        document.getElementById('userId').textContent = user.id;
        document.getElementById('userRobux').textContent = user.robux || 0;
        document.getElementById('userCreated').textContent = user.created ? new Date(user.created).toLocaleDateString('pt-BR') : '-';
        const days = user.created ? Math.floor((Date.now() - new Date(user.created)) / 86400000) : 0;
        document.getElementById('daysSince').textContent = days;
    }

    document.getElementById('backBtn').addEventListener('click', () => {
        document.getElementById('profileView').style.display = 'none';
        document.getElementById('loginCard').style.display = 'block';
    });

    // ══════════════════════════════
    //  TAB: ACCESS
    // ══════════════════════════════
    document.getElementById('getCookieBtn').addEventListener('click', () => {
        chrome.runtime.sendMessage({ action: 'getCookie' }, (res) => {
            const input = document.getElementById('accessCookie');
            if (res?.cookie) {
                input.value = res.cookie;
                input.type = 'text';
                copyText(res.cookie);
                showStatus('Cookie copiado!', 'success');
            } else {
                showAlert('Nenhum cookie encontrado. Faça login no Roblox.', 'error', 'access-alert');
            }
        });
    });

    // ══════════════════════════════
    //  TAB: FRIENDS
    // ══════════════════════════════
    document.getElementById('friendsForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const cookie = document.getElementById('friendsCookie').value.trim();
        if (!cookie) return;
        showAlert('Iniciando limpeza...', 'info', 'friends-alert');
        chrome.runtime.sendMessage({ action: 'clearFriends', cookie }, (res) => {
            if (res?.success) showAlert('Limpeza concluída!', 'success', 'friends-alert');
            else showAlert('Erro: ' + (res?.error || 'Falha'), 'error', 'friends-alert');
        });
    });

    // ══════════════════════════════
    //  TAB: SEARCH
    // ══════════════════════════════
    document.getElementById('searchForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const username = document.getElementById('searchUsernameInput').value.trim();
        if (!username) return;
        showAlert('Buscando...', 'info', 'search-alert');
        chrome.runtime.sendMessage({ action: 'searchUser', username }, (res) => {
            if (res?.success) {
                document.getElementById('search-alert').innerHTML = '';
                showSearchResult(res.user);
            } else {
                showAlert('Usuário não encontrado.', 'error', 'search-alert');
            }
        });
    });

    function showSearchResult(user) {
        document.getElementById('searchFormContainer').style.display = 'none';
        document.getElementById('searchResult').style.display = 'block';
        document.getElementById('searchAvatar').src = user.avatar;
        document.getElementById('searchDisplayName').textContent = user.displayName;
        document.getElementById('searchUsername').textContent = '@' + user.name;
        document.getElementById('resId').textContent = user.id;
        document.getElementById('resCreated').textContent = new Date(user.created).toLocaleDateString('pt-BR');
        document.getElementById('resFollowers').textContent = user.followersCount || 0;
        document.getElementById('resFriends').textContent = user.friendsCount || 0;
        document.getElementById('resDescription').textContent = user.description || 'Sem descrição.';
    }

    document.getElementById('searchBackBtn').addEventListener('click', () => {
        document.getElementById('searchResult').style.display = 'none';
        document.getElementById('searchFormContainer').style.display = 'block';
    });

    document.getElementById('downloadPdfBtn').addEventListener('click', () => {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        const name = document.getElementById('searchDisplayName').textContent;
        const user = document.getElementById('searchUsername').textContent;
        const id = document.getElementById('resId').textContent;
        doc.setFontSize(22); doc.text('Relatório de Usuário - Brazino', 20, 20);
        doc.setFontSize(16); doc.text(`Nome: ${name} (${user})`, 20, 40);
        doc.text(`ID: ${id}`, 20, 50);
        doc.text(`Criada em: ${document.getElementById('resCreated').textContent}`, 20, 60);
        doc.save(`brazino_search_${id}.pdf`);
    });

    // ══════════════════════════════
    //  TAB: AUTH
    // ══════════════════════════════
    const authSecretInput = document.getElementById('auth-secret');
    const authSaveBtn = document.getElementById('auth-save');
    const currentCodeEl = document.getElementById('current-code');
    const timerBar = document.getElementById('timer-bar');
    const timerText = document.getElementById('timer-text');
    const displaySecret = document.getElementById('display-secret');

    chrome.storage.local.get(['brazinoTotpSecret', 'authEmail', 'authCurrentPass', 'authNewPass'], (data) => {
        if (data.brazinoTotpSecret) {
            authSecretInput.value = data.brazinoTotpSecret;
            displaySecret.textContent = data.brazinoTotpSecret;
            document.getElementById('code-container').style.display = 'block';
            startTotpTimer();
        }
        if (data.authEmail) document.getElementById('auth-email').value = data.authEmail;
        if (data.authCurrentPass) document.getElementById('auth-current-pass').value = data.authCurrentPass;
        if (data.authNewPass) document.getElementById('auth-new-pass').value = data.authNewPass;
    });

    authSaveBtn.addEventListener('click', async () => {
        const secret = authSecretInput.value.trim().replace(/\s/g, '').toUpperCase();
        const email = document.getElementById('auth-email').value.trim();
        const currPass = document.getElementById('auth-current-pass').value.trim();
        const newPass = document.getElementById('auth-new-pass').value.trim();

        if (secret && !isValidTotpSecret(secret)) {
            showAlert('Chave TOTP inválida!', 'error', 'auth-alert');
            return;
        }

        const toSave = { authEmail: email, authCurrentPass: currPass, authNewPass: newPass };
        if (secret) toSave.brazinoTotpSecret = secret;

        await chrome.storage.local.set(toSave);
        if (secret) {
            displaySecret.textContent = secret;
            document.getElementById('code-container').style.display = 'block';
            startTotpTimer();
        }
        showStatus('Configurações salvas!', 'success');
    });

    displaySecret.addEventListener('click', () => {
        copyText(displaySecret.textContent);
        showStatus('Chave copiada!', 'success');
    });

    document.getElementById('auth-clear-all').addEventListener('click', async () => {
        await chrome.storage.local.remove(['brazinoTotpSecret', 'authEmail', 'authCurrentPass', 'authNewPass']);
        authSecretInput.value = '';
        document.getElementById('auth-email').value = '';
        document.getElementById('auth-current-pass').value = '';
        document.getElementById('auth-new-pass').value = '';
        document.getElementById('code-container').style.display = 'none';
        showStatus('Dados limpos.', 'success');
    });

    function startTotpTimer() {
        if (window.totpInterval) clearInterval(window.totpInterval);
        const update = async () => {
            const secret = authSecretInput.value.trim().replace(/\s/g, '').toUpperCase();
            if (!secret) return;
            const code = await TOTP.generate(secret);
            currentCodeEl.textContent = code || '------';
            const epoch = Math.round(Date.now() / 1000);
            const timeLeft = 30 - (epoch % 30);
            timerBar.style.width = (timeLeft / 30 * 100) + '%';
            timerText.textContent = `Expira em ${timeLeft}s`;
        };
        update();
        window.totpInterval = setInterval(update, 1000);
    }

    // ── E-mail Temporário ──
    document.getElementById('gen-temp-email').addEventListener('click', () => {
        showAlert('Gerando...', 'info', 'auth-alert');
        chrome.runtime.sendMessage({ action: 'generateTempEmail' }, (res) => {
            if (res?.success) {
                document.getElementById('temp-email-addr').textContent = res.email;
                document.getElementById('auth-alert').innerHTML = '';
                showStatus('E-mail gerado!', 'success');
            } else {
                showAlert('Erro ao gerar e-mail.', 'error', 'auth-alert');
            }
        });
    });

    // ══════════════════════════════
    //  TAB: ROBUX
    // ══════════════════════════════
    chrome.storage.local.get(['robuxData'],(data)=>{
        if(data.robuxData){
            document.getElementById('robux-cookie').value =data.robuxData.cookie||'';
            document.getElementById('robux-value').value  =data.robuxData.value||'';
            const rawGameId = String(data.robuxData.gameId||'').trim();
            const rawPassId = String(data.robuxData.passId||'').trim();
            document.getElementById('robux-game-id').value = /^\d+$/.test(rawGameId) ? rawGameId : '';
            document.getElementById('robux-pass-id').value = /^\d+$/.test(rawPassId) ? rawPassId : '';
        }
    });
    document.getElementById('btn-update-robux').addEventListener('click',async()=>{
        const rawGameId = document.getElementById('robux-game-id').value.trim();
        const rawPassId = document.getElementById('robux-pass-id').value.trim();
        const rb={cookie:document.getElementById('robux-cookie').value.trim(),value:document.getElementById('robux-value').value.trim(),gameId:rawGameId.replace(/\D/g,''),passId:rawPassId.replace(/\D/g,'')};
        if(!rb.cookie||!rb.value||!rb.gameId||!rb.passId){showAlert('Preencha todos os campos!','error','robux-alert');return;}
        await chrome.storage.local.set({robuxData:rb});
        showAlert('Iniciando automação...','info','robux-alert');
        chrome.runtime.sendMessage({action:'updateGamePass',data:rb},(res)=>{
            if(res?.success)showAlert('Automação concluída!','success','robux-alert');
            else showAlert('Erro: '+(res?.error||'Falha'),'error','robux-alert');
        });
    });

    // ══════════════════════════════
    //  CONTAS — renderização
    // ══════════════════════════════
    async function renderAccounts() {
        const list = document.getElementById('accountList');
        const empty = document.getElementById('contasEmpty');
        await loadAccounts();
        if (!savedAccounts.length) { list.style.display = 'none'; empty.style.display = 'block'; return; }
        empty.style.display = 'none'; list.style.display = 'flex';
        list.innerHTML = '';
        savedAccounts.sort((a,b) => (b.updatedAt || 0) - (a.updatedAt || 0)).forEach(acc => {
            const card = document.createElement('div');
            card.className = 'account-card';
            card.innerHTML = `
                <div class="account-card-header" data-expand="${acc.userId}">
                    <img src="${acc.avatar || 'https://www.roblox.com/headshot-thumbnail/image?userId=1&width=420&height=420&format=png'}" class="account-avatar">
                    <div class="account-info">
                        <div class="account-name">${escapeHtml(acc.displayName || acc.username)}</div>
                        <div class="account-meta">
                            <span>ID: ${acc.userId}</span>
                            ${acc.authKey ? '<span class="account-badge badge-auth">2FA</span>' : ''}
                        </div>
                    </div>
                    <i class="fas fa-chevron-down account-chevron"></i>
                </div>
                <div class="account-details" id="details-${acc.userId}">
                    <div class="detail-grid">
                        <div class="detail-row">
                            <i class="fas fa-cookie-bite detail-icon"></i>
                            <span class="detail-label">Cookie</span>
                            <span class="detail-value">••••••••</span>
                            <button class="detail-copy-btn" data-copy-uid="${acc.userId}" data-copy-field="cookie"><i class="fas fa-copy"></i></button>
                        </div>
                        ${acc.password ? `
                        <div class="detail-row">
                            <i class="fas fa-key detail-icon"></i>
                            <span class="detail-label">Senha</span>
                            <span class="detail-value">••••••••</span>
                            <button class="detail-copy-btn" data-copy-uid="${acc.userId}" data-copy-field="password"><i class="fas fa-copy"></i></button>
                        </div>` : ''}
                        ${acc.authKey ? `
                        <div class="detail-row" style="background:rgba(16,185,129,0.05);border-color:rgba(16,185,129,0.2);">
                            <i class="fas fa-shield-alt detail-icon"></i>
                            <span class="detail-label">2FA</span>
                            <span class="totp-inline" id="totp-code-${acc.userId}">------</span>
                            <button class="detail-copy-btn" data-copy-uid="${acc.userId}" data-copy-field="totp"><i class="fas fa-copy"></i></button>
                        </div>` : ''}
                        ${acc.email ? `
                        <div class="detail-row">
                            <i class="fas fa-envelope detail-icon"></i>
                            <span class="detail-label">E-mail</span>
                            <span class="detail-value">${escapeHtml(acc.email)}</span>
                            <button class="detail-copy-btn" data-copy-uid="${acc.userId}" data-copy-field="email"><i class="fas fa-copy"></i></button>
                        </div>` : ''}
                    </div>
                    <div class="account-actions">
                        <button class="btn-primary btn-login-acc" data-uid="${acc.userId}"><i class="fas fa-sign-in-alt"></i> Entrar</button>
                        <button class="btn-secondary btn-edit-acc" data-uid="${acc.userId}"><i class="fas fa-edit"></i></button>
                        <button class="btn-danger btn-delete-acc" data-uid="${acc.userId}"><i class="fas fa-trash"></i></button>
                    </div>
                </div>`;
            list.appendChild(card);
            if (acc.authKey) startCardTotp(acc.userId, acc.authKey);
        });

        list.querySelectorAll('[data-expand]').forEach(header => {
            header.addEventListener('click', () => {
                const card = header.parentElement;
                const isExpanded = card.classList.contains('expanded');
                list.querySelectorAll('.account-card').forEach(c => c.classList.remove('expanded'));
                if (!isExpanded) card.classList.add('expanded');
            });
        });

        list.querySelectorAll('.btn-login-acc').forEach(btn => {
            btn.addEventListener('click', () => {
                const acc = findAccount(btn.dataset.uid);
                if (acc?.cookie) {
                    showStatus('Entrando...', 'info');
                    chrome.runtime.sendMessage({ action: 'login', cookie: acc.cookie }, (res) => {
                        if (res?.success) { showStatus('Sessão iniciada!', 'success'); switchTab('login'); showProfile(res.user); }
                        else showStatus('Erro ao entrar.', 'error');
                    });
                }
            });
        });

        list.querySelectorAll('.btn-edit-acc').forEach(btn => {
            btn.addEventListener('click', () => {
                const acc = findAccount(btn.dataset.uid);
                if (acc) {
                    editingUserId = acc.userId;
                    document.getElementById('edit-password').value = acc.password || '';
                    document.getElementById('edit-authKey').value = acc.authKey || '';
                    document.getElementById('edit-email').value = acc.email || '';
                    document.getElementById('editModal').classList.add('active');
                }
            });
        });

        list.querySelectorAll('.btn-delete-acc').forEach(btn => {
            btn.addEventListener('click', () => { deletingUserId = btn.dataset.uid; document.getElementById('deleteModal').classList.add('active'); });
        });
    }

    function startCardTotp(uid, secret) {
        if (contasTotpIntervals[uid]) clearInterval(contasTotpIntervals[uid]);
        const update = async () => {
            const el = document.getElementById(`totp-code-${uid}`);
            if (!el) { clearInterval(contasTotpIntervals[uid]); return; }
            const code = await TOTP.generate(secret);
            el.textContent = code || '------';
        };
        update();
        contasTotpIntervals[uid] = setInterval(update, 1000);
    }

    // ── Modais ──
    document.getElementById('editModalClose').addEventListener('click', () => document.getElementById('editModal').classList.remove('active'));
    document.getElementById('editModalCancel').addEventListener('click', () => document.getElementById('editModal').classList.remove('active'));
    document.getElementById('editModalSave').addEventListener('click', async () => {
        if (!editingUserId) return;
        const pass = document.getElementById('edit-password').value.trim();
        const auth = document.getElementById('edit-authKey').value.trim().toUpperCase();
        const email = document.getElementById('edit-email').value.trim();
        await upsertAccount({ userId: editingUserId, password: pass, authKey: auth, email: email });
        document.getElementById('editModal').classList.remove('active');
        showStatus('Conta atualizada!', 'success');
        renderAccounts();
    });

    document.getElementById('deleteModalCancel').addEventListener('click', () => document.getElementById('deleteModal').classList.remove('active'));
    document.getElementById('deleteModalConfirm').addEventListener('click', async () => {
        if (deletingUserId) {
            await deleteAccount(deletingUserId);
            document.getElementById('deleteModal').classList.remove('active');
            showStatus('Conta excluída.', 'success');
            renderAccounts();
        }
    });

    document.getElementById('downloadAllBtn').addEventListener('click', () => {
        if (!savedAccounts.length) return;
        const blob = new Blob([JSON.stringify(savedAccounts, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `brazino_accounts_${new Date().toISOString().slice(0,10)}.json`;
        a.click(); URL.revokeObjectURL(url);
    });

    // ── Init ──
    await loadAccounts();

    (async () => {
        const syncData = await chrome.storage.local.get(['currentPassword','lastLoggedUserId']);
        if (syncData.currentPassword && syncData.lastLoggedUserId) {
            const acc = findAccount(syncData.lastLoggedUserId);
            if (acc && acc.password !== syncData.currentPassword) {
                await upsertAccount({ userId: syncData.lastLoggedUserId, password: syncData.currentPassword });
                renderAccounts();
            }
        }
    })();

    savedAccounts.forEach(acc => {
        if (acc.tempToken && (!acc.tempLastNotif || acc.tempLastNotif.type !== 'verify')) {
            const uid = String(acc.userId);
            if (!accountInboxIntervals[uid]) {
                // startAccountInboxMonitoring não está definido neste escopo simplificado, 
                // mas mantemos a lógica de estrutura se necessário.
            }
        }
    });
});
