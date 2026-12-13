import { icon } from '../utils/icons.js';
import { formatCurrency, formatDate, escapeHTML, chartColors, parseLocalDate, toLocalDateKey, localDateStr, isNoShow } from '../utils/helpers.js';
import { getPatients, getAppointments, getTransactions, getData, getClinicInfo } from '../modules/store.js';
import { paginate, renderPagination, bindPagination } from '../components/pagination.js';
import { exportCSV, printFinancialReport } from '../utils/print.js';
import { Chart, registerables } from 'chart.js';
Chart.register(...registerables);

let charts = [];
let reportsPatientPage = 1;
let reportPeriod = 'all';
let reportDentist = 'all';
let customStart = '';
let customEnd = '';

function getReportRange(period, now = new Date()) {
  const todayStr = localDateStr(now);
  if (period === 'month') {
    const p = todayStr.slice(0, 7);
    return { start: `${p}-01`, end: `${p}-31`, label: 'Este mês' };
  }
  if (period === 'last_month') {
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const p = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    return { start: `${p}-01`, end: `${p}-31`, label: 'Mês passado' };
  }
  if (period === '6months') {
    const s = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    return { start: localDateStr(s), end: todayStr, label: 'Últimos 6 meses' };
  }
  if (period === 'year') {
    return { start: `${now.getFullYear()}-01-01`, end: `${now.getFullYear()}-12-31`, label: `Ano ${now.getFullYear()}` };
  }
  if (period === 'custom') {
    return {
      start: customStart || '0000-01-01',
      end: customEnd || '9999-12-31',
      label: `${customStart ? formatDate(customStart) : 'Início'} até ${customEnd ? formatDate(customEnd) : 'Hoje'}`
    };
  }
  return { start: '', end: '', label: 'Todo período' };
}

function inRange(dateVal, range) {
  if (!range.start && !range.end) return true;
  const k = toLocalDateKey(dateVal);
  if (!k) return false;
  return k >= range.start && k <= range.end;
}

