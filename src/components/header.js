import { icon } from '../utils/icons.js';
import { getPatients, getAppointments, getTransactions, getLoggedUser, logoutUser, addLog, getInventoryNotifications, flushSync } from '../modules/store.js';
import { navigate } from '../modules/router.js';
import { debounce, escapeHTML, formatDate, formatCurrency, formatPhone } from '../utils/helpers.js';
import { toast } from './toast.js';

let _docClickHandler = null;

export function renderHeader() {
  const header = document.getElementById('top-header');
  if (!header) return;
  const loggedUser = getLoggedUser();
  const userName = loggedUser?.name || 'Usuário';
  const userRole = loggedUser?.role === 'admin' ? 'Administrador' : loggedUser?.role === 'recepcao' ? 'Recepção' : 'Dentista';
  const currentAvatar = userName.substring(0, 1).toUpperCase();
  const canViewFin = loggedUser?.role === 'admin' || (loggedUser?.permissions || []).includes('financeiro');

  const pendingNotifs = getInventoryNotifications().filter(n => n.status === 'pending').length;

  header.innerHTML = `
    <div class="header-left">
      <button class="header-btn mobile-menu-btn" id="mobileMenuBtn">${icon('menu')}</button>
      <div class="header-search">
        ${icon('search',18)}
        <input type="text" id="globalSearch" placeholder="Buscar pacientes, procedimentos, lançamentos..." autocomplete="off"/>
        <div class="search-results" id="searchResults"></div>
      </div>
    </div>
    <div class="header-right">
      <button class="header-btn" id="notifBtn" title="Notificações">
        ${icon('bell')}
        ${pendingNotifs > 0 ? `<span class="notif-dot">${pendingNotifs}</span>` : ''}
      </button>
      <div class="header-user" style="position:relative;">
        <div class="header-user-avatar">${escapeHTML(currentAvatar)}</div>
        <div class="header-user-info">
          <span class="header-user-name" id="current-user-name">${escapeHTML(userName)}</span>
          <span class="header-user-role">${escapeHTML(userRole)}</span>
        </div>
        
        <div class="profile-dropdown" id="profileDropdown">
          <div class="profile-dropdown-current">
            <div class="profile-avatar-large">${escapeHTML(currentAvatar)}</div>
            <h3>${escapeHTML(userName)}</h3>
            <p>${escapeHTML(userRole)}</p>
          </div>
          <div class="profile-dropdown-list">
            <div class="profile-switch-item" id="logoutBtn">
              <div class="profile-avatar-small" style="background:var(--accent-danger);">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
              </div>
              <div class="profile-switch-item-text">Sair do Sistema</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const notifBtn = document.getElementById('notifBtn');
  if (notifBtn) {
    notifBtn.addEventListener('click', () => {
      const count = getInventoryNotifications().filter(n => n.status === 'pending').length;
      if (count > 0) navigate('/estoque');
      else toast.info('Nenhuma notificação pendente no momento.');
    });
  }

  // Busca Global REAL: Pacientes + Consultas/Procedimentos + Financeiro
  const searchInput = document.getElementById('globalSearch');
  const searchResults = document.getElementById('searchResults');

  searchInput.addEventListener('input', debounce((e) => {
    const q = e.target.value.toLowerCase().trim();
    if (q.length < 2) { searchResults.classList.remove('visible'); return; }

    const matchedPatients = getPatients()
      .filter(p => (p.name && p.name.toLowerCase().includes(q)) || (p.cpf && p.cpf.includes(q)) || (p.phone && p.phone.includes(q)))
      .slice(0, 5);

    const matchedAppts = getAppointments()
      .filter(a => (a.procedure && a.procedure.toLowerCase().includes(q)) || (a.dentist && a.dentist.toLowerCase().includes(q)) || (a.patientName && a.patientName.toLowerCase().includes(q)))
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .slice(0, 4);

    const matchedTxs = canViewFin
      ? getTransactions()
          .filter(t => (t.description && t.description.toLowerCase().includes(q)) || (t.method && t.method.toLowerCase().includes(q)) || (t.patientName && t.patientName.toLowerCase().includes(q)))
          .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
          .slice(0, 4)
      : [];

    if (matchedPatients.length === 0 && matchedAppts.length === 0 && matchedTxs.length === 0) {
      searchResults.innerHTML = '<div class="search-result-item" style="color:var(--text-muted)">Nenhum resultado encontrado</div>';
    } else {
      let html = '';
      if (matchedPatients.length > 0) {
        html += `<div style="padding:6px 12px;font-size:.68rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);background:var(--bg-subtle)">Pacientes</div>`;
        html += matchedPatients.map(p => `
          <div class="search-result-item" data-nav="/prontuario/${p.id}">
            <div class="patient-avatar" style="width:30px;height:30px;font-size:.7rem">${escapeHTML((p.name || '?').split(' ').filter(Boolean).map(w=>w[0]).slice(0,2).join(''))}</div>
            <div><div style="font-weight:600;font-size:.82rem">${escapeHTML(p.name)}</div>
            <div style="font-size:.7rem;color:var(--text-muted)">${escapeHTML(formatPhone(p.phone) || p.cpf || 'Prontuário')}</div></div>
          </div>
        `).join('');
      }
      if (matchedAppts.length > 0) {
        html += `<div style="padding:6px 12px;font-size:.68rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);background:var(--bg-subtle)">Consultas & Procedimentos</div>`;
        html += matchedAppts.map(a => `
          <div class="search-result-item" data-nav="${a.patientId ? `/prontuario/${a.patientId}` : '/agenda'}">
            <div style="color:var(--primary);display:flex">${icon('calendar', 16)}</div>
            <div><div style="font-weight:600;font-size:.8rem">${escapeHTML(a.procedure)} — ${escapeHTML(a.patientName)}</div>
            <div style="font-size:.7rem;color:var(--text-muted)">${formatDate(a.date)} ${escapeHTML(a.time || '')} · ${escapeHTML(a.dentist || '')}</div></div>
          </div>
        `).join('');
      }
      if (matchedTxs.length > 0) {
        html += `<div style="padding:6px 12px;font-size:.68rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);background:var(--bg-subtle)">Financeiro</div>`;
        html += matchedTxs.map(t => `
          <div class="search-result-item" data-nav="${t.patientId ? `/prontuario/${t.patientId}` : '/financeiro'}">
            <div style="color:${t.type==='income'?'var(--accent)':'var(--accent-danger)'};display:flex">${icon('dollar', 16)}</div>
            <div style="flex:1"><div style="font-weight:600;font-size:.8rem">${escapeHTML(t.description)} (${formatCurrency(t.amount)})</div>
            <div style="font-size:.7rem;color:var(--text-muted)">${formatDate(t.date)} · ${escapeHTML(t.method || '')}${t.patientName ? ` · ${escapeHTML(t.patientName)}` : ''}</div></div>
          </div>
        `).join('');
      }
      searchResults.innerHTML = html;
    }
    searchResults.classList.add('visible');
  }, 200));

  searchResults.addEventListener('click', e => {
    const item = e.target.closest('.search-result-item[data-nav]');
    if (item && item.dataset.nav) {
      navigate(item.dataset.nav);
      searchResults.classList.remove('visible');
      searchInput.value = '';
    }
  });

  // Mobile menu
  const menuBtn = document.getElementById('mobileMenuBtn');
  const sidebar = document.getElementById('sidebar');

  function closeSidebar() {
    sidebar.classList.remove('open');
    const bd = document.querySelector('.sidebar-backdrop');
    if (bd) bd.remove();
  }

  menuBtn.addEventListener('click', () => {
    const isOpen = sidebar.classList.toggle('open');
    if (isOpen) {
      let bd = document.querySelector('.sidebar-backdrop');
      if (!bd) {
        bd = document.createElement('div');
        bd.className = 'sidebar-backdrop active';
        document.body.appendChild(bd);
        bd.addEventListener('click', closeSidebar);
      }
    } else {
      closeSidebar();
    }
  });

  if (sidebar && !sidebar.dataset.mobileClickBound) {
    sidebar.dataset.mobileClickBound = '1';
    sidebar.addEventListener('click', (e) => {
      if (e.target.closest('.nav-item') && window.innerWidth <= 768) closeSidebar();
    });
  }

  const headerUser = header.querySelector('.header-user');
  const dropdown = document.getElementById('profileDropdown');

  headerUser.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdown.classList.toggle('open');
  });

  if (_docClickHandler) document.removeEventListener('click', _docClickHandler);
  _docClickHandler = (e) => {
    if (!e.target.closest('.header-search')) searchResults.classList.remove('visible');
    if (!headerUser.contains(e.target) && dropdown.classList.contains('open')) dropdown.classList.remove('open');
  };
  document.addEventListener('click', _docClickHandler);

  document.getElementById('logoutBtn').addEventListener('click', async (e) => {
    e.stopPropagation();
    addLog('logout', 'user', loggedUser?.id, `${userName} saiu do sistema`);
    try { await flushSync(); } catch { /* segue logout */ }
    logoutUser();
    window.location.hash = '#/';
    window.location.reload();
  });
}
