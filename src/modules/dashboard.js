import { icon } from '../utils/icons.js';
import { formatCurrency, formatDate, isToday, isNoShow, escapeHTML, parseLocalDate, toLocalDateKey, chartColors } from '../utils/helpers.js';
import { getPatients, getAppointments, getTransactions, getInventory, getLoggedUser } from '../modules/store.js';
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
  const monthIncome = thisMonth.filter(t => t.type === 'income').reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const monthExpense = thisMonth.filter(t => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const lowStock = inventory.filter(i => i.qty <= i.minQty).length;

  const pendingPayments = transactions.filter(t => t.status === 'pending').length;

  container.innerHTML = `
    <div class="page-title-bar">
      <div><h2>Dashboard</h2><p>Visão geral da sua clínica</p></div>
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
      <div class="card kpi-card">
        <div class="kpi-icon" style="background:rgba(245,166,35,.1);color:var(--accent-warn)">${icon('dollar',24)}</div>
        <div class="kpi-info"><h3>${formatCurrency(monthIncome)}</h3><span>Receita do Mês</span>
          <div class="kpi-trend ${monthIncome>=monthExpense?'up':'down'}">${icon(monthIncome>=monthExpense?'trendUp':'trendDown',14)} Saldo: ${formatCurrency(monthIncome-monthExpense)}</div>
        </div>
      </div>
      ` : ''}
      <div class="card kpi-card">
        <div class="kpi-icon" style="background:rgba(231,76,60,.1);color:var(--accent-danger)">${icon('alertCircle',24)}</div>
        <div class="kpi-info"><h3>${lowStock + (isAdmin ? pendingPayments : 0)}</h3><span>Alertas</span>
          <div class="kpi-trend down">${lowStock} estoque ${isAdmin ? `· ${pendingPayments} pgto` : ''}</div>
        </div>
      </div>
    </div>

    ${isAdmin ? `
    <div class="charts-grid">
      <div class="card chart-card"><h4>Fluxo de Caixa — Últimos 6 Meses</h4><div class="chart-canvas-wrap"><canvas id="cashFlowChart"></canvas></div></div>
      <div class="card chart-card"><h4>Receita por Categoria</h4><div class="chart-canvas-wrap"><canvas id="categoryChart"></canvas></div></div>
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
        <h4 style="font-size:.95rem;font-weight:600;margin-bottom:16px">Alertas & Lembretes</h4>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${lowStock > 0 ? `<div style="display:flex;align-items:center;gap:10px;padding:10px;border-radius:var(--radius-sm);background:rgba(231,76,60,.06);cursor:pointer" onclick="location.hash='#/estoque'">
            <div style="color:var(--accent-danger)">${icon('alertCircle',18)}</div>
            <div><div style="font-weight:600;font-size:.82rem;color:var(--accent-danger)">${lowStock} itens com estoque baixo</div>
            <div style="font-size:.72rem;color:var(--text-muted)">Verifique o estoque e faça a reposição</div></div>
          </div>` : ''}
          ${isAdmin && pendingPayments > 0 ? `<div style="display:flex;align-items:center;gap:10px;padding:10px;border-radius:var(--radius-sm);background:rgba(245,166,35,.06);cursor:pointer" onclick="location.hash='#/financeiro'">
            <div style="color:var(--accent-warn)">${icon('clock',18)}</div>
            <div><div style="font-weight:600;font-size:.82rem;color:var(--accent-warn)">${pendingPayments} pagamentos pendentes</div>
            <div style="font-size:.72rem;color:var(--text-muted)">Revise os pagamentos em aberto</div></div>
          </div>` : ''}
          <div style="display:flex;align-items:center;gap:10px;padding:10px;border-radius:var(--radius-sm);background:rgba(30,111,217,.06)">
            <div style="color:var(--primary)">${icon('calendar',18)}</div>
            <div><div style="font-weight:600;font-size:.82rem">Próxima semana</div>
            <div style="font-size:.72rem;color:var(--text-muted)">${appointments.filter(a=>{const d=parseLocalDate(a.date);if(!d)return false;const today0=new Date(now.getFullYear(),now.getMonth(),now.getDate());const diff=(d-today0)/(864e5);return diff>=1&&diff<=7&&a.status!=='cancelled'}).length} consultas agendadas</div></div>
          </div>
        </div>
      </div>
    </div>
  `;

  if (isAdmin) {
    // Cash Flow Chart
    const months = [];
    const incomes = [];
    const expenses = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(d.toLocaleDateString('pt-BR', { month: 'short' }));
      const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const mt = transactions.filter(t => toLocalDateKey(t.date).startsWith(monthStr));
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
            { label: 'Receitas', data: incomes, backgroundColor: 'rgba(30,111,217,.7)', borderRadius: 6, barPercentage: .4 },
            { label: 'Despesas', data: expenses, backgroundColor: 'rgba(231,76,60,.6)', borderRadius: 6, barPercentage: .4 }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, padding: 16, font: { family: 'Inter', size: 12 } } } },
          scales: { y: { beginAtZero: true, ticks: { callback: v => 'R$ ' + (v / 1000).toFixed(0) + 'k', font: { family: 'Inter' } }, grid: { color: 'rgba(0,0,0,.04)' } }, x: { grid: { display: false }, ticks: { font: { family: 'Inter' } } } }
        }
      }));
    }

    // Category Chart — agrupa por categoria real (e preserva excedente em "Outros" sem descartar valores)
    const cats = {};
    thisMonth.filter(t => t.type === 'income').forEach(t => {
      const key = (t.category && t.category.trim()) || 'Outros';
      cats[key] = (cats[key] || 0) + (Number(t.amount) || 0);
    });
    const sortedCats = Object.entries(cats).sort((a, b) => b[1] - a[1]);
    let catLabels = [];
    let catValues = [];
    if (sortedCats.length <= 8) {
      catLabels = sortedCats.map(([k]) => k);
      catValues = sortedCats.map(([, v]) => v);
    } else {
      const top7 = sortedCats.slice(0, 7);
      const restSum = sortedCats.slice(7).reduce((s, [, v]) => s + v, 0);
      catLabels = [...top7.map(([k]) => k), 'Outras'];
      catValues = [...top7.map(([, v]) => v), restSum];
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