export function renderReports(container) {
  charts.forEach(c => c.destroy()); charts = [];
  const patients = getPatients();
  const dentists = getData().settings?.dentists || [];
  const allAppointments = getAppointments();
  const allTransactions = getTransactions();
  const now = new Date();
  const range = getReportRange(reportPeriod, now);

  // Aplica filtros de período e dentista
  let appointments = allAppointments.filter(a => inRange(a.date, range));
  let transactions = allTransactions.filter(t => inRange(t.date, range));
  if (reportDentist !== 'all') {
    appointments = appointments.filter(a => a.dentist === reportDentist);
    transactions = transactions.filter(t => t.dentist === reportDentist);
  }

  const activePatients = patients.filter(p => p.status === 'active');
  const totalAppts = appointments.length;
  const completedAppts = appointments.filter(a => a.status === 'completed').length;
  const cancelledAppts = appointments.filter(a => a.status === 'cancelled').length;
  const noShowAppts = appointments.filter(a => isNoShow(a, now)).length;

  // Separação real de Caixa (Pago) vs A Receber (Pendente)
  const paidIncomeTxs = transactions.filter(t => t.type === 'income' && t.status === 'paid');
  const paidIncome = paidIncomeTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const pendingIncome = transactions.filter(t => t.type === 'income' && t.status !== 'paid').reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const paidExpense = transactions.filter(t => t.type === 'expense' && t.status === 'paid').reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const netProfit = paidIncome - paidExpense;
  const avgTicket = paidIncomeTxs.length > 0 ? paidIncome / paidIncomeTxs.length : 0;

  // Balanço por Paciente no período selecionado
  const patientBalanceRows = activePatients.map(p => {
    const pPaid = transactions.filter(t => t.patientId === p.id && t.type === 'income' && t.status === 'paid').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const pPend = transactions.filter(t => t.patientId === p.id && t.type === 'income' && t.status !== 'paid').reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const pAppts = appointments.filter(a => a.patientId === p.id);
    const lastAppt = [...pAppts].sort((a,b) => toLocalDateKey(b.date).localeCompare(toLocalDateKey(a.date)))[0];
    return { patient: p, paid: pPaid, pending: pPend, apptsCount: pAppts.length, lastAppt };
  }).sort((a, b) => b.paid - a.paid || b.pending - a.pending);

  const pgInfo = paginate(patientBalanceRows, reportsPatientPage, 15);
  reportsPatientPage = pgInfo.page;
  const pagePatients = pgInfo.pageItems;

  container.innerHTML = `
    <div class="page-title-bar">
      <div>
        <h2>Relatórios Gerenciais</h2>
        <p>Desempenho financeiro real, conversão clínica e balanço · <strong>${escapeHTML(range.label)}</strong></p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <select id="rpPeriod" style="padding:7px 10px;border-radius:8px;border:1px solid var(--border);font-size:.82rem">
          <option value="month" ${reportPeriod==='month'?'selected':''}>Este mês</option>
          <option value="last_month" ${reportPeriod==='last_month'?'selected':''}>Mês passado</option>
          <option value="6months" ${reportPeriod==='6months'?'selected':''}>Últimos 6 meses</option>
          <option value="year" ${reportPeriod==='year'?'selected':''}>Este ano</option>
          <option value="all" ${reportPeriod==='all'?'selected':''}>Todo período</option>
          <option value="custom" ${reportPeriod==='custom'?'selected':''}>Personalizado</option>
        </select>
        ${reportPeriod === 'custom' ? `
          <input type="date" id="rpCustomStart" value="${customStart}" style="padding:6px 8px;border-radius:8px;border:1px solid var(--border);font-size:.8rem"/>
          <input type="date" id="rpCustomEnd" value="${customEnd}" style="padding:6px 8px;border-radius:8px;border:1px solid var(--border);font-size:.8rem"/>
        ` : ''}
        <select id="rpDentist" style="padding:7px 10px;border-radius:8px;border:1px solid var(--border);font-size:.82rem">
          <option value="all" ${reportDentist==='all'?'selected':''}>Todos os Dentistas</option>
          ${dentists.map(d => `<option value="${escapeHTML(d.name)}" ${reportDentist===d.name?'selected':''}>${escapeHTML(d.name)}</option>`).join('')}
        </select>
        <button class="btn btn-secondary btn-sm" id="rpExportCsvBtn">${icon('download', 14)} Excel (CSV)</button>
        <button class="btn btn-primary btn-sm" id="rpPrintBtn">${icon('printer', 14)} Relatório PDF</button>
      </div>
    </div>

    <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(185px,1fr))">
      <div class="card kpi-card"><div class="kpi-icon" style="background:rgba(0,196,140,.1);color:var(--accent)">${icon('trendUp',20)}</div>
        <div class="kpi-info"><h3>${formatCurrency(paidIncome)}</h3><span>Recebido (Caixa Real)</span>
        <div style="font-size:.72rem;color:var(--accent-warn);margin-top:2px">+ ${formatCurrency(pendingIncome)} a receber</div></div></div>

      <div class="card kpi-card"><div class="kpi-icon" style="background:rgba(30,111,217,.1);color:var(--primary)">${icon('dollar',20)}</div>
        <div class="kpi-info"><h3 style="color:${netProfit >= 0 ? 'var(--primary)' : 'var(--accent-danger)'}">${formatCurrency(netProfit)}</h3><span>Lucro Real (Caixa)</span>
        <div style="font-size:.72rem;color:var(--text-muted);margin-top:2px">Despesas pagas: ${formatCurrency(paidExpense)}</div></div></div>

      <div class="card kpi-card"><div class="kpi-icon" style="background:rgba(139,92,246,.1);color:#8b5cf6">${icon('chart',20)}</div>
        <div class="kpi-info"><h3>${formatCurrency(avgTicket)}</h3><span>Ticket Médio</span>
        <div style="font-size:.72rem;color:var(--text-muted);margin-top:2px">${paidIncomeTxs.length} recebimento(s)</div></div></div>

      <div class="card kpi-card"><div class="kpi-icon" style="background:rgba(245,166,35,.1);color:var(--accent-warn)">${icon('calendar',20)}</div>
        <div class="kpi-info"><h3>${totalAppts > 0 ? Math.round(completedAppts / totalAppts * 100) : 0}%</h3><span>Taxa Conclusão (${totalAppts})</span>
        <div style="font-size:.72rem;color:var(--accent-danger);margin-top:2px">${cancelledAppts} cancel. · ${noShowAppts} faltas</div></div></div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:24px">
      <div class="card chart-card"><h4>Receita Real vs Despesa (6 Meses)</h4><div class="chart-canvas-wrap"><canvas id="rpRevenueChart"></canvas></div></div>
      <div class="card chart-card"><h4>Receita Paga por Forma de Pagamento</h4><div class="chart-canvas-wrap"><canvas id="rpMethodChart"></canvas></div></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:24px">
      <div class="card chart-card"><h4>Consultas por Status</h4><div class="chart-canvas-wrap"><canvas id="rpApptChart"></canvas></div></div>
      <div class="card chart-card"><h4>Procedimentos Mais Realizados</h4><div class="chart-canvas-wrap"><canvas id="rpProcChart"></canvas></div></div>
    </div>

    <div class="card">
      <h4 style="font-weight:600;margin-bottom:16px">Balanço por Paciente (${activePatients.length} ativos · ${escapeHTML(range.label)})</h4>
      ${activePatients.length === 0 ? '<div class="empty-state"><p>Nenhum paciente ativo no momento.</p></div>' : `
      <div style="overflow-x:auto">
        <table class="data-table"><thead><tr><th>Paciente</th><th>Pago (Caixa)</th><th>Pendente</th><th>Nº Consultas</th><th>Última Consulta</th></tr></thead>
        <tbody>${pagePatients.map(row => `
          <tr>
            <td style="font-weight:600;cursor:pointer;color:var(--primary)" onclick="location.hash='#/prontuario/${row.patient.id}'">${escapeHTML(row.patient.name)}</td>
            <td style="font-weight:700;color:var(--accent)">${formatCurrency(row.paid)}</td>
            <td style="font-weight:600;color:${row.pending > 0 ? 'var(--accent-danger)' : 'var(--text-muted)'}">${row.pending > 0 ? formatCurrency(row.pending) : '—'}</td>
            <td>${row.apptsCount}</td>
            <td>${row.lastAppt ? formatDate(row.lastAppt.date) : '-'}</td>
          </tr>`).join('')}</tbody></table>
      </div>
      ${renderPagination(pgInfo, 'reports-patients', 'pacientes')}
      `}
    </div>
  `;

  document.getElementById('rpPeriod').onchange = (e) => {
    reportPeriod = e.target.value;
    if (reportPeriod === 'custom' && !customStart) {
      customStart = `${localDateStr(now).slice(0, 7)}-01`;
      customEnd = localDateStr(now);
    }
    reportsPatientPage = 1;
    renderReports(container);
  };
  document.getElementById('rpCustomStart')?.addEventListener('change', (e) => { customStart = e.target.value; reportsPatientPage = 1; renderReports(container); });
  document.getElementById('rpCustomEnd')?.addEventListener('change', (e) => { customEnd = e.target.value; reportsPatientPage = 1; renderReports(container); });
  document.getElementById('rpDentist').onchange = (e) => { reportDentist = e.target.value; reportsPatientPage = 1; renderReports(container); };

  document.getElementById('rpExportCsvBtn').onclick = () => {
    exportCSV(
      `relatorio_pacientes_${localDateStr()}.csv`,
      ['Paciente', 'Total Pago (Caixa)', 'Pendente (A Receber)', 'Nº Consultas', 'Última Consulta'],
      patientBalanceRows.map(r => [
        r.patient.name,
        r.paid.toFixed(2).replace('.', ','),
        r.pending.toFixed(2).replace('.', ','),
        r.apptsCount,
        r.lastAppt ? formatDate(r.lastAppt.date) : '-'
      ])
    );
  };

  document.getElementById('rpPrintBtn').onclick = () => {
    printFinancialReport({
      title: 'Relatório Gerencial da Clínica',
      subtitle: `Período: ${range.label}${reportDentist !== 'all' ? ` · Dentista: ${reportDentist}` : ''}`,
      clinicInfo: getClinicInfo(),
      summaryItems: [
        { label: 'Recebido (Caixa Real)', value: formatCurrency(paidIncome), color: '#059669' },
        { label: 'A Receber (Pendente)', value: formatCurrency(pendingIncome), color: '#D97706' },
        { label: 'Despesas Pagas', value: formatCurrency(paidExpense), color: '#DC2626' },
        { label: 'Lucro Real', value: formatCurrency(netProfit), color: '#1E6FD9' },
      ],
      headers: ['Paciente', 'Pago (Caixa)', 'Pendente', 'Consultas', 'Última Consulta'],
      rows: patientBalanceRows.slice(0, 100).map(r => [
        r.patient.name,
        formatCurrency(r.paid),
        formatCurrency(r.pending),
        String(r.apptsCount),
        r.lastAppt ? formatDate(r.lastAppt.date) : '-'
      ])
    });
  };

  bindPagination(container, 'reports-patients', (newPage) => {
    reportsPatientPage = newPage;
    renderReports(container);
  });

  // Gráfico 1: Receita Real vs Despesa (6 meses)
  const rMonths = []; const rInc = []; const rExp = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    rMonths.push(d.toLocaleDateString('pt-BR', { month: 'short' }));
    const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const mt = allTransactions.filter(t => t.status === 'paid' && toLocalDateKey(t.date).startsWith(monthStr) && (reportDentist === 'all' || t.dentist === reportDentist));
    rInc.push(mt.filter(t => t.type === 'income').reduce((s, t) => s + (Number(t.amount) || 0), 0));
    rExp.push(mt.filter(t => t.type === 'expense').reduce((s, t) => s + (Number(t.amount) || 0), 0));
  }
  const c1 = document.getElementById('rpRevenueChart');
  if (c1) charts.push(new Chart(c1, { type: 'line', data: { labels: rMonths,
    datasets: [{ label: 'Receita Paga', data: rInc, borderColor: '#00C48C', tension: .4, borderWidth: 2, fill: false },
      { label: 'Despesa Paga', data: rExp, borderColor: '#E74C3C', tension: .4, borderWidth: 2, fill: false }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, font: { family: 'Inter', size: 11 } } } },
      scales: { y: { beginAtZero: true, grid: { color: 'rgba(0,0,0,.04)' } }, x: { grid: { display: false } } } } }));

  // Gráfico 2: Receita Paga por Forma de Pagamento
  const methodsMap = {};
  paidIncomeTxs.forEach(t => { const k = t.method || 'Outros'; methodsMap[k] = (methodsMap[k] || 0) + (Number(t.amount) || 0); });
  const mKeys = Object.keys(methodsMap);
  const c2 = document.getElementById('rpMethodChart');
  if (c2) charts.push(new Chart(c2, { type: 'doughnut', data: { labels: mKeys,
    datasets: [{ data: Object.values(methodsMap), backgroundColor: chartColors(mKeys.length), borderWidth: 0 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, font: { family: 'Inter', size: 11 } } } } } }));

  // Gráfico 3: Consultas por status
  const c3 = document.getElementById('rpApptChart');
  if (c3) charts.push(new Chart(c3, { type: 'doughnut', data: { labels: ['Concluídas','Confirmadas','Pendentes','Canceladas'],
    datasets: [{ data: [completedAppts, appointments.filter(a=>a.status==='confirmed').length, appointments.filter(a=>a.status==='pending').length, cancelledAppts],
      backgroundColor: ['#1E6FD9','#00C48C','#F5A623','#E74C3C'], borderWidth: 0 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, font: { family: 'Inter', size: 11 } } } } } }));

  // Gráfico 4: Procedimentos mais realizados
  const procs = {};
  appointments.filter(a => a.status === 'completed').forEach(a => { procs[a.procedure || 'Outro'] = (procs[a.procedure || 'Outro'] || 0) + 1; });
  const sorted = Object.entries(procs).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const c4 = document.getElementById('rpProcChart');
  if (c4) charts.push(new Chart(c4, { type: 'bar', data: { labels: sorted.map(s => s[0]),
    datasets: [{ data: sorted.map(s => s[1]), backgroundColor: chartColors(sorted.length), borderRadius: 6 }] },
    options: { responsive: true, maintainAspectRatio: false, indexAxis: 'y', plugins: { legend: { display: false } },
      scales: { x: { beginAtZero: true, grid: { color: 'rgba(0,0,0,.04)' } }, y: { grid: { display: false } } } } }));
}
