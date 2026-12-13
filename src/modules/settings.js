import { icon } from '../utils/icons.js';
import { getData, exportData, importData, forceSync, lastSyncTime, syncStatus, saveAll, trackDeletion, flushSync, getLoggedUser, getUsers, saveUser, deleteUser, getSystemLogs, addLog, ensureDentistUsers, getProceduresCatalog, saveProceduresCatalog, getStorageDiagnostics, isSupabaseConfigured } from '../modules/store.js';
import { generateId, hashPassword, escapeHTML, formatCurrency, formatDateTime } from '../utils/helpers.js';
import { toast } from '../components/toast.js';
import { openModal, closeAllModals } from '../components/modal.js';

export function renderSettings(container) {
  const data = getData();
  const settings = data.settings || {};
  const clinicInfo = settings.clinicInfo || {};
  const loggedUser = getLoggedUser();
  const isAdmin = loggedUser?.role === 'admin';
  const storage = getStorageDiagnostics();
  const cloudActive = isSupabaseConfigured();

  const syncTimeStr = lastSyncTime ? new Date(lastSyncTime).toLocaleString('pt-BR') : 'Aguardando';
  const syncBadge = !cloudActive
    ? '<span style="color: var(--text-secondary); font-weight: 600;">💻 Modo Local (sem .env)</span>'
    : syncStatus === 'success'
    ? '<span style="color: var(--accent-success); font-weight: 600;">☁️ Supabase Sincronizado</span>'
    : syncStatus === 'error'
    ? '<span style="color: var(--accent-danger); font-weight: 600;">❌ Erro na sync</span>'
    : syncStatus === 'syncing'
    ? '<span style="color: var(--accent-warn); font-weight: 600;">⏳ Sincronizando...</span>'
    : '<span style="color: var(--primary); font-weight: 600;">☁️ Conectado ao Supabase</span>';

  const storageColor = storage.percentUsed >= 80 ? 'var(--accent-danger)' : storage.percentUsed >= 55 ? 'var(--accent-warn)' : 'var(--accent)';

  container.innerHTML = `
    <div class="page-title-bar">
      <div><h2>Configurações</h2><p>Dados da clínica, repasse dos dentistas, tabela de preços, nuvem e auditoria</p></div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
      <!-- DADOS DA CLÍNICA & DENTISTAS -->
      <div class="card">
        <h4 style="font-weight:600;margin-bottom:16px">${icon('settings',18)} Dados da Clínica (Cabeçalho de PDFs)</h4>
        ${isAdmin ? `
        <div class="form-group"><label>Nome da Clínica</label><input type="text" id="clinicName" value="${escapeHTML(settings.clinicName||'HS Corp')}"/></div>
        <div class="form-row">
          <div class="form-group"><label>CNPJ</label><input type="text" id="clinicCnpj" value="${escapeHTML(clinicInfo.cnpj||'')}" placeholder="00.000.000/0001-00"/></div>
          <div class="form-group"><label>CRO da Clínica</label><input type="text" id="clinicCro" value="${escapeHTML(clinicInfo.cro||'')}" placeholder="CRO-SP 00000"/></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label>Telefone</label><input type="text" id="clinicPhone" value="${escapeHTML(clinicInfo.phone||'')}" placeholder="(00) 00000-0000"/></div>
          <div class="form-group"><label>Endereço Completo</label><input type="text" id="clinicAddress" value="${escapeHTML(clinicInfo.address||'')}" placeholder="Rua..., Nº, Cidade/UF"/></div>
        </div>
        ` : ''}

        <div class="form-group" style="margin-top:14px">
          <label>Dentistas Cadastrados (CRO, Tipo e % de Repasse)</label>
          <div id="dentistsList" style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;"></div>
          <div style="display:grid;grid-template-columns:1.4fr .85fr .9fr auto;gap:6px">
            <input type="text" id="newDentistName" placeholder="Nome do dentista...">
            <select id="newDentistType" class="input">
              <option value="fixo">Fixo</option>
              <option value="freelancer">Freelancer</option>
            </select>
            <input type="number" id="newDentistComm" min="0" max="100" step="1" placeholder="% Rep." title="Porcentagem de repasse (0 a 100%)">
            <button class="btn btn-secondary btn-sm" id="addDentistBtn">${icon('plus', 14)} Add</button>
          </div>
        </div>
        <button class="btn btn-primary btn-sm" id="saveSettings">${icon('check',14)} Salvar Dados & Dentistas</button>
      </div>

      <!-- SAÚDE DA NUVEM, ARMAZENAMENTO E BACKUP -->
      <div class="card">
        <h4 style="font-weight:600;margin-bottom:14px">☁️ Nuvem, Saúde do Armazenamento & Backup</h4>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:.83rem;margin-bottom:14px;padding:12px;background:var(--bg);border-radius:var(--radius-sm);">
          <div><span style="color:var(--text-muted)">Conexão:</span><br/>${syncBadge}</div>
          <div><span style="color:var(--text-muted)">Última sync:</span><br/><strong>${syncTimeStr}</strong></div>
          <div><span style="color:var(--text-muted)">Último Backup Exportado:</span><br/><strong>${storage.lastBackupAt ? formatDateTime(storage.lastBackupAt) : 'Ainda não exportado'}</strong></div>
          <div><span style="color:var(--text-muted)">Uso Local (limite ~5 MB):</span><br/><strong style="color:${storageColor}">${storage.totalKB} KB (${storage.percentUsed}%)</strong></div>
        </div>

        <!-- Barra de Saúde do Armazenamento -->
        <div style="margin-bottom:14px">
          <div style="height:8px;background:var(--border);border-radius:999px;overflow:hidden;margin-bottom:8px">
            <div style="height:100%;width:100%;transform-origin:left center;transform:scaleX(${Math.max(0.02, storage.percentUsed / 100)});background:${storageColor};border-radius:999px"></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;font-size:.75rem;color:var(--text-secondary)">
            ${storage.breakdown.slice(0, 6).map(b => `
              <div style="display:flex;justify-content:space-between">
                <span>${escapeHTML(b.label)} (${b.count})</span>
                <strong>${b.kb} KB</strong>
              </div>
            `).join('')}
          </div>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border-light)">
          <button class="btn btn-primary btn-sm" id="forceSyncBtn">💾 Sincronizar Nuvem</button>
          <button class="btn btn-secondary btn-sm" id="exportBtn">${icon('download',14)} Exportar Backup JSON</button>
          <button class="btn ${isAdmin ? 'btn-secondary' : 'btn-disabled'} btn-sm" id="importBtn" ${!isAdmin ? 'disabled title="Apenas Administradores podem importar dados"' : ''}>${icon('upload',14)} Restaurar JSON</button>
          ${isAdmin ? `<input type="file" id="importFile" accept=".json" style="display:none"/>` : ''}
        </div>

        <div style="margin-top:16px;padding:12px 14px;border-radius:var(--radius-sm);background:var(--bg);border:1px solid var(--border);font-size:.78rem;color:var(--text-secondary);line-height:1.5">
          <div style="font-weight:700;color:var(--text);margin-bottom:4px">🛡️ Proteção Automática de Dados</div>
          • Sincronização multi-abas e merge inteligente em nuvem (sem sobrescrever lançamentos simultâneos).<br/>
          • Monitoramento contínuo do limite de ~5 MB do navegador (fotos pesadas são recomprimidas automaticamente).<br/>
          • Recomendação: clique em <strong>Exportar Backup JSON</strong> semanalmente para manter cópia local de segurança.
        </div>
      </div>
    </div>

    <!-- TABELA DE PROCEDIMENTOS & PREÇOS PADRÃO -->
    <div class="card" style="margin-top:20px">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px">
        <div>
          <h4 style="font-weight:600;margin:0">${icon('clipboard', 17)} Tabela de Procedimentos & Preços Padrão</h4>
          <p style="font-size:.78rem;color:var(--text-muted);margin:3px 0 0">Usada automaticamente na Agenda, Atendimentos e Orçamentos Odontológicos.</p>
        </div>
        <button class="btn btn-primary btn-sm" id="saveCatalogBtn">${icon('check', 14)} Salvar Tabela de Preços</button>
      </div>
      <div id="catalogList" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:8px;margin-bottom:12px"></div>
      <div style="display:flex;gap:8px;max-width:480px">
        <input type="text" id="newProcName" placeholder="Novo procedimento (ex: Faceta em Resina)" style="flex:1"/>
        <input type="number" id="newProcPrice" step="0.01" min="0" placeholder="Valor R$" style="width:120px"/>
        <button class="btn btn-secondary btn-sm" id="addProcBtn">${icon('plus', 14)} Adicionar</button>
      </div>
    </div>

    ${isAdmin ? `
    <div style="display:grid;grid-template-columns:1.4fr 1fr;gap:20px;margin-top:20px">
      <!-- Gerenciar Usuários -->
      <div class="card">
        <h4 style="font-weight:600;margin-bottom:8px">👥 Usuários e Permissões</h4>
        <p style="font-size:.8rem;color:var(--text-secondary);margin-bottom:14px">Credenciais e níveis de acesso de cada membro da clínica.</p>
        <div id="usersList" style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;"></div>
        <button class="btn btn-primary btn-sm" id="addUserBtn">${icon('plus', 14)} Adicionar Usuário</button>
      </div>

      <!-- Log de Auditoria -->
      <div class="card">
        <h4 style="font-weight:600;margin-bottom:8px">${icon('shield', 17)} Auditoria & Log do Sistema</h4>
        <p style="font-size:.8rem;color:var(--text-secondary);margin-bottom:14px">
          Registra automaticamente quem criou, editou, confirmou ou excluiu lançamentos financeiros, consultas, orçamentos, pacientes e usuários.
        </p>
        <div style="padding:12px;background:var(--bg);border-radius:8px;margin-bottom:14px;font-size:.82rem">
          <div>Total de eventos auditados: <strong>${getSystemLogs().length}</strong></div>
        </div>
        <button class="btn btn-primary btn-sm" id="viewLogsBtn">${icon('list', 14)} Abrir Auditoria Completa</button>
      </div>
    </div>
    ` : ''}
  `;

  // ─── Dentistas ───────────────────────────────────────────
  let currentDentists = (settings.dentists || []).map(d => ({ ...d }));
  const removedDentistIds = [];

  function resizeImage(file, maxWidth, maxHeight) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          let width = img.width, height = img.height;
          if (width > height) {
            if (width > maxWidth) { height = Math.round(height * (maxWidth / width)); width = maxWidth; }
          } else if (height > maxHeight) {
            width = Math.round(width * (maxHeight / height)); height = maxHeight;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width; canvas.height = height;
          canvas.getContext('2d').drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.8));
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function renderDentistsList() {
    const listEl = document.getElementById('dentistsList');
    if (!listEl) return;
    listEl.innerHTML = currentDentists.map(d => {
      const typeLabel = d.type === 'freelancer' ? 'Freelancer' : 'Fixo';
      const typeColor = d.type === 'freelancer' ? 'var(--accent-warn)' : 'var(--accent-info)';
      return `
      <div class="dentist-item" data-id="${d.id}" style="display:flex;align-items:center;gap:10px;padding:8px;background:var(--bg-lighter);border:1px solid var(--border);border-radius:var(--radius-sm);flex-wrap:wrap">
        <div style="position:relative;width:38px;height:38px;border-radius:50%;background:var(--border);overflow:hidden;flex-shrink:0;">
          ${d.photo ? `<img src="${d.photo}" style="width:100%;height:100%;object-fit:cover;">` : `<div style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:var(--text-muted);font-weight:bold;">${escapeHTML(d.name.charAt(0))}</div>`}
          <label style="position:absolute;bottom:0;right:0;background:var(--primary);color:#fff;border-radius:50%;width:18px;height:18px;display:flex;align-items:center;justify-content:center;cursor:pointer;" title="Alterar foto">
            ${icon('edit', 9)}
            <input type="file" class="dentist-photo-input" data-id="${d.id}" accept="image/*" style="display:none;">
          </label>
        </div>
        <div style="flex:1;min-width:130px">
          <div style="font-weight:600;font-size:.86rem;display:flex;align-items:center;gap:6px;">
            ${escapeHTML(d.name)}
            <span style="font-size:0.66rem;padding:1px 6px;border-radius:10px;background:${typeColor};color:#fff;">${typeLabel}</span>
          </div>
          <div style="display:flex;gap:6px;margin-top:4px">
            <input type="text" class="dent-cro-in" data-id="${d.id}" value="${escapeHTML(d.cro || '')}" placeholder="CRO" style="width:92px;padding:3px 6px;font-size:.74rem;border-radius:6px;border:1px solid var(--border)"/>
            <input type="number" class="dent-comm-in" data-id="${d.id}" value="${Number(d.commissionRate) || 0}" min="0" max="100" title="% Repasse" style="width:74px;padding:3px 6px;font-size:.74rem;border-radius:6px;border:1px solid var(--border)"/>
            <span style="font-size:.72rem;color:var(--text-muted);align-self:center">% repasse</span>
          </div>
        </div>
        <button class="btn btn-icon btn-danger btn-sm remove-dentist-btn" data-id="${d.id}" title="Remover dentista">${icon('trash', 13)}</button>
      </div>`;
    }).join('');

    listEl.querySelectorAll('.dent-cro-in').forEach(inp => {
      inp.oninput = () => { const d = currentDentists.find(x => x.id === inp.dataset.id); if (d) d.cro = inp.value.trim(); };
    });
    listEl.querySelectorAll('.dent-comm-in').forEach(inp => {
      inp.oninput = () => { const d = currentDentists.find(x => x.id === inp.dataset.id); if (d) d.commissionRate = Math.max(0, Math.min(100, Number(inp.value) || 0)); };
    });
    listEl.querySelectorAll('.remove-dentist-btn').forEach(btn => {
      btn.onclick = (e) => {
        const id = e.currentTarget.dataset.id;
        currentDentists = currentDentists.filter(d => d.id !== id);
        removedDentistIds.push(id);
        renderDentistsList();
      };
    });
    listEl.querySelectorAll('.dentist-photo-input').forEach(input => {
      input.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const id = e.target.dataset.id;
        try {
          const base64 = await resizeImage(file, 120, 120);
          const idx = currentDentists.findIndex(d => d.id === id);
          if (idx >= 0) currentDentists[idx].photo = base64;
          renderDentistsList();
        } catch { toast.error('Erro ao processar imagem'); }
      };
    });
  }

  container.querySelector('#addDentistBtn')?.addEventListener('click', () => {
    const input = container.querySelector('#newDentistName');
    const typeInput = container.querySelector('#newDentistType');
    const commInput = container.querySelector('#newDentistComm');
    const name = input.value.trim();
    if (!name) return;
    currentDentists.push({
      id: generateId(), name, photo: null, type: typeInput.value,
      cro: '', specialty: '', commissionRate: Math.max(0, Math.min(100, Number(commInput.value) || 0))
    });
    input.value = '';
    commInput.value = '';
    renderDentistsList();
  });
  renderDentistsList();

  // ─── Salvar Dados da Clínica & Dentistas ─────────────────
  document.getElementById('saveSettings').onclick = () => {
    const latest = getData();
    if (!latest.settings) latest.settings = {};
    removedDentistIds.forEach(id => trackDeletion(latest, id));
    removedDentistIds.length = 0;
    const now = new Date().toISOString();
    latest.settings.dentists = currentDentists.map(d => ({ ...d, updatedAt: now, createdAt: d.createdAt || now }));
    if (isAdmin) {
      latest.settings.clinicName = document.getElementById('clinicName').value.trim() || 'HS Corp';
      latest.settings.clinicInfo = {
        cnpj: document.getElementById('clinicCnpj').value.trim(),
        cro: document.getElementById('clinicCro').value.trim(),
        phone: document.getElementById('clinicPhone').value.trim(),
        address: document.getElementById('clinicAddress').value.trim()
      };
    }
    ensureDentistUsers(latest);
    saveAll(latest);
    addLog('update', 'settings', null, 'Configurações da clínica e dentistas atualizadas');
    toast.success('Configurações salvas!');
    if (isAdmin) renderUsersList();
  };

  // ─── Tabela de Procedimentos & Preços ────────────────────
  let catalog = getProceduresCatalog().map(p => ({ ...p }));

  function renderCatalog() {
    const el = document.getElementById('catalogList');
    if (!el) return;
    el.innerHTML = catalog.map((p, idx) => `
      <div style="display:flex;align-items:center;gap:6px;padding:7px 9px;background:var(--bg-subtle);border:1px solid var(--border);border-radius:8px">
        <input type="text" class="cat-name-in" data-idx="${idx}" value="${escapeHTML(p.name)}" style="flex:1;padding:4px 6px;font-size:.8rem;border:1px solid var(--border);border-radius:6px"/>
        <input type="number" class="cat-price-in" data-idx="${idx}" value="${Number(p.defaultPrice) || 0}" step="0.01" min="0" style="width:86px;padding:4px 6px;font-size:.8rem;border:1px solid var(--border);border-radius:6px" title="Preço padrão (R$)"/>
        <button type="button" class="btn btn-danger btn-sm cat-del-btn" data-idx="${idx}" style="padding:4px 6px">${icon('trash', 12)}</button>
      </div>
    `).join('');
    el.querySelectorAll('.cat-name-in').forEach(inp => { inp.oninput = () => { catalog[Number(inp.dataset.idx)].name = inp.value; }; });
    el.querySelectorAll('.cat-price-in').forEach(inp => { inp.oninput = () => { catalog[Number(inp.dataset.idx)].defaultPrice = Math.max(0, Number(inp.value) || 0); }; });
    el.querySelectorAll('.cat-del-btn').forEach(btn => {
      btn.onclick = () => { catalog.splice(Number(btn.dataset.idx), 1); renderCatalog(); };
    });
  }
  renderCatalog();

  document.getElementById('addProcBtn').onclick = () => {
    const nEl = document.getElementById('newProcName');
    const pEl = document.getElementById('newProcPrice');
    const name = nEl.value.trim();
    if (!name) { toast.error('Informe o nome do procedimento'); return; }
    catalog.push({ id: generateId(), name, defaultPrice: Math.max(0, Number(pEl.value) || 0) });
    nEl.value = ''; pEl.value = '';
    renderCatalog();
  };

  document.getElementById('saveCatalogBtn').onclick = () => {
    saveProceduresCatalog(catalog);
    toast.success('Tabela de procedimentos e preços salva!');
  };

  // ─── Sync & Backup ───────────────────────────────────────
  document.getElementById('forceSyncBtn').onclick = async () => {
    const btn = document.getElementById('forceSyncBtn');
    btn.disabled = true;
    btn.textContent = '⏳ Sincronizando...';
    const result = await forceSync();
    if (result.success) { toast.success('Dados sincronizados com sucesso!'); btn.textContent = '✅ Sincronizado!'; }
    else { toast.error('Erro ao sincronizar: ' + result.error); btn.textContent = '❌ Erro'; }
    setTimeout(() => { btn.disabled = false; btn.textContent = '💾 Sincronizar Nuvem'; }, 2500);
  };

  document.getElementById('exportBtn').onclick = () => { exportData(); toast.success('Backup JSON exportado!'); renderSettings(container); };

  if (isAdmin) {
    document.getElementById('importBtn').onclick = () => document.getElementById('importFile').click();
    document.getElementById('importFile').onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (ev) => {
        if (importData(ev.target.result)) {
          toast.success('Sincronizando importação...');
          await flushSync();
          toast.success('Dados importados! Recarregando...');
          setTimeout(() => location.reload(), 500);
        } else toast.error('Arquivo inválido');
      };
      reader.readAsText(file);
    };

    renderUsersList();
    document.getElementById('addUserBtn').addEventListener('click', () => openUserForm());
    document.getElementById('viewLogsBtn').addEventListener('click', () => openLogsModal());
  }
}

function renderUsersList() {
  const listEl = document.getElementById('usersList');
  if (!listEl) return;
  const users = getUsers();
  const permLabels = {
    dashboard: 'Dashboard', atendimentos: 'Atendimentos', pacientes: 'Pacientes',
    agenda: 'Agenda', financeiro: 'Financeiro', estoque: 'Estoque',
    relatorios: 'Relatórios', configuracoes: 'Configurações', whatsapp: 'WhatsApp', dentistas: 'Dentistas'
  };

  listEl.innerHTML = users.map(u => {
    const roleBadge = u.role === 'admin' ? '<span style="background:#6366f1;color:#fff;padding:2px 8px;border-radius:10px;font-size:.7rem;">Admin</span>'
      : u.role === 'recepcao' ? '<span style="background:#f59e0b;color:#fff;padding:2px 8px;border-radius:10px;font-size:.7rem;">Recepção</span>'
      : '<span style="background:#10b981;color:#fff;padding:2px 8px;border-radius:10px;font-size:.7rem;">Dentista</span>';
    const permStr = (u.permissions || []).filter(p => p !== 'portal').map(p => permLabels[p] || p).join(', ') || (u.role === 'dentista' ? 'Portal do Dentista' : '-');
    return `
      <div style="display:flex;align-items:center;gap:12px;padding:10px;background:var(--bg-lighter);border:1px solid var(--border);border-radius:var(--radius-sm);">
        <div style="width:34px;height:34px;border-radius:50%;background:var(--primary);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:.82rem;flex-shrink:0;">
          ${escapeHTML(u.name.charAt(0).toUpperCase())}
        </div>
        <div style="flex:1;min-width:0;">
          <div style="font-weight:600;font-size:.86rem;display:flex;align-items:center;gap:8px;margin-bottom:2px;">
            ${escapeHTML(u.name)} ${roleBadge}
          </div>
          <div style="font-size:.73rem;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(permStr)}</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-secondary btn-sm edit-user-btn" data-id="${u.id}" title="Editar">${icon('edit', 13)}</button>
          ${u.role !== 'admin' ? `<button class="btn btn-danger btn-sm del-user-btn" data-id="${u.id}" title="Excluir">${icon('trash', 13)}</button>` : ''}
        </div>
      </div>`;
  }).join('');

  listEl.querySelectorAll('.edit-user-btn').forEach(btn => {
    btn.onclick = () => { const user = users.find(u => u.id === btn.dataset.id); if (user) openUserForm(user); };
  });
  listEl.querySelectorAll('.del-user-btn').forEach(btn => {
    btn.onclick = () => {
      if (confirm('Excluir este usuário?')) {
        deleteUser(btn.dataset.id);
        addLog('delete', 'user', btn.dataset.id, 'Usuário excluído');
        toast.success('Usuário excluído');
        renderUsersList();
      }
    };
  });
}

function openUserForm(user = null) {
  const isEdit = !!user;
  const allPerms = ['dashboard','atendimentos','pacientes','agenda','financeiro','estoque','relatorios','configuracoes','whatsapp','dentistas'];
  const permLabels = {
    dashboard: 'Dashboard', atendimentos: 'Atendimentos', pacientes: 'Pacientes',
    agenda: 'Agenda', financeiro: 'Financeiro', estoque: 'Estoque',
    relatorios: 'Relatórios', configuracoes: 'Configurações', whatsapp: 'WhatsApp', dentistas: 'Dentistas'
  };
  const dentists = getData().settings?.dentists || [];
  const u = user || { name: '', role: 'recepcao', password: '', permissions: ['dashboard','atendimentos','pacientes','agenda','estoque','configuracoes','whatsapp','dentistas'], dentistId: null };

  const modal = openModal({
    title: isEdit ? `Editar Usuário: ${escapeHTML(u.name)}` : 'Novo Usuário',
    size: 'lg',
    content: `
      <div class="form-row">
        <div class="form-group"><label>Nome *</label><input type="text" id="userName" value="${escapeHTML(u.name)}" /></div>
        <div class="form-group"><label>Tipo</label>
          <select id="userRole">
            <option value="admin" ${u.role==='admin'?'selected':''}>Administrador</option>
            <option value="recepcao" ${u.role==='recepcao'?'selected':''}>Recepção</option>
            <option value="dentista" ${u.role==='dentista'?'selected':''}>Dentista</option>
          </select>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>${isEdit ? 'Nova Senha (deixe em branco para manter)' : 'Senha *'}</label><input type="text" id="userPassword" value="${isEdit ? '' : u.password}" placeholder="${isEdit ? 'Manter atual' : 'Digite a senha'}" /></div>
        <div class="form-group" id="dentistLinkGroup" style="display:${u.role==='dentista'?'block':'none'};">
          <label>Vincular ao Dentista</label>
          <select id="userDentistId">
            <option value="">Nenhum</option>
            ${dentists.map(d => `<option value="${d.id}" ${u.dentistId===d.id?'selected':''}>${escapeHTML(d.name)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group" id="permsGroup" style="display:${u.role==='dentista'?'none':'block'};">
        <label>Permissões de Acesso</label>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px;margin-top:8px;">
          ${allPerms.map(p => `
            <label style="display:flex;align-items:center;gap:6px;font-size:.85rem;cursor:pointer;padding:6px 10px;background:var(--bg);border-radius:var(--radius-sm);border:1px solid var(--border);">
              <input type="checkbox" class="perm-check" value="${p}" ${(u.permissions||[]).includes(p)?'checked':''} />
              ${permLabels[p]}
            </label>
          `).join('')}
        </div>
      </div>
    `,
    footer: `<button class="btn btn-secondary" id="cancelUserModalBtn">Cancelar</button>
      <button class="btn btn-primary" id="saveUserBtn">${isEdit ? 'Salvar Alterações' : 'Cadastrar'}</button>`
  });

  modal.querySelector('#cancelUserModalBtn').onclick = () => modal.remove();
  modal.querySelector('#userRole').onchange = (e) => {
    const isDentist = e.target.value === 'dentista';
    modal.querySelector('#dentistLinkGroup').style.display = isDentist ? 'block' : 'none';
    modal.querySelector('#permsGroup').style.display = isDentist ? 'none' : 'block';
  };

  modal.querySelector('#saveUserBtn').onclick = async () => {
    const name = modal.querySelector('#userName').value.trim();
    const role = modal.querySelector('#userRole').value;
    const password = modal.querySelector('#userPassword').value;
    const dentistId = modal.querySelector('#userDentistId')?.value || null;
    if (!name) { toast.error('Nome é obrigatório'); return; }
    if (!isEdit && !password) { toast.error('Senha é obrigatória'); return; }
    if (role === 'dentista' && !dentistId) { toast.error('É obrigatório vincular a um dentista cadastrado'); return; }

    let permissions = role === 'dentista' ? ['portal'] : role === 'admin' ? [...allPerms] : Array.from(modal.querySelectorAll('.perm-check:checked')).map(cb => cb.value);
    const userData = { ...u, name, role, permissions, dentistId: role === 'dentista' ? dentistId : null };
    if (password) userData.password = await hashPassword(password);
    saveUser(userData);
    addLog(isEdit ? 'update' : 'create', 'user', userData.id, `${isEdit ? 'Editou' : 'Criou'} usuário: ${name}`);
    closeAllModals();
    toast.success(isEdit ? 'Usuário atualizado!' : 'Usuário cadastrado!');
    renderUsersList();
  };
}

// ─── Log de Auditoria com Filtros ────────────────────────
function openLogsModal() {
  const allLogs = [...getSystemLogs()].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  const actionLabels = {
    create: '➕ Criou', update: '✏️ Editou', delete: '🗑️ Excluiu',
    login: '🔑 Login', logout: '🚪 Logout', complete: '✅ Concluiu', cancel: '⛔ Cancelou'
  };
  const entityLabels = {
    transaction: 'Financeiro', patient: 'Paciente', appointment: 'Agenda',
    budget: 'Orçamento', treatment: 'Tratamento', attendance: 'Atendimento',
    clinicalRecord: 'Prontuário', inventory: 'Estoque', user: 'Usuário',
    settings: 'Configurações', notification: 'Notificação', document: 'Documento'
  };

  let entFilter = 'all';
  let actFilter = 'all';

  const modal = openModal({
    title: '🛡️ Auditoria & Log do Sistema',
    size: 'lg',
    content: `
      <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">
        <select id="logEntFilter" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border);font-size:.82rem">
          <option value="all">Todas as Áreas</option>
          ${Object.entries(entityLabels).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
        </select>
        <select id="logActFilter" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border);font-size:.82rem">
          <option value="all">Todas as Ações</option>
          ${Object.entries(actionLabels).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
        </select>
        <span id="logCountSpan" style="margin-left:auto;align-self:center;font-size:.78rem;color:var(--text-muted)"></span>
      </div>
      <div id="logTableWrap" style="max-height:460px;overflow-y:auto;"></div>
    `,
    footer: `<button class="btn btn-secondary" id="closeLogsBtn">Fechar</button>`
  });

  modal.querySelector('#closeLogsBtn').onclick = () => modal.remove();

  function drawTable() {
    let rows = allLogs;
    if (entFilter !== 'all') rows = rows.filter(l => l.entity === entFilter);
    if (actFilter !== 'all') rows = rows.filter(l => l.action === actFilter);
    modal.querySelector('#logCountSpan').textContent = `${rows.length} evento(s)`;
    modal.querySelector('#logTableWrap').innerHTML = rows.length === 0
      ? '<p style="text-align:center;color:var(--text-muted);padding:24px;">Nenhum registro para este filtro.</p>'
      : `<table class="data-table" style="font-size:.8rem;">
          <thead style="position:sticky;top:0;z-index:1;">
            <tr><th>Data/Hora</th><th>Usuário</th><th>Ação</th><th>Área</th><th>Descrição</th></tr>
          </thead>
          <tbody>
            ${rows.slice(0, 250).map(l => `
              <tr>
                <td style="white-space:nowrap;">${new Date(l.timestamp).toLocaleString('pt-BR')}</td>
                <td style="font-weight:600;">${escapeHTML(l.userName || 'Sistema')}</td>
                <td>${actionLabels[l.action] || escapeHTML(l.action)}</td>
                <td>${entityLabels[l.entity] || escapeHTML(l.entity)}</td>
                <td style="max-width:290px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHTML(l.description)}">${escapeHTML(l.description)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>`;
  }

  modal.querySelector('#logEntFilter').onchange = (e) => { entFilter = e.target.value; drawTable(); };
  modal.querySelector('#logActFilter').onchange = (e) => { actFilter = e.target.value; drawTable(); };
  drawTable();
}
