import { icon } from '../utils/icons.js';
import { formatCurrency, formatDate, escapeHTML, localDateStr, toLocalDateKey, parseLocalDate, chartColors, debounce, generateId } from '../utils/helpers.js';
import { getTransactions, saveTransaction, saveTransactionBatch, deleteTransaction, getPatients, getPatient, getTreatments, getData, getClinicInfo } from '../modules/store.js';
import { openModal, closeAllModals } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { paginate, renderPagination, bindPagination } from '../components/pagination.js';
import { exportCSV, printReceipt, printFinancialReport } from '../utils/print.js';
import { Chart, registerables } from 'chart.js';
Chart.register(...registerables);

let charts = [];
let filterType = 'all';
let filterPeriod = 'month';
let filterStatus = 'all';
let filterMethod = 'all';
let filterDentist = 'all';
let searchTerm = '';
let customStart = '';
let customEnd = '';
let currentPage = 1;

export const PAYMENT_METHODS = ['PIX', 'Cartão Crédito', 'Cartão Débito', 'Dinheiro', 'Boleto', 'Convênio'];

function getPeriodRange(period, now = new Date()) {
  const todayStr = localDateStr(now);
  if (period === 'day') {
    return { start: todayStr, end: todayStr, label: `Hoje (${formatDate(todayStr)})` };
  }
  if (period === 'month') {
    const monthPrefix = todayStr.substring(0, 7);
    return { start: `${monthPrefix}-01`, end: `${monthPrefix}-31`, label: 'Este mês' };
  }
  if (period === 'last_month') {
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const pStr = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    return { start: `${pStr}-01`, end: `${pStr}-31`, label: 'Mês passado' };
  }
  if (period === 'week') {
    const [bYear, bMonth, bDay] = todayStr.split('-').map(Number);
    const today = new Date(bYear, bMonth - 1, bDay);
    const day = today.getDay();
    const diffToMonday = day === 0 ? 6 : day - 1;
    const startOfWeek = new Date(today);
    startOfWeek.setDate(today.getDate() - diffToMonday);
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 6);
    const s = localDateStr(startOfWeek);
    const e = localDateStr(endOfWeek);
    return { start: s, end: e, label: `Esta semana (${formatDate(s)} a ${formatDate(e)})` };
  }
  if (period === 'custom') {
    const s = customStart || '0000-01-01';
    const e = customEnd || '9999-12-31';
    return { start: s, end: e, label: `${customStart ? formatDate(customStart) : 'Início'} até ${customEnd ? formatDate(customEnd) : 'Hoje'}` };
  }
  return { start: '', end: '', label: 'Todo período' };
}

