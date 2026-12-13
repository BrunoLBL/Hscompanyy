import { icon } from '../utils/icons.js';
import { formatCurrency, isToday, isNoShow, escapeHTML, parseLocalDate, toLocalDateKey, chartColors } from '../utils/helpers.js';
import { getPatients, getAppointments, getTransactions, getInventory, getLoggedUser, getRecallPatients, getWaitingList } from '../modules/store.js';
import { Chart, registerables } from 'chart.js';
Chart.register(...registerables);

let charts = [];

function destroyCharts() { charts.forEach(c => c.destroy()); charts = []; }

export function renderDashboard(container) {
  destroyCharts();
  const patients = getPatients();
  const appointments = getAppointments();
  const transactions = getTransactions();
  const inventory = getInventory();

  const loggedUser = getLoggedUser();
  const isAdmin = loggedUser?.role === 'admin' || (loggedUser?.permissions || []).includes('financeiro');

  const activePatients = patients.filter(p => p.status === 'active').length;
  const todayAppts = appointments.filter(a => isToday(a.date) && a.status !== 'cancelled');
  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const thisMonth = transactions.filter(t => toLocalDateKey(t.date).startsWith(currentMonthKey));

  // Caixa Real (somente pagos) vs A Receber (pendentes)
  const monthPaidIncome = thisMonth.filter(t => t.type === 'income' && t.status === 'paid').reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const monthPendingIncome = thisMonth.filter(t => t.type === 'income' && t.status !== 'paid').reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const monthPaidExpense = thisMonth.filter(t => t.type === 'expense' && t.status === 'paid').reduce((s, t) => s + (Number(t.amount) || 0), 0);

  const lowStock = inventory.filter(i => Number(i.qty) <= Number(i.minQty)).length;
  const pendingIncomeCount = transactions.filter(t => t.type === 'income' && t.status !== 'paid').length;
  const recallCount = getRecallPatients(180, now).length;
  const waitingCount = getWaitingList().filter(w => w.status === 'waiting').length;

  container.innerHTML = `
    <div class="page-title-bar">
      <div><h2>Dashboard</h2><p>Visão geral de caixa real, agenda e retenção de pacientes</p></div>
      <div style="display:flex;gap:10px">
        ${isAdmin ? `<button class="btn btn-secondary btn-sm" onclick="location.hash='#/relatorios'">${icon('chart',16)} Relatórios</button>` : ''}
      </div>
    </div>

    <div class="kpi-grid">
      <div class="card kpi-card">
        <div class="kpi-icon" style="background:rgba(30,111,217,.1);color:var(--primary)">${icon('users',24)}</div>
        <div class="kpi-info"><h3>${activePatients}</h3><span>Pacientes Ativos</span>
          <div class="kpi-trend up">${icon('trendUp',14)} ${patients.length} cadastrados</div>
        </div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-icon" style="background:rgba(0,196,140,.1);color:var(--accent)">${icon('calendar',24)}</div>
        <div class="kpi-info"><h3>${todayAppts.length}</h3><span>Consultas Hoje</span>
          <div class="kpi-trend up">${icon('clock',14)} ${todayAppts.filter(a=>a.status==='confirmed').length} confirmadas</div>
        </div>
      </div>
      ${isAdmin ? `
      <div class="card kpi-card" style="cursor:pointer" onclick="location.hash='#/financeiro'">
        <div class="kpi-icon" style="background:rgba(0,196,140,.12);color:var(--accent)">${icon('dollar',24)}</div>
        <div class="kpi-info"><h3>${formatCurrency(monthPaidIncome)}</h3><span>Recebido no Mês (Caixa)</span>
          <div class="kpi-trend ${monthPaidIncome>=monthPaidExpense?'up':'down'}">
            ${icon(monthPaidIncome>=monthPaidExpense?'trendUp':'trendDown',14)} Saldo: ${formatCurrency(monthPaidIncome-monthPaidExpense)}
            ${monthPendingIncome > 0 ? ` · <span style="color:var(--accent-warn)">+${formatCurrency(monthPendingIncome)} a receber</span>` : ''}
          </div>
        </div>
      </div>
      ` : ''}
      <div class="card kpi-card">
        <div class="kpi-icon" style="background:rgba(231,76,60,.1);color:var(--accent-danger)">${icon('alertCircle',24)}</div>
        <div class="kpi-info"><h3>${lowStock + (isAdmin ? pendingIncomeCount : 0) + recallCount}</h3><span>Alertas & Ações</span>
          <div class="kpi-trend down">${lowStock} estoque ${isAdmin ? `· ${pendingIncomeCount} pendentes` : ''} · ${recallCount} recall</div>
        </div>
      </div>
    </div>

    ${isAdmin ? `
    <div class="charts-grid">
      <div class="card chart-card"><h4>Fluxo de Caixa Real — Últimos 6 Meses</h4><div class="chart-canvas-wrap"><canvas id="cashFlowChart"></canvas></div></div>
      <div class="card chart-card"><h4>Receita Paga por Categoria (Mês)</h4><div class="chart-canvas-wrap"><canvas id="categoryChart"></canvas></div></div>
    </div>
    ` : ''}

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
      <div class="card">
        <h4 style="font-size:.95rem;font-weight:600;margin-bottom:16px">Consultas de Hoje</h4>
        ${todayAppts.length === 0 ? '<div class="empty-state"><p>Nenhuma consulta agendada para hoje</p></div>' : `
        <div style="display:flex;flex-direction:column;gap:8px">
          ${[...todayAppts].sort((a,b)=>(a.time||'').localeCompare(b.time||'')).slice(0,6).map(a => `
            <div style="display:flex;align-items:center;gap:12px;padding:10px;border-radius:var(--radius-sm);background:var(--bg);cursor:pointer" 
                 onclick="location.hash='#/prontuario/${a.patientId}'">
              <div style="font-weight:700;color:var(--primary);min-width:50px;font-size:.85rem">${escapeHTML(a.time||'')}</div>
              <div style="flex:1">
                <div style="font-weight:600;font-size:.85rem">${escapeHTML(a.patientName)}</div>
                <div style="font-size:.75rem;color:var(--text-muted)">${escapeHTML(a.procedure)} · ${escapeHTML(a.dentist)}</div>
              </div>
              ${isNoShow(a, now) ? `<span class="status-badge status-cancelled">Faltou</span>` : `<span class="status-badge status-${a.status}">${a.status==='confirmed'?'Confirmado':a.status==='pending'?'Pendente':'Concluído'}</span>`}
            </div>
          `).join('')}
        </div>`}
      </div>
      <div class="card">
        <h4 style="font-size:.95rem;font-weight:600;margin-bottom:16px">Alertas & Oportunidades</h4>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${isAdmin && pendingIncomeCount > 0 ? `<div style="display:flex;align-items:center;gap:10px;padding:10px;border-radius:var(--radius-sm);background:rgba(245,166,35,.08);cursor:pointer" onclick="location.hash='#/inadimplentes'">
            <div style="color:var(--accent-warn)">${icon('clock',18)}</div>
            <div><div style="font-weight:600;font-size:.82rem;color:var(--accent-warn)">${pendingIncomeCount} título(s) a receber em aberto</div>
            <div style="font-size:.72rem;color:var(--text-muted)">Abra Inadimplentes para cobrar no WhatsApp ou dar baixa</div></div>
          </div>` : ''}
          ${recallCount > 0 ? `<div style="display:flex;align-items:center;gap:10px;padding:10px;border-radius:var(--radius-sm);background:rgba(30,111,217,.08);cursor:pointer" onclick="location.hash='#/pacientes'">
            <div style="color:var(--primary)">${icon('repeat',18)}</div>
            <div><div style="font-weight:600;font-size:.82rem;color:var(--primary)">${recallCount} paciente(s) para Retorno Preventivo (6+ meses)</div>
            <div style="font-size:.72rem;color:var(--text-muted)">Reative pacientes inativos na aba Recall em Pacientes</div></div>
          </div>` : ''}
          ${waitingCount > 0 ? `<div style="display:flex;align-items:center;gap:10px;padding:10px;border-radius:var(--radius-sm);background:rgba(0,196,140,.08);cursor:pointer" onclick="location.hash='#/agenda'">
            <div style="color:var(--accent)">${icon('users',18)}</div>
            <div><div style="font-weight:600;font-size:.82rem;color:var(--accent)">${waitingCount} paciente(s) na Lista de Espera</div>
            <div style="font-size:.72rem;color:var(--text-muted)">Clique para encaixar em horários vagos na Agenda</div></div>
          </div>` : ''}
          ${lowStock > 0 ? `<div style="display:flex;align-items:center;gap:10px;padding:10px;border-radius:var(--radius-sm);background:rgba(231,76,60,.06);cursor:pointer" onclick="location.hash='#/estoque'">
            <div style="color:var(--accent-danger)">${icon('alertCircle',18)}</div>
            <div><div style="font-weight:600;font-size:.82rem;color:var(--accent-danger)">${lowStock} itens com estoque baixo</div>
            <div style="font-size:.72rem;color:var(--text-muted)">Verifique o estoque e faça a reposição</div></div>
          </div>` : ''}
          <div style="display:flex;align-items:center;gap:10px;padding:10px;border-radius:var(--radius-sm);background:rgba(100,116,139,.06)">
            <div style="color:var(--text-secondary)">${icon('calendar',18)}</div>
            <div><div style="font-weight:600;font-size:.82rem">Próxima semana</div>
            <div style="font-size:.72rem;color:var(--text-muted)">${appointments.filter(a=>{const d=parseLocalDate(a.date);if(!d)return false;const today0=new Date(now.getFullYear(),now.getMonth(),now.getDate());const diff=(d-today0)/(864e5);return diff>=1&&diff<=7&&a.status!=='cancelled'}).length} consultas agendadas</div></div>
          </div>
        </div>
      </div>
    </div>
  `;

  if (isAdmin) {
    const months = [];
    const incomes = [];
    const expenses = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(d.toLocaleDateString('pt-BR', { month: 'short' }));
      const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const mt = transactions.filter(t => t.status === 'paid' && toLocalDateKey(t.date).startsWith(monthStr));
      incomes.push(mt.filter(t => t.type === 'income').reduce((s, t) => s + (Number(t.amount) || 0), 0));
      expenses.push(mt.filter(t => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0));
    }

    const ctx1 = document.getElementById('cashFlowChart');
    if (ctx1) {
      charts.push(new Chart(ctx1, {
        type: 'bar',
        data: {
          labels: months,
          datasets: [
            { label: 'Receitas Pagas', data: incomes, backgroundColor: 'rgba(30,111,217,.75)', borderRadius: 6, barPercentage: .4 },
            { label: 'Despesas Pagas', data: expenses, backgroundColor: 'rgba(231,76,60,.65)', borderRadius: 6, barPercentage: .4 }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, padding: 16, font: { family: 'Inter', size: 12 } } } },
          scales: { y: { beginAtZero: true, ticks: { callback: v => 'R$ ' + (v / 1000).toFixed(0) + 'k', font: { family: 'Inter' } }, grid: { color: 'rgba(0,0,0,.04)' } }, x: { grid: { display: false }, ticks: { font: { family: 'Inter' } } } }
        }
      }));
    }

    const cats = {};
    thisMonth.filter(t => t.type === 'income' && t.status === 'paid').forEach(t => {
      const key = (t.category && t.category.trim()) || 'Outros';
      cats[key] = (cats[key] || 0) + (Number(t.amount) || 0);
    });
    const sortedCats = Object.entries(cats).sort((a, b) => b[1] - a[1]);
    let catLabels = [], catValues = [];
    if (sortedCats.length <= 8) {
      catLabels = sortedCats.map(([k]) => k);
      catValues = sortedCats.map(([, v]) => v);
    } else {
      const top7 = sortedCats.slice(0, 7);
      catLabels = [...top7.map(([k]) => k), 'Outras'];
      catValues = [...top7.map(([, v]) => v), sortedCats.slice(7).reduce((s, [, v]) => s + v, 0)];
    }

    const ctx2 = document.getElementById('categoryChart');
    if (ctx2) {
      charts.push(new Chart(ctx2, {
        type: 'doughnut',
        data: {
          labels: catLabels,
          datasets: [{ data: catValues, backgroundColor: chartColors(catLabels.length), borderWidth: 0, hoverOffset: 8 }]
        },
        options: {
          responsive: true, maintainAspectRatio: false, cutout: '65%',
          plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, padding: 10, font: { family: 'Inter', size: 11 } } } }
        }
      }));
    }
  }
}
