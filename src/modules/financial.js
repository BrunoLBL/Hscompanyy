import { icon } from '../utils/icons.js';
import { formatCurrency, formatDate, escapeHTML, localDateStr, toLocalDateKey, chartColors } from '../utils/helpers.js';
import { getTransactions, saveTransaction, deleteTransaction, getPatients } from '../modules/store.js';
import { openModal, closeAllModals } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { paginate, renderPagination, bindPagination } from '../components/pagination.js';
import { Chart, registerables } from 'chart.js';
Chart.register(...registerables);

let charts = [];
let filterType = 'all';
let filterPeriod = 'month';
let filterStatus = 'all';
let currentPage = 1;

function getPeriodRange(period, now = new Date()) {
  const brasiliaDateStr = localDateStr(now);
  if (period === 'day') {
    return { start: brasiliaDateStr, end: brasiliaDateStr };
  }
  if (period === 'month') {
    const monthPrefix = brasiliaDateStr.substring(0, 7);
    return { start: `${monthPrefix}-01`, end: `${monthPrefix}-31` };
  }
  if (period === 'week') {
    const [bYear, bMonth, bDay] = brasiliaDateStr.split('-').map(Number);
    const today = new Date(bYear, bMonth - 1, bDay);
    const day = today.getDay();
    const diffToMonday = day === 0 ? 6 : day - 1; // Segunda-feira
    const startOfWeek = new Date(today);
    startOfWeek.setDate(today.getDate() - diffToMonday);
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 6); // Domingo
    return { start: localDateStr(startOfWeek), end: localDateStr(endOfWeek) };
  }
  return null;
}

function matchesPeriod(txDate, period, now = new Date()) {
  if (period === 'all') return true;
  const dateKey = toLocalDateKey(txDate);
  if (!dateKey) return false;
  const range = getPeriodRange(period, now);
  if (!range) return true;
  return dateKey >= range.start && dateKey <= range.end;
}

function compareTransactionsDesc(a, b) {
  const da = toLocalDateKey(a.date);
  const db = toLocalDateKey(b.date);
  if (da !== db) return db.localeCompare(da);
  const ta = new Date(a.createdAt || a.updatedAt || 0).getTime() || 0;
  const tb = new Date(b.createdAt || b.updatedAt || 0).getTime() || 0;
  if (ta !== tb) return tb - ta;
  return String(b.id || '').localeCompare(String(a.id || ''));
}