function matchesPeriod(txDate, period, now = new Date()) {
  if (period === 'all') return true;
  const dateKey = toLocalDateKey(txDate);
  if (!dateKey) return false;
  const range = getPeriodRange(period, now);
  if (!range.start && !range.end) return true;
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
  const dentists = getData().settings?.dentists || [];
  const now = new Date();
  const periodInfo = getPeriodRange(filterPeriod, now);

  // Filtragem completa
  let filtered = transactions.filter(t => matchesPeriod(t.date, filterPeriod, now));
  if (filterType !== 'all') filtered = filtered.filter(t => t.type === filterType);
  if (filterStatus !== 'all') filtered = filtered.filter(t => t.status === filterStatus);
  if (filterMethod !== 'all') filtered = filtered.filter(t => (t.method || '') === filterMethod);
  if (filterDentist !== 'all') filtered = filtered.filter(t => (t.dentist || '') === filterDentist);
  if (searchTerm.trim()) {
    const q = searchTerm.toLowerCase().trim();
    filtered = filtered.filter(t =>
      (t.description && t.description.toLowerCase().includes(q)) ||
      (t.patientName && t.patientName.toLowerCase().includes(q)) ||
      (t.category && t.category.toLowerCase().includes(q)) ||
      (t.dentist && t.dentist.toLowerCase().includes(q))
    );
  }

  filtered.sort(compareTransactionsDesc);

  // Separação Realizado (Caixa Real) vs Pendente (A Receber / A Pagar)
  const paidIncome = filtered.filter(t => t.type === 'income' && t.status === 'paid').reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const pendingIncomeTxs = filtered.filter(t => t.type === 'income' && t.status !== 'paid');
  const pendingIncome = pendingIncomeTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0);

  const paidExpense = filtered.filter(t => t.type === 'expense' && t.status === 'paid').reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const pendingExpenseTxs = filtered.filter(t => t.type === 'expense' && t.status !== 'paid');
  const pendingExpense = pendingExpenseTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0);

  const realBalance = paidIncome - paidExpense;
  const projectedBalance = (paidIncome + pendingIncome) - (paidExpense + pendingExpense);

  // Fechamento por Forma de Pagamento (Receitas PAGAS no período filtrado)
  const byMethodMap = {};
  PAYMENT_METHODS.forEach(m => { byMethodMap[m] = { method: m, amount: 0, count: 0 }; });
  filtered.filter(t => t.type === 'income' && t.status === 'paid').forEach(t => {
    const key = t.method || 'Outros';
    if (!byMethodMap[key]) byMethodMap[key] = { method: key, amount: 0, count: 0 };
    byMethodMap[key].amount += Number(t.amount) || 0;
    byMethodMap[key].count += 1;
  });
  const byMethodList = Object.values(byMethodMap).filter(m => m.count > 0).sort((a, b) => b.amount - a.amount);

  const pgInfo = paginate(filtered, currentPage, 25);
  currentPage = pgInfo.page;
  const pageData = pgInfo.pageItems;

  container.innerHTML = `
    <div class="page-title-bar">
      <div>
        <h2>Financeiro</h2>
        <p>Caixa real, contas a receber e fechamento por forma de pagamento · <strong>${escapeHTML(periodInfo.label)}</strong></p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-secondary btn-sm" id="exportCsvBtn" title="Exportar lançamentos filtrados para Excel/CSV">${icon('download',14)} Excel (CSV)</button>
        <button class="btn btn-secondary btn-sm" id="printCashCloseBtn" title="Imprimir fechamento de caixa em PDF">${icon('printer',14)} Fechamento PDF</button>
        <button class="btn btn-primary" id="addIncomeBtn">${icon('trendUp',16)} Receita</button>
        <button class="btn btn-danger" id="addExpenseBtn">${icon('trendDown',16)} Despesa</button>
      </div>
    </div>

    <!-- KPIs Separando Caixa Real vs Pendente -->
    <div class="fin-kpi-grid">
      <div class="card fin-card income">
        <span>Recebido (Caixa Real)</span>
        <h3>${formatCurrency(paidIncome)}</h3>
        <small class="fin-card-sub">Somente receitas pagas</small>
      </div>
      <div class="card fin-card pending-inc">
        <span>A Receber (Pendente)</span>
        <h3>${formatCurrency(pendingIncome)}</h3>
        <small class="fin-card-sub">${pendingIncomeTxs.length} título${pendingIncomeTxs.length !== 1 ? 's' : ''} em aberto</small>
      </div>
      <div class="card fin-card expense">
        <span>Despesas Pagas</span>
        <h3>${formatCurrency(paidExpense)}</h3>
        <small class="fin-card-sub">${pendingExpenseTxs.length > 0 ? `+ ${formatCurrency(pendingExpense)} a pagar` : 'Sem despesas pendentes'}</small>
      </div>
      <div class="card fin-card balance">
        <span>Saldo Real em Caixa</span>
        <h3 style="color:${realBalance >= 0 ? 'var(--primary)' : 'var(--accent-danger)'}">${formatCurrency(realBalance)}</h3>
        <small class="fin-card-sub">Projetado: ${formatCurrency(projectedBalance)}</small>
      </div>
    </div>

    <!-- Fechamento por Forma de Pagamento -->
    <div class="card" style="margin-bottom:24px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px">
        <h4 style="font-weight:600;display:flex;align-items:center;gap:8px;margin:0">
          ${icon('dollar', 16)} Fechamento por Forma de Pagamento (Receitas Pagas)
        </h4>
        <span style="font-size:.78rem;color:var(--text-muted)">Total conferido: <strong style="color:var(--accent)">${formatCurrency(paidIncome)}</strong></span>
      </div>
      ${byMethodList.length === 0 ? `
        <div style="font-size:.84rem;color:var(--text-muted);padding:10px 0">Nenhum recebimento pago no filtro selecionado.</div>
      ` : `
        <div class="fin-method-grid">
          ${byMethodList.map(m => {
            const pct = paidIncome > 0 ? Math.round((m.amount / paidIncome) * 100) : 0;
            return `
              <div class="fin-method-pill ${filterMethod === m.method ? 'active' : ''}" data-quick-method="${escapeHTML(m.method)}" title="Clique para filtrar por ${escapeHTML(m.method)}">
                <div class="fin-method-pill-top">
                  <span class="fin-method-name">${escapeHTML(m.method)}</span>
                  <span class="fin-method-pct">${pct}%</span>
                </div>
                <div class="fin-method-val">${formatCurrency(m.amount)}</div>
                <div class="fin-method-bar"><div class="fin-method-bar-fill" style="transform:scaleX(${pct / 100})"></div></div>
                <div class="fin-method-cnt">${m.count} recebimento${m.count !== 1 ? 's' : ''}</div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>

    <div style="display:grid;grid-template-columns:2fr 1fr;gap:20px;margin-bottom:24px">
      <div class="card chart-card"><h4>Fluxo de Caixa Mensal (Realizado)</h4><div class="chart-canvas-wrap"><canvas id="finFlowChart"></canvas></div></div>
      <div class="card chart-card"><h4>Despesas por Categoria</h4><div class="chart-canvas-wrap"><canvas id="finCatChart"></canvas></div></div>
    </div>

    <div class="card">
      <div class="list-header" style="flex-direction:column;align-items:stretch;gap:12px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
          <h4 style="font-weight:600;margin:0">Lançamentos (${filtered.length})</h4>
          <div class="header-search" style="position:relative;max-width:300px;width:100%">
            ${icon('search',15)}
            <input type="text" id="finSearch" placeholder="Buscar paciente, descrição, dentista..." value="${escapeHTML(searchTerm)}" style="width:100%"/>
          </div>
        </div>
        <div class="filter-group" style="flex-wrap:wrap">
          <select id="finPeriod">
            <option value="day" ${filterPeriod==='day'?'selected':''}>Hoje</option>
            <option value="week" ${filterPeriod==='week'?'selected':''}>Esta semana</option>
            <option value="month" ${filterPeriod==='month'?'selected':''}>Este mês</option>
            <option value="last_month" ${filterPeriod==='last_month'?'selected':''}>Mês passado</option>
            <option value="all" ${filterPeriod==='all'?'selected':''}>Todo período</option>
            <option value="custom" ${filterPeriod==='custom'?'selected':''}>Período personalizado</option>
          </select>
          ${filterPeriod === 'custom' ? `
            <input type="date" id="finCustomStart" value="${customStart}" title="Data inicial" style="padding:6px 8px;border-radius:var(--radius-sm);border:1px solid var(--border);font-size:.82rem"/>
            <input type="date" id="finCustomEnd" value="${customEnd}" title="Data final" style="padding:6px 8px;border-radius:var(--radius-sm);border:1px solid var(--border);font-size:.82rem"/>
          ` : ''}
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
          <select id="finMethod">
            <option value="all" ${filterMethod==='all'?'selected':''}>Todas Formas</option>
            ${PAYMENT_METHODS.map(m => `<option value="${m}" ${filterMethod===m?'selected':''}>${m}</option>`).join('')}
          </select>
          <select id="finDentist">
            <option value="all" ${filterDentist==='all'?'selected':''}>Todos Dentistas</option>
            ${dentists.map(d => `<option value="${escapeHTML(d.name)}" ${filterDentist===d.name?'selected':''}>${escapeHTML(d.name)}</option>`).join('')}
          </select>
          ${(filterType !== 'all' || filterStatus !== 'all' || filterMethod !== 'all' || filterDentist !== 'all' || searchTerm) ? `
            <button type="button" class="btn btn-secondary btn-sm" id="clearFinFiltersBtn">Limpar filtros</button>
          ` : ''}
        </div>
      </div>

      ${filtered.length === 0 ? '<div class="empty-state"><h3>Nenhum lançamento encontrado</h3><p>Ajuste os filtros ou registre uma nova receita/despesa.</p></div>' : `
      <div style="overflow-x:auto">
        <table class="data-table"><thead><tr><th>Data</th><th>Descrição</th><th>Paciente / Dentista</th><th>Método</th><th>Valor</th><th>Status</th><th>Ações</th></tr></thead>
        <tbody>${pageData.map(t => {
          const isOverdue = t.status !== 'paid' && toLocalDateKey(t.date) && toLocalDateKey(t.date) < localDateStr(now);
          return `
          <tr>
            <td style="white-space:nowrap">${formatDate(t.date)}</td>
            <td>
              <div style="font-weight:500">${escapeHTML(t.description)}</div>
              <div style="font-size:.72rem;color:var(--text-muted)">${escapeHTML(t.category || '-')}</div>
            </td>
            <td>
              ${t.patientName ? `<div><span style="cursor:pointer;color:var(--primary);font-weight:500" onclick="location.hash='#/prontuario/${t.patientId}'">${escapeHTML(t.patientName)}</span></div>` : '<div style="color:var(--text-muted)">—</div>'}
              ${t.dentist ? `<div style="font-size:.72rem;color:var(--text-muted)">${escapeHTML(t.dentist)}</div>` : ''}
            </td>
            <td style="font-size:.82rem">${escapeHTML(t.method||'-')}</td>
            <td style="font-weight:700;white-space:nowrap;color:${t.type==='income'?'var(--accent)':'var(--accent-danger)'}">${t.type==='income'?'+':'−'} ${formatCurrency(t.amount)}</td>
            <td>
              <span class="status-badge status-${t.status==='paid'?'completed':isOverdue?'cancelled':'pending'}">
                ${t.status==='paid'?'Pago':isOverdue?'Vencido':'Pendente'}
              </span>
            </td>
            <td><div class="action-cell">
              ${t.status!=='paid'?`<button title="Confirmar pagamento (Baixa)" data-confirm="${t.id}" style="color:var(--accent);border-color:var(--accent)">${icon('check',14)}</button>`:''}
              ${t.type==='income' && t.status==='paid'?`<button title="Emitir Recibo PDF" data-receipt="${t.id}">${icon('printer',14)}</button>`:''}
              <button title="Editar lançamento" data-edit="${t.id}">${icon('edit',14)}</button>
              <button title="Excluir" data-del="${t.id}">${icon('trash',14)}</button>
            </div></td>
          </tr>`;
        }).join('')}</tbody></table>
      </div>
      ${renderPagination(pgInfo, 'financial', 'lançamentos')}
      `}
    </div>
  `;

  // Events
  document.getElementById('addIncomeBtn').onclick = () => openTransactionForm({ type: 'income', onSaved: () => renderFinancial(container) });
  document.getElementById('addExpenseBtn').onclick = () => openTransactionForm({ type: 'expense', onSaved: () => renderFinancial(container) });

  document.getElementById('finSearch')?.addEventListener('input', debounce(e => {
    searchTerm = e.target.value;
    currentPage = 1;
    renderFinancial(container);
  }, 250));

  document.getElementById('finPeriod').onchange = e => {
    filterPeriod = e.target.value;
    if (filterPeriod === 'custom' && !customStart) {
      customStart = `${localDateStr(now).slice(0, 7)}-01`;
      customEnd = localDateStr(now);
    }
    currentPage = 1;
    renderFinancial(container);
  };
  document.getElementById('finCustomStart')?.addEventListener('change', e => { customStart = e.target.value; currentPage = 1; renderFinancial(container); });
  document.getElementById('finCustomEnd')?.addEventListener('change', e => { customEnd = e.target.value; currentPage = 1; renderFinancial(container); });
  document.getElementById('finType').onchange = e => { filterType = e.target.value; currentPage = 1; renderFinancial(container); };
  document.getElementById('finStatus').onchange = e => { filterStatus = e.target.value; currentPage = 1; renderFinancial(container); };
  document.getElementById('finMethod').onchange = e => { filterMethod = e.target.value; currentPage = 1; renderFinancial(container); };
  document.getElementById('finDentist').onchange = e => { filterDentist = e.target.value; currentPage = 1; renderFinancial(container); };

  document.getElementById('clearFinFiltersBtn')?.addEventListener('click', () => {
    filterType = 'all'; filterStatus = 'all'; filterMethod = 'all'; filterDentist = 'all'; searchTerm = ''; currentPage = 1;
    renderFinancial(container);
  });

  // Clique rápido nos cards de Forma de Pagamento
  container.querySelectorAll('[data-quick-method]').forEach(card => {
    card.onclick = () => {
      const m = card.dataset.quickMethod;
      filterMethod = filterMethod === m ? 'all' : m;
      currentPage = 1;
      renderFinancial(container);
    };
  });

  // Exportar CSV
  document.getElementById('exportCsvBtn').onclick = () => {
    if (filtered.length === 0) { toast.info('Nenhum lançamento para exportar.'); return; }
    exportCSV(
      `financeiro_hscorp_${localDateStr()}.csv`,
      ['Data', 'Tipo', 'Descrição', 'Categoria', 'Paciente', 'Dentista', 'Forma de Pagamento', 'Valor', 'Status'],
      filtered.map(t => [
        formatDate(t.date),
        t.type === 'income' ? 'Receita' : 'Despesa',
        t.description || '',
        t.category || '',
        t.patientName || '',
        t.dentist || '',
        t.method || '',
        Number(t.amount || 0).toFixed(2).replace('.', ','),
        t.status === 'paid' ? 'Pago' : 'Pendente'
      ])
    );
    toast.success('Planilha CSV exportada com sucesso!');
  };

  // Fechamento de Caixa PDF
  document.getElementById('printCashCloseBtn').onclick = () => {
    printFinancialReport({
      title: 'Fechamento de Caixa',
      subtitle: `Período: ${periodInfo.label} · ${filtered.length} lançamentos`,
      clinicInfo: getClinicInfo(),
      summaryItems: [
        { label: 'Recebido (Caixa Real)', value: formatCurrency(paidIncome), color: '#059669' },
        { label: 'A Receber (Pendente)', value: formatCurrency(pendingIncome), color: '#D97706' },
        { label: 'Despesas Pagas', value: formatCurrency(paidExpense), color: '#DC2626' },
        { label: 'Saldo Real em Caixa', value: formatCurrency(realBalance), color: '#1E6FD9' },
      ],
      headers: ['Data', 'Descrição', 'Paciente', 'Dentista', 'Método', 'Status', 'Valor'],
      rows: filtered.map(t => [
        formatDate(t.date),
        t.description || '',
        t.patientName || '-',
        t.dentist || '-',
        t.method || '-',
        t.status === 'paid' ? 'Pago' : 'Pendente',
        `${t.type === 'income' ? '+' : '−'} ${formatCurrency(t.amount)}`
      ])
    });
  };

  bindPagination(container, 'financial', (newPage) => {
    currentPage = newPage;
    renderFinancial(container);
  });

  container.querySelectorAll('[data-confirm]').forEach(b => b.onclick = () => {
    if (confirm('Confirmar pagamento (dar baixa) deste lançamento?')) {
      const tx = getTransactions().find(t => t.id === b.dataset.confirm);
      if (tx) {
        saveTransaction({ ...tx, status: 'paid', paidAt: new Date().toISOString() });
        toast.success('Pagamento confirmado!');
        renderFinancial(container);
      }
    }
  });

  container.querySelectorAll('[data-receipt]').forEach(b => b.onclick = () => {
    const tx = getTransactions().find(t => t.id === b.dataset.receipt);
    if (tx) {
      const pat = tx.patientId ? getPatient(tx.patientId) : null;
      printReceipt(tx, getClinicInfo(), pat);
    }
  });

  container.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const tx = getTransactions().find(t => t.id === b.dataset.edit);
    if (tx) {
      openTransactionForm({ type: tx.type, existing: tx, onSaved: () => renderFinancial(container) });
    }
  });

  container.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (confirm('Excluir este lançamento? Esta ação ficará registrada no Log do Sistema.')) {
      deleteTransaction(b.dataset.del);
      toast.success('Lançamento excluído');
      renderFinancial(container);
    }
  });

  // Gráfico Fluxo de Caixa (Realizado — somente pagos para refletir o caixa real!)
  const months = []; const incArr = []; const expArr = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(d.toLocaleDateString('pt-BR', { month: 'short' }));
    const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const mt = transactions.filter(t => t.status === 'paid' && toLocalDateKey(t.date).startsWith(monthStr));
    incArr.push(mt.filter(t => t.type === 'income').reduce((s, t) => s + (Number(t.amount) || 0), 0));
    expArr.push(mt.filter(t => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0));
  }

  const ctx1 = document.getElementById('finFlowChart');
  if (ctx1) {
    charts.push(new Chart(ctx1, {
      type: 'line', data: {
        labels: months,
        datasets: [
          { label: 'Receitas Pagas', data: incArr, borderColor: '#00C48C', backgroundColor: 'rgba(0,196,140,.1)', fill: true, tension: .4, borderWidth: 2 },
          { label: 'Despesas Pagas', data: expArr, borderColor: '#E74C3C', backgroundColor: 'rgba(231,76,60,.1)', fill: true, tension: .4, borderWidth: 2 }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, font: { family: 'Inter', size: 11 } } } },
        scales: { y: { beginAtZero: true, grid: { color: 'rgba(0,0,0,.04)' } }, x: { grid: { display: false } } } }
    }));
  }

  const cats = {};
  filtered.filter(t => t.type === 'expense').forEach(t => { cats[t.category || 'Outros'] = (cats[t.category || 'Outros'] || 0) + (Number(t.amount) || 0); });
  const catKeys = Object.keys(cats);
  const ctx2 = document.getElementById('finCatChart');
  if (ctx2) {
    charts.push(new Chart(ctx2, {
      type: 'doughnut', data: { labels: catKeys, datasets: [{ data: Object.values(cats), backgroundColor: chartColors(catKeys.length), borderWidth: 0 }] },
      options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, font: { family: 'Inter', size: 11 } } } } }
    }));
  }
}

