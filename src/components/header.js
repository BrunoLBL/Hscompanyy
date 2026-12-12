import { icon } from '../utils/icons.js';
import { getPatients, getLoggedUser, logoutUser, addLog, getInventoryNotifications, flushSync } from '../modules/store.js';
import { navigate } from '../modules/router.js';
import { debounce, escapeHTML } from '../utils/helpers.js';
import { toast } from './toast.js';

let _docClickHandler = null;

export function renderHeader() {
  const header = document.getElementById('top-header');
  if (!header) return;
  const loggedUser = getLoggedUser();
  const userName = loggedUser?.name || 'Usuário';
  const userRole = loggedUser?.role === 'admin' ? 'Administrador' : loggedUser?.role === 'recepcao' ? 'Recepção' : 'Dentista';
  const currentAvatar = userName.substring(0, 1).toUpperCase();

  // Conta notificações de estoque pendentes
  const pendingNotifs = getInventoryNotifications().filter(n => n.status === 'pending').length;

  header.innerHTML = `
    <div class="header-left">
      <button class="header-btn mobile-menu-btn" id="mobileMenuBtn">${icon('menu')}</button>
      <div class="header-search">
        ${icon('search',18)}
        <input type="text" id="globalSearch" placeholder="Buscar pacientes, procedimentos..." autocomplete="off"/>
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

  // Botão de notificações (leva para o estoque quando há notificações dos dentistas)
  const notifBtn = document.getElementById('notifBtn');
  if (notifBtn) {
    notifBtn.addEventListener('click', () => {
      const count = getInventoryNotifications().filter(n => n.status === 'pending').length;
      if (count > 0) {
        navigate('/estoque');
      } else {
        toast.info('Nenhuma notificação pendente no momento.');
      }
    });
  }

  // Search
  const searchInput = document.getElementById('globalSearch');
  const searchResults = document.getElementById('searchResults');

  searchInput.addEventListener('input', debounce((e) => {
    const q = e.target.value.toLowerCase().trim();
    if (q.length < 2) { searchResults.classList.remove('visible'); return; }
    const patients = getPatients().filter(p => (p.name && p.name.toLowerCase().includes(q)) || (p.cpf && p.cpf.includes(q)));
    if (patients.length === 0) {
      searchResults.innerHTML = '<div class="search-result-item" style="color:var(--text-muted)">Nenhum resultado encontrado</div>';
    } else {
      searchResults.innerHTML = patients.slice(0, 8).map(p => `
        <div class="search-result-item" data-id="${p.id}">
          <div class="patient-avatar" style="width:32px;height:32px;font-size:.7rem">${escapeHTML((p.name || '?').split(' ').filter(Boolean).map(w=>w[0]).slice(0,2).join(''))}</div>
          <div><div style="font-weight:600;font-size:.82rem">${escapeHTML(p.name)}</div>
          <div style="font-size:.7rem;color:var(--text-muted)">${escapeHTML(p.phone||'')}</div></div>
        </div>
      `).join('');
    }
    searchResults.classList.add('visible');
  }, 200));

  searchResults.addEventListener('click', e => {
    const item = e.target.closest('.search-result-item');
    if (item && item.dataset.id) {
      navigate('/prontuario/' + item.dataset.id);
      searchResults.classList.remove('visible');
      searchInput.value = '';
    }
  });

  // Mobile menu with backdrop overlay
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
      if (e.target.closest('.nav-item') && window.innerWidth <= 768) {
        closeSidebar();
      }
    });
  }

  // Profile dropdown toggle
  const headerUser = header.querySelector('.header-user');
  const dropdown = document.getElementById('profileDropdown');

  headerUser.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdown.classList.toggle('open');
  });

  // Listener global único (sem vazamento se renderHeader for chamado novamente)
  if (_docClickHandler) {
    document.removeEventListener('click', _docClickHandler);
  }
  _docClickHandler = (e) => {
    if (!e.target.closest('.header-search')) searchResults.classList.remove('visible');
    if (!headerUser.contains(e.target) && dropdown.classList.contains('open')) {
      dropdown.classList.remove('open');
    }
  };
  document.addEventListener('click', _docClickHandler);

  // Logout: aguarda flushSync antes do reload para não perder lançamentos recentes!
  document.getElementById('logoutBtn').addEventListener('click', async (e) => {
    e.stopPropagation();
    addLog('logout', 'user', loggedUser?.id, `${userName} saiu do sistema`);
    try {
      await flushSync();
    } catch { /* prossegue com logout mesmo offline */ }
    logoutUser();
    window.location.hash = '#/';
    window.location.reload();
  });
}