export function renderFinancial(container) {
  charts.forEach(c => c.destroy()); charts = [];
  const transactions = getTransactions();
  const now = new Date();

  // Filter by period (usando chave local normalizada para funcionar com YYYY-MM-DD e ISO)
  let filtered = transactions.filter(t => matchesPeriod(t.date, filterPeriod, now));
  if (filterType !== 'all') filtered = filtered.filter(t => t.type === filterType);
  if (filterStatus !== 'all') filtered = filtered.filter(t => t.status === filterStatus);

  // Ordenação determinística: data mais recente -> horário de criação mais recente no topo
  filtered.sort(compareTransactionsDesc);

  const totalIncome = filtered.filter(t => t.type === 'income').reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const totalExpense = filtered.filter(t => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const balance = totalIncome - totalExpense;

  // Paginação inteligente (evita o bug de acumular dezenas de botões)
  const pgInfo = paginate(filtered, currentPage, 25);
  currentPage = pgInfo.page;
  const pageData = pgInfo.pageItems;

  container.innerHTML = `
    <div class="page-title-bar">
      <div><h2>Financeiro</h2><p>Controle financeiro da clínica</p></div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-primary" id="addIncomeBtn">${icon('trendUp',16)} Receita</button>
        <button class="btn btn-danger" id="addExpenseBtn">${icon('trendDown',16)} Despesa</button>
      </div>
    </div>

    <div class="financial-summary">
      <div class="card fin-card income"><span>Receitas</span><h3>${formatCurrency(totalIncome)}</h3></div>
      <div class="card fin-card expense"><span>Despesas</span><h3>${formatCurrency(totalExpense)}</h3></div>
      <div class="card fin-card balance"><span>Saldo</span><h3>${formatCurrency(balance)}</h3></div>
    </div>

    <div style="display:grid;grid-template-columns:2fr 1fr;gap:20px;margin-bottom:24px">
      <div class="card chart-card"><h4>Fluxo de Caixa Mensal</h4><div class="chart-canvas-wrap"><canvas id="finFlowChart"></canvas></div></div>
      <div class="card chart-card"><h4>Despesas por Categoria</h4><div class="chart-canvas-wrap"><canvas id="finCatChart"></canvas></div></div>
    </div>

    <div class="card">
      <div class="list-header">
        <h4 style="font-weight:600">Lançamentos</h4>
        <div class="filter-group">
          <select id="finPeriod">
            <option value="all" ${filterPeriod==='all'?'selected':''}>Todo período</option>
            <option value="month" ${filterPeriod==='month'?'selected':''}>Este mês</option>
            <option value="week" ${filterPeriod==='week'?'selected':''}>Esta semana</option>
            <option value="day" ${filterPeriod==='day'?'selected':''}>Hoje</option>
          </select>
          <select id="finType">
            <option value="all" ${filterType==='all'?'selected':''}>Todos Tipos</option>
            <option value="income" ${filterType==='income'?'selected':''}>Receitas</option>
            <option value="expense" ${filterType==='expense'?'selected':''}>Despesas</option>
          </select>
          <select id="finStatus">
            <option value="all" ${filterStatus==='all'?'selected':''}>Todos Status</option>
            <option value="paid" ${filterStatus==='paid'?'selected':''}>Pagos</option>
            <option value="pending" ${filterStatus==='pending'?'selected':''}>Pendentes</option>
          </select>
        </div>
      </div>
      ${filtered.length === 0 ? '<div class="empty-state"><h3>Nenhum lançamento</h3></div>' : `
      <table class="data-table"><thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Paciente</th><th>Método</th><th>Valor</th><th>Status</th><th>Ações</th></tr></thead>
      <tbody>${pageData.map(t=>`
        <tr>
          <td>${formatDate(t.date)}</td>
          <td style="font-weight:500">${escapeHTML(t.description)}</td>
          <td><span style="font-size:.78rem">${escapeHTML(t.category||'-')}</span></td>
          <td>${t.patientName?`<span style="cursor:pointer;color:var(--primary)" onclick="location.hash='#/prontuario/${t.patientId}'">${escapeHTML(t.patientName)}</span>`:'-'}</td>
          <td style="font-size:.82rem">${escapeHTML(t.method||'-')}</td>
          <td style="font-weight:700;color:${t.type==='income'?'var(--accent)':'var(--accent-danger)'}">${t.type==='income'?'+':'−'} ${formatCurrency(t.amount)}</td>
          <td><span class="status-badge status-${t.status==='paid'?'completed':'pending'}">${t.status==='paid'?'Pago':'Pendente'}</span></td>
          <td><div class="action-cell">
            ${t.status!=='paid'?`<button title="Confirmar pagamento" data-confirm="${t.id}" style="color:var(--accent);border-color:var(--accent)">${icon('check',14)}</button>`:''}
            <button title="Excluir" data-del="${t.id}">${icon('trash',14)}</button>
          </div></td>
        </tr>`).join('')}</tbody></table>
        
        ${renderPagination(pgInfo, 'financial', 'lançamentos')}
      `}
    </div>
  `;

  // Events
  document.getElementById('addIncomeBtn').onclick = () => openTransactionForm('income', container);
  document.getElementById('addExpenseBtn').onclick = () => openTransactionForm('expense', container);
  document.getElementById('finPeriod').onchange = e => { filterPeriod = e.target.value; currentPage = 1; renderFinancial(container); };
  document.getElementById('finType').onchange = e => { filterType = e.target.value; currentPage = 1; renderFinancial(container); };
  document.getElementById('finStatus').onchange = e => { filterStatus = e.target.value; currentPage = 1; renderFinancial(container); };

  // Liga eventos da nova paginação
  bindPagination(container, 'financial', (newPage) => {
    currentPage = newPage;
    renderFinancial(container);
  });

  container.querySelectorAll('[data-confirm]').forEach(b => b.onclick = () => {
    if (confirm('Confirmar pagamento deste lançamento?')) {
      const tx = getTransactions().find(t => t.id === b.dataset.confirm);
      if (tx) {
        saveTransaction({ ...tx, status: 'paid' });
        toast.success('Pagamento confirmado!');
        renderFinancial(container);
      }
    }
  });

  container.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (confirm('Excluir lançamento?')) { deleteTransaction(b.dataset.del); toast.success('Excluído'); renderFinancial(container); }
  });

  // Charts
  const months = []; const incArr = []; const expArr = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(d.toLocaleDateString('pt-BR', { month: 'short' }));
    const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const mt = transactions.filter(t => toLocalDateKey(t.date).startsWith(monthStr));
    incArr.push(mt.filter(t => t.type === 'income').reduce((s, t) => s + (Number(t.amount) || 0), 0));
    expArr.push(mt.filter(t => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0));
  }

  const ctx1 = document.getElementById('finFlowChart');
  if (ctx1) {
    charts.push(new Chart(ctx1, {
      type: 'line', data: {
        labels: months,
        datasets: [
          { label: 'Receitas', data: incArr, borderColor: '#00C48C', backgroundColor: 'rgba(0,196,140,.1)', fill: true, tension: .4, borderWidth: 2 },
          { label: 'Despesas', data: expArr, borderColor: '#E74C3C', backgroundColor: 'rgba(231,76,60,.1)', fill: true, tension: .4, borderWidth: 2 }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, font: { family: 'Inter', size: 11 } } } },
        scales: { y: { beginAtZero: true, grid: { color: 'rgba(0,0,0,.04)' } }, x: { grid: { display: false } } } }
    }));
  }

  const cats = {};
  transactions.filter(t => t.type === 'expense').forEach(t => { cats[t.category || 'Outros'] = (cats[t.category || 'Outros'] || 0) + (Number(t.amount) || 0); });
  const catKeys = Object.keys(cats);
  const ctx2 = document.getElementById('finCatChart');
  if (ctx2) {
    charts.push(new Chart(ctx2, {
      type: 'doughnut', data: { labels: catKeys, datasets: [{ data: Object.values(cats), backgroundColor: chartColors(catKeys.length), borderWidth: 0 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, font: { family: 'Inter', size: 11 } } } } }
    }));
  }
}