/**
 * Modal unificado de Lançamento (Criar Único / Parcelado / Misto Split / Editar).
 * Exportado para uso também direto do Prontuário e Tratamentos.
 */
export function openTransactionForm({ type = 'income', existing = null, prefillPatientId = null, prefillTreatmentId = null, prefillDesc = '', prefillAmount = '', prefillDentist = '', onSaved = null } = {}) {
  const isEdit = !!existing;
  const txType = existing ? existing.type : type;
  const patients = getPatients();
  const dentists = getData().settings?.dentists || [];
  const cats = txType === 'income' ? ['Procedimento', 'Convênio', 'Avaliação', 'Ortodontia', 'Implante', 'Outros'] : ['Material', 'Aluguel', 'Salário', 'Repasse Dentista', 'Laboratório', 'Marketing', 'Manutenção', 'Equipamento', 'Outros'];

  let selectedPatientId = existing?.patientId || prefillPatientId || '';
  const prefillPat = selectedPatientId ? patients.find(p => p.id === selectedPatientId) : null;
  let payMode = 'single'; // 'single' | 'installments' | 'split'
  let isSubmitting = false;

  const modal = openModal({
    title: isEdit ? `Editar ${txType === 'income' ? 'Receita' : 'Despesa'}` : (txType === 'income' ? 'Nova Receita' : 'Nova Despesa'),
    size: 'lg',
    content: `
      ${!isEdit && txType === 'income' ? `
        <div class="fin-paymode-tabs" id="payModeTabs" style="margin-bottom:16px">
          <button type="button" class="fin-paymode-btn active" data-pm="single">Pagamento Único</button>
          <button type="button" class="fin-paymode-btn" data-pm="installments">Parcelado (2x–24x)</button>
          <button type="button" class="fin-paymode-btn" data-pm="split">Pagamento Misto (2 formas)</button>
        </div>
      ` : ''}

      <div id="singleAmountRow" class="form-row">
        <div class="form-group"><label id="txAmountLabel">Valor Total (R$) *</label><input type="number" id="txAmount" step="0.01" min="0.01" value="${existing ? existing.amount : prefillAmount}"/></div>
        <div class="form-group"><label id="txDateLabel">Data *</label><input type="date" id="txDate" value="${existing ? toLocalDateKey(existing.date) : localDateStr()}"/></div>
      </div>

      <!-- Painel Parcelamento -->
      <div id="installmentPanel" style="display:none;background:var(--bg-subtle);padding:12px 14px;border-radius:10px;border:1px solid var(--border);margin-bottom:14px">
        <div class="form-row" style="margin-bottom:8px">
          <div class="form-group" style="margin-bottom:0">
            <label>Número de Parcelas</label>
            <input type="number" id="txInstallments" min="2" max="24" value="3"/>
          </div>
          <div class="form-group" style="margin-bottom:0;display:flex;align-items:flex-end">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:8px;font-weight:500">
              <input type="checkbox" id="txFirstPaid" checked />
              1ª parcela paga hoje (entrada)
            </label>
          </div>
        </div>
        <div id="installmentPreview" style="font-size:.8rem;color:var(--primary);font-weight:600"></div>
      </div>

      <!-- Painel Pagamento Misto (Split) -->
      <div id="splitPanel" style="display:none;background:var(--bg-subtle);padding:12px 14px;border-radius:10px;border:1px solid var(--border);margin-bottom:14px">
        <div style="font-size:.78rem;font-weight:700;color:var(--text-secondary);margin-bottom:10px">Divida o pagamento em 2 formas distintas (ex.: Entrada PIX + Cartão Crédito)</div>
        <div class="form-row">
          <div class="form-group"><label>1ª Forma</label><select id="splitMethod1">${PAYMENT_METHODS.map(m => `<option>${m}</option>`).join('')}</select></div>
          <div class="form-group"><label>Valor 1 (R$) *</label><input type="number" id="splitVal1" step="0.01" min="0.01" placeholder="0,00"/></div>
          <div class="form-group"><label>Status 1</label><select id="splitStatus1"><option value="paid">Pago</option><option value="pending">Pendente</option></select></div>
        </div>
        <div class="form-row" style="margin-bottom:4px">
          <div class="form-group"><label>2ª Forma</label><select id="splitMethod2">${PAYMENT_METHODS.map((m, idx) => `<option ${idx===1?'selected':''}>${m}</option>`).join('')}</select></div>
          <div class="form-group"><label>Valor 2 (R$) *</label><input type="number" id="splitVal2" step="0.01" min="0.01" placeholder="0,00"/></div>
          <div class="form-group"><label>Status 2</label><select id="splitStatus2"><option value="paid">Pago</option><option value="pending">Pendente</option></select></div>
        </div>
        <div id="splitPreview" style="font-size:.8rem;color:var(--primary);font-weight:600"></div>
      </div>

      <div class="form-row">
        <div class="form-group"><label>Descrição *</label><input type="text" id="txDesc" value="${escapeHTML(existing?.description || prefillDesc)}" placeholder="Ex: Limpeza, Restauração dente 36..."/></div>
        <div class="form-group"><label>Categoria</label>
          <select id="txCat">${cats.map(c => `<option ${existing?.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
        </div>
      </div>

      <div class="form-row" id="methodStatusRow">
        <div class="form-group" id="txMethodGroup"><label>Forma de Pagamento</label>
          <select id="txMethod">${PAYMENT_METHODS.map(m => `<option ${existing?.method === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
        </div>
        <div class="form-group" id="txStatusGroup"><label>Status</label>
          <select id="txStatus">
            <option value="paid" ${(!existing || existing.status==='paid')?'selected':''}>Pago</option>
            <option value="pending" ${existing?.status==='pending'?'selected':''}>Pendente</option>
          </select>
        </div>
      </div>

      ${txType === 'income' ? `
      <div class="form-row">
        <div class="form-group"><label>Paciente</label>
          <div class="autocomplete-wrapper" id="patientAutocomplete">
            <input type="text" id="txPatientSearch" placeholder="Pesquisar paciente..." value="${escapeHTML(prefillPat?.name || existing?.patientName || '')}" autocomplete="off"/>
            <input type="hidden" id="txPatient" value="${selectedPatientId}"/>
            <div class="autocomplete-dropdown" id="patientDropdown"></div>
          </div>
        </div>
        <div class="form-group"><label>Dentista (para cálculo de repasse)</label>
          <select id="txDentist">
            <option value="">Clínica / Nenhum</option>
            ${dentists.map(d => `<option value="${escapeHTML(d.name)}" ${(existing?.dentist || prefillDentist) === d.name ? 'selected' : ''}>${escapeHTML(d.name)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="form-group" id="txTreatmentGroup" style="display:none">
        <label>Vincular a um Tratamento do Paciente (atualiza saldo automaticamente)</label>
        <select id="txTreatment"><option value="">Nenhum</option></select>
      </div>
      ` : `
      <div class="form-group"><label>Dentista (opcional — ex.: repasse)</label>
        <select id="txDentist">
          <option value="">Nenhum</option>
          ${dentists.map(d => `<option value="${escapeHTML(d.name)}" ${(existing?.dentist || prefillDentist) === d.name ? 'selected' : ''}>${escapeHTML(d.name)}</option>`).join('')}
        </select>
      </div>
      `}
    `,
    footer: `<button class="btn btn-secondary" id="cancelTxBtn">Cancelar</button>
      <button class="btn btn-primary" id="saveTxBtn">${isEdit ? 'Salvar Alterações' : 'Salvar Lançamento'}</button>`
  });

  modal.querySelector('#cancelTxBtn').onclick = () => modal.remove();

  // Atualiza dropdown de tratamentos quando paciente muda
  function refreshPatientTreatments(patId) {
    const grp = modal.querySelector('#txTreatmentGroup');
    const sel = modal.querySelector('#txTreatment');
    if (!grp || !sel) return;
    if (!patId) { grp.style.display = 'none'; sel.innerHTML = '<option value="">Nenhum</option>'; return; }
    const treats = getTreatments(patId);
    if (treats.length === 0) { grp.style.display = 'none'; sel.innerHTML = '<option value="">Nenhum</option>'; return; }
    grp.style.display = 'block';
    const targetTid = existing?.treatmentId || prefillTreatmentId || '';
    sel.innerHTML = `<option value="">Nenhum</option>` + treats.map(t => {
      const rest = Math.max(0, (Number(t.value) || 0) - (Number(t.paid) || 0));
      return `<option value="${t.id}" ${t.id === targetTid ? 'selected' : ''}>${escapeHTML(t.procedure)} (Restante: ${formatCurrency(rest)})</option>`;
    }).join('');
  }
  refreshPatientTreatments(selectedPatientId);

  // Alternador de modo de pagamento (Único / Parcelado / Split)
  const updatePreviews = () => {
    if (payMode === 'installments') {
      const amt = Number(modal.querySelector('#txAmount')?.value) || 0;
      const n = Math.max(2, Math.min(24, parseInt(modal.querySelector('#txInstallments')?.value, 10) || 2));
      const d = modal.querySelector('#txDate')?.value;
      const prevEl = modal.querySelector('#installmentPreview');
      if (prevEl) {
        prevEl.textContent = amt > 0
          ? `Serão geradas ${n} parcelas de ${formatCurrency(amt / n)} a partir de ${formatDate(d || localDateStr())}.`
          : 'Informe o valor total acima para simular as parcelas.';
      }
    } else if (payMode === 'split') {
      const v1 = Number(modal.querySelector('#splitVal1')?.value) || 0;
      const v2 = Number(modal.querySelector('#splitVal2')?.value) || 0;
      const prevEl = modal.querySelector('#splitPreview');
      if (prevEl) prevEl.textContent = `Total combinado: ${formatCurrency(v1 + v2)}`;
    }
  };

  modal.querySelectorAll('[data-pm]').forEach(btn => {
    btn.onclick = () => {
      payMode = btn.dataset.pm;
      modal.querySelectorAll('[data-pm]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const instP = modal.querySelector('#installmentPanel');
      const splitP = modal.querySelector('#splitPanel');
      const amtGroup = modal.querySelector('#txAmount')?.closest('.form-group');
      const methodRow = modal.querySelector('#methodStatusRow');
      const statusGrp = modal.querySelector('#txStatusGroup');

      if (instP) instP.style.display = payMode === 'installments' ? 'block' : 'none';
      if (splitP) splitP.style.display = payMode === 'split' ? 'block' : 'none';
      if (amtGroup) amtGroup.style.display = payMode === 'split' ? 'none' : 'block';
      if (methodRow) methodRow.style.display = payMode === 'split' ? 'none' : '';
      if (statusGrp) statusGrp.style.display = payMode === 'installments' ? 'none' : '';
      updatePreviews();
    };
  });

  ['#txAmount', '#txInstallments', '#txDate', '#splitVal1', '#splitVal2'].forEach(sel => {
    modal.querySelector(sel)?.addEventListener('input', updatePreviews);
  });

  // Autocomplete de paciente
  const searchInput = modal.querySelector('#txPatientSearch');
  const hiddenInput = modal.querySelector('#txPatient');
  const dropdown = modal.querySelector('#patientDropdown');

  if (searchInput && dropdown) {
    const renderDropdownItems = (query) => {
      const q = query.toLowerCase().trim();
      const matches = q.length > 0 ? patients.filter(p => p.name && p.name.toLowerCase().includes(q)) : patients;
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
          refreshPatientTreatments(selectedPatientId);
        });
      });
    };

    searchInput.addEventListener('input', () => {
      selectedPatientId = '';
      hiddenInput.value = '';
      refreshPatientTreatments('');
      if (!searchInput.value) { dropdown.classList.remove('open'); dropdown.innerHTML = ''; return; }
      renderDropdownItems(searchInput.value);
    });
    searchInput.addEventListener('focus', () => {
      if (searchInput.value.length > 0) renderDropdownItems(searchInput.value);
    });
    document.addEventListener('click', function _closeDropdown(e) {
      if (!document.body.contains(modal)) { document.removeEventListener('click', _closeDropdown); return; }
      if (!e.target.closest('#patientAutocomplete') && !e.target.closest('#saveTxBtn')) {
        dropdown.classList.remove('open');
        if (!selectedPatientId && searchInput.value.trim()) {
          const exact = patients.find(p => p.name && p.name.toLowerCase().trim() === searchInput.value.toLowerCase().trim());
          if (exact) {
            selectedPatientId = exact.id;
            hiddenInput.value = exact.id;
            searchInput.value = exact.name;
            refreshPatientTreatments(selectedPatientId);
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

    const dateVal = modal.querySelector('#txDate').value;
    if (!dateVal) { toast.error('Informe a data do lançamento'); return; }

    let patientId = hiddenInput ? hiddenInput.value : '';
    if (!patientId && searchInput && searchInput.value.trim()) {
      const exact = patients.find(p => p.name && p.name.toLowerCase().trim() === searchInput.value.toLowerCase().trim());
      if (exact) patientId = exact.id;
    }
    const patient = patientId ? patients.find(p => p.id === patientId) : null;
    const descBase = modal.querySelector('#txDesc').value.trim() || (txType === 'income' ? 'Receita' : 'Despesa');
    const category = modal.querySelector('#txCat').value;
    const dentist = modal.querySelector('#txDentist')?.value || '';
    const treatmentId = modal.querySelector('#txTreatment')?.value || existing?.treatmentId || null;

    // Validação conforme modo
    if (payMode === 'split') {
      const v1 = Number(modal.querySelector('#splitVal1').value);
      const v2 = Number(modal.querySelector('#splitVal2').value);
      if (!Number.isFinite(v1) || v1 <= 0 || !Number.isFinite(v2) || v2 <= 0) {
        toast.error('Informe os dois valores válidos para o pagamento misto');
        return;
      }
    } else {
      const amount = Number(modal.querySelector('#txAmount').value);
      if (!Number.isFinite(amount) || amount <= 0) {
        toast.error('Informe um valor válido maior que zero');
        return;
      }
    }

    const doSave = () => {
      if (isSubmitting) return;
      isSubmitting = true;
      const saveBtn = modal.querySelector('#saveTxBtn');
      if (saveBtn) saveBtn.disabled = true;

      if (payMode === 'installments' && !isEdit) {
        const total = Number(modal.querySelector('#txAmount').value);
        const n = Math.max(2, Math.min(24, parseInt(modal.querySelector('#txInstallments').value, 10) || 2));
        const firstPaid = modal.querySelector('#txFirstPaid').checked;
        const method = modal.querySelector('#txMethod').value;
        const baseDate = parseLocalDate(dateVal) || new Date();
        const groupId = generateId();
        const perPart = Math.floor((total / n) * 100) / 100;
        const rem = Math.round((total - perPart * n) * 100) / 100;
        const batch = [];
        for (let i = 0; i < n; i++) {
          const due = new Date(baseDate.getFullYear(), baseDate.getMonth() + i, baseDate.getDate());
          batch.push({
            type: txType,
            amount: i === 0 ? Math.round((perPart + rem) * 100) / 100 : perPart,
            date: localDateStr(due),
            description: `${descBase} (${i + 1}/${n})`,
            category,
            method,
            dentist,
            patientId: patient ? patient.id : null,
            patientName: patient ? patient.name : null,
            treatmentId,
            installmentGroupId: groupId,
            installmentNumber: i + 1,
            installmentTotal: n,
            status: (i === 0 && firstPaid) ? 'paid' : 'pending'
          });
        }
        saveTransactionBatch(batch, `Parcelou ${descBase} em ${n}x de ${formatCurrency(perPart)} (${method})${patient ? ' · ' + patient.name : ''}`);
      } else if (payMode === 'split' && !isEdit) {
        const m1 = modal.querySelector('#splitMethod1').value;
        const v1 = Number(modal.querySelector('#splitVal1').value);
        const s1 = modal.querySelector('#splitStatus1').value;
        const m2 = modal.querySelector('#splitMethod2').value;
        const v2 = Number(modal.querySelector('#splitVal2').value);
        const s2 = modal.querySelector('#splitStatus2').value;
        const groupId = generateId();
        saveTransactionBatch([
          { type: txType, amount: v1, date: dateVal, description: `${descBase} (Parte 1 — ${m1})`, category, method: m1, dentist, patientId: patient ? patient.id : null, patientName: patient ? patient.name : null, treatmentId, installmentGroupId: groupId, status: s1 },
          { type: txType, amount: v2, date: dateVal, description: `${descBase} (Parte 2 — ${m2})`, category, method: m2, dentist, patientId: patient ? patient.id : null, patientName: patient ? patient.name : null, treatmentId, installmentGroupId: groupId, status: s2 }
        ], `Pagamento misto ${descBase}: ${formatCurrency(v1)} (${m1}) + ${formatCurrency(v2)} (${m2})${patient ? ' · ' + patient.name : ''}`);
      } else {
        const amount = Number(modal.querySelector('#txAmount').value);
        const method = modal.querySelector('#txMethod').value;
        const status = modal.querySelector('#txStatus').value;
        saveTransaction({
          ...(existing || {}),
          type: txType,
          amount,
          date: dateVal,
          description: descBase,
          category,
          method,
          dentist,
          patientId: patient ? patient.id : null,
          patientName: patient ? patient.name : null,
          treatmentId,
          status
        });
      }

      // Garante visibilidade imediata do lançamento salvo na tela do Financeiro
      currentPage = 1;
      let filterAdjusted = false;
      if (!isEdit) {
        if (filterType !== 'all' && filterType !== txType) { filterType = 'all'; filterAdjusted = true; }
        if (payMode === 'single') {
          const st = modal.querySelector('#txStatus').value;
          const mt = modal.querySelector('#txMethod').value;
          if (filterStatus !== 'all' && filterStatus !== st) { filterStatus = 'all'; filterAdjusted = true; }
          if (filterMethod !== 'all' && filterMethod !== mt) { filterMethod = 'all'; filterAdjusted = true; }
        } else {
          if (filterStatus !== 'all') { filterStatus = 'all'; filterAdjusted = true; }
          if (filterMethod !== 'all') { filterMethod = 'all'; filterAdjusted = true; }
        }
        if (filterDentist !== 'all' && filterDentist !== dentist) { filterDentist = 'all'; filterAdjusted = true; }
        if (!matchesPeriod(dateVal, filterPeriod, new Date())) { filterPeriod = 'all'; filterAdjusted = true; }
      }

      closeAllModals();
      toast.success(
        isEdit ? 'Lançamento atualizado!' :
        filterAdjusted ? 'Lançamento salvo! Filtro ajustado para exibir o novo registro.' : 'Lançamento salvo!'
      );
      if (typeof onSaved === 'function') onSaved();
    };

    // Aviso de pendência existente ao lançar nova receita para paciente com débitos
    if (!isEdit && txType === 'income' && patientId && patient) {
      const pendingTx = getTransactions().filter(t => t.patientId === patientId && t.type === 'income' && t.status === 'pending');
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
        confirmModal.querySelector('#cancelPendingBtn').onclick = () => confirmModal.remove();
        confirmModal.querySelector('#confirmPendingBtn').onclick = () => { confirmModal.remove(); doSave(); };
        return;
      }
    }

    doSave();
  };
}