function openTransactionForm(type, parentContainer) {
  const patients = getPatients();
  const cats = type === 'income' ? ['Procedimento','Convênio','Outros'] : ['Material','Aluguel','Salário','Marketing','Manutenção','Equipamento','Outros'];
  const methods = ['PIX','Cartão Crédito','Cartão Débito','Dinheiro','Boleto','Convênio'];

  // Track selected patient for autocomplete
  let selectedPatientId = null;
  let isSubmitting = false;

  const modal = openModal({
    title: type === 'income' ? 'Nova Receita' : 'Nova Despesa',
    content: `
      <div class="form-row">
        <div class="form-group"><label>Valor (R$) *</label><input type="number" id="txAmount" step="0.01" min="0.01"/></div>
        <div class="form-group"><label>Data *</label><input type="date" id="txDate" value="${localDateStr()}"/></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Descrição *</label><input type="text" id="txDesc"/></div>
        <div class="form-group"><label>Categoria</label>
          <select id="txCat">${cats.map(c => `<option>${c}</option>`).join('')}</select></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Forma de Pagamento</label>
          <select id="txMethod">${methods.map(m => `<option>${m}</option>`).join('')}</select></div>
        ${type === 'income' ? `<div class="form-group"><label>Paciente</label>
          <div class="autocomplete-wrapper" id="patientAutocomplete">
            <input type="text" id="txPatientSearch" placeholder="Pesquisar paciente..." autocomplete="off"/>
            <input type="hidden" id="txPatient" value=""/>
            <div class="autocomplete-dropdown" id="patientDropdown"></div>
          </div></div>` : '<div></div>'}
      </div>
      <div class="form-group"><label>Status</label>
        <select id="txStatus"><option value="paid">Pago</option><option value="pending">Pendente</option></select></div>
    `,
    footer: `<button class="btn btn-secondary" id="cancelTxBtn">Cancelar</button>
      <button class="btn btn-primary" id="saveTxBtn">Salvar</button>`
  });

  modal.querySelector('#cancelTxBtn').onclick = () => modal.remove();

  // Setup patient autocomplete
  const searchInput = modal.querySelector('#txPatientSearch');
  const hiddenInput = modal.querySelector('#txPatient');
  const dropdown = modal.querySelector('#patientDropdown');

  if (searchInput && dropdown) {
    const renderDropdownItems = (query) => {
      const q = query.toLowerCase().trim();
      let matches = patients;
      if (q.length > 0) {
        matches = patients.filter(p => p.name && p.name.toLowerCase().includes(q));
      }

      if (matches.length === 0) {
        dropdown.innerHTML = '<div class="autocomplete-item autocomplete-empty">Nenhum paciente encontrado</div>';
        dropdown.classList.add('open');
        return;
      }

      dropdown.innerHTML = matches.slice(0, 30).map(p => `
        <div class="autocomplete-item" data-id="${p.id}" data-name="${escapeHTML(p.name)}">
          <span class="autocomplete-item-name">${escapeHTML(p.name)}</span>
          ${p.phone ? `<span class="autocomplete-item-detail">${escapeHTML(p.phone)}</span>` : ''}
        </div>
      `).join('');
      dropdown.classList.add('open');

      dropdown.querySelectorAll('.autocomplete-item[data-id]').forEach(item => {
        item.addEventListener('click', () => {
          selectedPatientId = item.dataset.id;
          searchInput.value = item.dataset.name;
          hiddenInput.value = item.dataset.id;
          dropdown.classList.remove('open');
          dropdown.innerHTML = '';
        });
      });
    };

    searchInput.addEventListener('input', () => {
      selectedPatientId = null;
      hiddenInput.value = '';
      const q = searchInput.value;
      if (q.length === 0) {
        dropdown.classList.remove('open');
        dropdown.innerHTML = '';
        return;
      }
      renderDropdownItems(q);
    });

    searchInput.addEventListener('focus', () => {
      if (searchInput.value.length > 0) {
        renderDropdownItems(searchInput.value);
      }
    });

    // Fecha o dropdown ao clicar fora (sem apagar se o usuário clicou em Salvar)
    document.addEventListener('click', function _closeDropdown(e) {
      if (!document.body.contains(modal)) {
        document.removeEventListener('click', _closeDropdown);
        return;
      }
      if (!e.target.closest('#patientAutocomplete') && !e.target.closest('#saveTxBtn')) {
        dropdown.classList.remove('open');
        if (!selectedPatientId && searchInput.value.trim()) {
          const exact = patients.find(p => p.name && p.name.toLowerCase().trim() === searchInput.value.toLowerCase().trim());
          if (exact) {
            selectedPatientId = exact.id;
            hiddenInput.value = exact.id;
            searchInput.value = exact.name;
          } else {
            searchInput.value = '';
            hiddenInput.value = '';
          }
        }
      }
    });
  }

  modal.querySelector('#saveTxBtn').onclick = () => {
    if (isSubmitting) return;

    const amount = Number(modal.querySelector('#txAmount').value);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Informe um valor válido maior que zero');
      return;
    }

    const dateVal = modal.querySelector('#txDate').value;
    if (!dateVal) {
      toast.error('Informe a data do lançamento');
      return;
    }

    const patientEl = modal.querySelector('#txPatient');
    let patientId = patientEl ? patientEl.value : null;
    if (!patientId && searchInput && searchInput.value.trim()) {
      const exact = patients.find(p => p.name && p.name.toLowerCase().trim() === searchInput.value.toLowerCase().trim());
      if (exact) patientId = exact.id;
    }
    const patient = patientId ? patients.find(p => p.id === patientId) : null;
    const status = modal.querySelector('#txStatus').value;

    const doSave = () => {
      if (isSubmitting) return;
      isSubmitting = true;
      const saveBtn = modal.querySelector('#saveTxBtn');
      if (saveBtn) saveBtn.disabled = true;

      saveTransaction({
        type,
        amount,
        date: dateVal,
        description: modal.querySelector('#txDesc').value.trim() || (type === 'income' ? 'Receita' : 'Despesa'),
        category: modal.querySelector('#txCat').value,
        method: modal.querySelector('#txMethod').value,
        patientId: patient ? patient.id : null,
        patientName: patient ? patient.name : null,
        status
      });

      // Garante que o novo lançamento apareça imediatamente no topo da página 1
      currentPage = 1;
      let filterAdjusted = false;
      if (filterType !== 'all' && filterType !== type) { filterType = 'all'; filterAdjusted = true; }
      if (filterStatus !== 'all' && filterStatus !== status) { filterStatus = 'all'; filterAdjusted = true; }
      if (!matchesPeriod(dateVal, filterPeriod, new Date())) { filterPeriod = 'all'; filterAdjusted = true; }

      closeAllModals();
      toast.success(filterAdjusted ? 'Lançamento salvo! Filtro ajustado para exibir o novo registro.' : 'Lançamento salvo!');
      renderFinancial(parentContainer);
    };

    // Check for pending transactions when saving an income linked to a patient
    if (type === 'income' && patientId && patient) {
      const allTransactions = getTransactions();
      const pendingTx = allTransactions.filter(t => t.patientId === patientId && t.status === 'pending');

      if (pendingTx.length > 0) {
        const pendingTotal = pendingTx.reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
        const confirmModal = openModal({
          title: '⚠️ Pendência Encontrada',
          content: `
            <div style="text-align:center;padding:8px 0;">
              <div style="width:64px;height:64px;border-radius:50%;background:rgba(245,166,35,0.12);display:flex;align-items:center;justify-content:center;margin:0 auto 16px;">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#F5A623" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                  <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
                </svg>
              </div>
              <h4 style="margin:0 0 8px;font-size:1.1rem;font-weight:600;color:var(--text);">Paciente com Receita Pendente</h4>
              <p style="color:var(--text-secondary);margin:0 0 16px;font-size:.92rem;line-height:1.5;">
                O paciente <strong style="color:var(--text)">${escapeHTML(patient.name)}</strong> possui
                <strong style="color:#F5A623">${pendingTx.length} receita${pendingTx.length > 1 ? 's' : ''} pendente${pendingTx.length > 1 ? 's' : ''}</strong>
                no valor total de <strong style="color:#F5A623">${formatCurrency(pendingTotal)}</strong>.
              </p>
              <p style="color:var(--text-secondary);margin:0;font-size:.88rem;">Deseja continuar e lançar esta receita mesmo assim?</p>
            </div>
          `,
          footer: `
            <button class="btn btn-secondary" id="cancelPendingBtn">Cancelar</button>
            <button class="btn btn-primary" id="confirmPendingBtn" style="background:var(--accent-warning,#F5A623);border-color:var(--accent-warning,#F5A623);">Sim, Lançar</button>
          `
        });

        confirmModal.querySelector('#cancelPendingBtn').onclick = () => {
          confirmModal.remove();
        };
        confirmModal.querySelector('#confirmPendingBtn').onclick = () => {
          confirmModal.remove();
          doSave();
        };
        return;
      }
    }

    doSave();
  };
}
