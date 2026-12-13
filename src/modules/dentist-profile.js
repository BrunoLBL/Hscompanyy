import { getData, getClinicInfo } from './store.js';
import { icon } from '../utils/icons.js';
import { formatCurrency, formatDate, escapeHTML, localDateStr, toLocalDateKey } from '../utils/helpers.js';
import { paginate, renderPagination, bindPagination } from '../components/pagination.js';
import { exportCSV, printFinancialReport } from '../utils/print.js';

let profilePage = 1;
let lastDentistId = null;
let periodFilter = 'month';
let customStart = '';
let customEnd = '';

function getDentistPeriodRange(period, now = new Date()) {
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
  if (period === '3months') {
    const s = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    return { start: localDateStr(s), end: todayStr, label: 'Últimos 3 meses' };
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

export function renderDentistProfile(container, id) {
  if (lastDentistId !== id) {
    lastDentistId = id;
    profilePage = 1;
  }

  const data = getData();
  const dentist = (data.settings?.dentists || []).find(d => d.id === id);

  if (!dentist) {
    container.innerHTML = `<div class="card"><p>Dentista não encontrado.</p></div>`;
    return;
  }

  const now = new Date();
  const range = getDentistPeriodRange(periodFilter, now);

  const allTreatments = data.treatments || [];
  const dentistTreatments = allTreatments.filter(t => t.dentist === dentist.name && inRange(t.startDate || t.createdAt, range));

  // Receitas efetivamente PAGAS vinculadas ao dentista no Financeiro (caixa real!)
  const dentistPaidTxs = (data.transactions || []).filter(tx =>
    tx.type === 'income' && tx.status === 'paid' && tx.dentist === dentist.name && inRange(tx.date, range)
  );
  const realReceivedFromTx = dentistPaidTxs.reduce((s, tx) => s + (Number(tx.amount) || 0), 0);

  const patients = data.patients || [];
  const getPatientName = (pId) => {
    const p = patients.find(x => x.id === pId);
    return p ? p.name : 'Paciente Arquivado';
  };

  const totalProcedures = dentistTreatments.length;
  const totalValue = dentistTreatments.reduce((sum, t) => sum + (Number(t.value) || 0), 0);
  const totalPaidFromTreatments = dentistTreatments.reduce((sum, t) => sum + (Number(t.paid) || 0), 0);
  // Considera o maior entre caixa real vinculado ao dentista e tratamentos pagos (evita zero em dados legados)
  const effectiveReceived = Math.max(realReceivedFromTx, totalPaidFromTreatments);

  const commissionRate = Math.max(0, Math.min(100, Number(dentist.commissionRate) || 0));
  const commissionDue = Math.round((effectiveReceived * commissionRate) / 100 * 100) / 100;
  const clinicShare = Math.max(0, effectiveReceived - commissionDue);

  // Média de Tempo
  const timedTreatments = dentistTreatments.filter(t => t.durationSeconds > 0);
  const avgSeconds = timedTreatments.length > 0
    ? Math.round(timedTreatments.reduce((sum, t) => sum + t.durationSeconds, 0) / timedTreatments.length)
    : 0;
  const avgMins = Math.floor(avgSeconds / 60);
  const avgSecs = avgSeconds % 60;
  const avgTimeStr = timedTreatments.length > 0
    ? `${String(avgMins).padStart(2, '0')}:${String(avgSecs).padStart(2, '0')} min`
    : '--:--';

  const isFreelancer = dentist.type === 'freelancer';
  const typeLabel = isFreelancer ? 'Freelancer' : 'Fixo';
  const typeBg = isFreelancer ? 'var(--accent-warn)' : 'var(--accent-info)';

  const sortedTreatments = [...dentistTreatments].sort((a, b) => new Date(b.startDate || b.createdAt || 0) - new Date(a.startDate || a.createdAt || 0));
  const pgInfo = paginate(sortedTreatments, profilePage, 15);
  profilePage = pgInfo.page;
  const pageData = pgInfo.pageItems;

  container.innerHTML = `
    <div class="page-title-bar" style="margin-bottom: 20px;">
      <div>
        <a href="#/dentistas" style="color:var(--primary);text-decoration:none;font-size:0.85rem;display:flex;align-items:center;gap:4px;margin-bottom:8px;">
          ${icon('arrowLeft', 14)} Voltar para Dentistas
        </a>
        <h2>Perfil & Repasse do Dentista</h2>
        <p>Produção clínica, caixa recebido e cálculo de repasse · <strong>${escapeHTML(range.label)}</strong></p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <select id="dpPeriodFilter" style="padding:7px 10px;border-radius:8px;border:1px solid var(--border);font-size:.82rem">
          <option value="month" ${periodFilter==='month'?'selected':''}>Este mês</option>
          <option value="last_month" ${periodFilter==='last_month'?'selected':''}>Mês passado</option>
          <option value="3months" ${periodFilter==='3months'?'selected':''}>Últimos 3 meses</option>
          <option value="all" ${periodFilter==='all'?'selected':''}>Todo período</option>
          <option value="custom" ${periodFilter==='custom'?'selected':''}>Personalizado</option>
        </select>
        ${periodFilter === 'custom' ? `
          <input type="date" id="dpCustomStart" value="${customStart}" style="padding:6px 8px;border-radius:8px;border:1px solid var(--border);font-size:.8rem"/>
          <input type="date" id="dpCustomEnd" value="${customEnd}" style="padding:6px 8px;border-radius:8px;border:1px solid var(--border);font-size:.8rem"/>
        ` : ''}
        <button class="btn btn-secondary btn-sm" id="dpExportCsvBtn">${icon('download', 14)} CSV</button>
        <button class="btn btn-primary btn-sm" id="dpPrintBtn">${icon('printer', 14)} Fechamento PDF</button>
      </div>
    </div>

    <div class="card" style="display:flex;align-items:center;gap:20px;margin-bottom:24px;padding:24px;flex-wrap:wrap">
      <div style="position:relative;width:84px;height:84px;border-radius:50%;background:var(--border);overflow:hidden;flex-shrink:0;">
        ${dentist.photo ? `<img src="${dentist.photo}" style="width:100%;height:100%;object-fit:cover;">` : `<div style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:var(--text-muted);font-weight:bold;font-size:2rem;">${escapeHTML(dentist.name.charAt(0))}</div>`}
      </div>
      <div style="flex:1;min-width:220px">
        <h3 style="font-size:1.45rem;font-weight:700;color:var(--text);margin-bottom:6px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          ${escapeHTML(dentist.name)}
          <span style="font-size:0.74rem;padding:4px 10px;border-radius:12px;background:${typeBg};color:#fff;font-weight:600;display:inline-flex;align-items:center;gap:4px;">
            ${icon('star', 12)} ${typeLabel}
          </span>
          ${commissionRate > 0 ? `<span style="font-size:0.74rem;padding:4px 10px;border-radius:12px;background:rgba(0,196,140,.14);color:var(--accent);font-weight:700">Repasse: ${commissionRate}%</span>` : ''}
        </h3>
        <div style="display:flex;gap:16px;flex-wrap:wrap;color:var(--text-secondary);font-size:0.86rem;">
          ${dentist.cro ? `<span><strong>CRO:</strong> ${escapeHTML(dentist.cro)}</span>` : ''}
          ${dentist.specialty ? `<span><strong>Especialidade:</strong> ${escapeHTML(dentist.specialty)}</span>` : ''}
          <span>${commissionRate === 0 ? 'Defina o % de repasse em Configurações → Dentistas.' : `Clínica retém ${100 - commissionRate}% · Profissional recebe ${commissionRate}%`}</span>
        </div>
      </div>
    </div>

    <!-- KPIs de Produção + Repasse -->
    <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(210px, 1fr));gap:16px;margin-bottom:24px;">
      <div class="card" style="display:flex;align-items:center;gap:14px;">
        <div style="width:44px;height:44px;border-radius:var(--radius);background:rgba(59,130,246,0.1);color:#3b82f6;display:flex;align-items:center;justify-content:center;flex-shrink:0">${icon('activity', 22)}</div>
        <div>
          <div style="font-size:0.78rem;color:var(--text-muted)">Procedimentos</div>
          <div style="font-size:1.35rem;font-weight:700">${totalProcedures}</div>
          <div style="font-size:.72rem;color:var(--text-muted)">Tempo médio: ${avgTimeStr}</div>
        </div>
      </div>

      <div class="card" style="display:flex;align-items:center;gap:14px;">
        <div style="width:44px;height:44px;border-radius:var(--radius);background:rgba(139,92,246,0.1);color:#8b5cf6;display:flex;align-items:center;justify-content:center;flex-shrink:0">${icon('dollar', 22)}</div>
        <div>
          <div style="font-size:0.78rem;color:var(--text-muted)">Produzido no Período</div>
          <div style="font-size:1.35rem;font-weight:700">${formatCurrency(totalValue)}</div>
        </div>
      </div>

      <div class="card" style="display:flex;align-items:center;gap:14px;">
        <div style="width:44px;height:44px;border-radius:var(--radius);background:rgba(16,185,129,0.1);color:#10b981;display:flex;align-items:center;justify-content:center;flex-shrink:0">${icon('checkCircle', 22)}</div>
        <div>
          <div style="font-size:0.78rem;color:var(--text-muted)">Recebido (Caixa Real)</div>
          <div style="font-size:1.35rem;font-weight:700;color:#10b981">${formatCurrency(effectiveReceived)}</div>
          <div style="font-size:.72rem;color:var(--text-muted)">${dentistPaidTxs.length} pgto(s) no caixa</div>
        </div>
      </div>

      <div class="card" style="display:flex;align-items:center;gap:14px;border-left:4px solid var(--primary)">
        <div style="width:44px;height:44px;border-radius:var(--radius);background:rgba(30,111,217,0.12);color:var(--primary);display:flex;align-items:center;justify-content:center;flex-shrink:0">${icon('trendUp', 22)}</div>
        <div>
          <div style="font-size:0.78rem;color:var(--text-muted)">Repasse ao Dentista (${commissionRate}%)</div>
          <div style="font-size:1.35rem;font-weight:800;color:var(--primary)">${formatCurrency(commissionDue)}</div>
          <div style="font-size:.72rem;color:var(--text-muted)">Clínica: ${formatCurrency(clinicShare)}</div>
        </div>
      </div>
    </div>

    <!-- Tabela de Produção -->
    <div class="card">
      <h4 style="font-weight:600;margin-bottom:16px;display:flex;align-items:center;gap:8px;">
        ${icon('list', 16)} Histórico de Produção (${sortedTreatments.length} procedimentos no período)
      </h4>

      <div style="overflow-x:auto;">
        <table class="data-table" style="width:100%;">
          <thead>
            <tr>
              <th>Data</th>
              <th>Paciente</th>
              <th>Procedimento</th>
              <th>Tempo</th>
              <th>Status</th>
              <th style="text-align:right;">Valor</th>
              <th style="text-align:right;">Pago</th>
            </tr>
          </thead>
          <tbody>
            ${sortedTreatments.length === 0 ? `
              <tr>
                <td colspan="7" style="text-align:center;padding:32px;color:var(--text-muted);">
                  Nenhum procedimento registrado para este dentista neste período.
                </td>
              </tr>
            ` : pageData.map(t => {
              const statusBadge = t.status === 'completed'
                ? `<span style="color:#10b981;background:rgba(16,185,129,0.1);padding:2px 8px;border-radius:12px;font-size:0.75rem;">Concluído</span>`
                : t.status === 'cancelled'
                ? `<span style="color:#ef4444;background:rgba(239,68,68,0.1);padding:2px 8px;border-radius:12px;font-size:0.75rem;">Cancelado</span>`
                : `<span style="color:#f59e0b;background:rgba(245,158,11,0.1);padding:2px 8px;border-radius:12px;font-size:0.75rem;">Em andamento</span>`;

              const tMins = Math.floor((t.durationSeconds || 0) / 60);
              const tSecs = (t.durationSeconds || 0) % 60;
              const timeFormatted = t.durationSeconds ? `${String(tMins).padStart(2, '0')}:${String(tSecs).padStart(2, '0')}` : '-';

              return `
              <tr>
                <td style="white-space:nowrap;">${formatDate(t.startDate)}</td>
                <td style="font-weight:500;">
                  <a href="#/prontuario/${t.patientId}" style="color:var(--primary);text-decoration:none;">
                    ${escapeHTML(getPatientName(t.patientId))}
                  </a>
                </td>
                <td>${escapeHTML(t.procedure)}</td>
                <td><span style="font-size:0.8rem;color:var(--text-muted);font-family:monospace;">${timeFormatted}</span></td>
                <td>${statusBadge}</td>
                <td style="text-align:right;font-weight:600;">${formatCurrency(t.value)}</td>
                <td style="text-align:right;color:#10b981;font-weight:600;">${formatCurrency(t.paid)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      ${renderPagination(pgInfo, 'dentist-profile', 'procedimentos')}
    </div>
  `;

  document.getElementById('dpPeriodFilter').onchange = (e) => {
    periodFilter = e.target.value;
    if (periodFilter === 'custom' && !customStart) {
      customStart = `${localDateStr(now).slice(0, 7)}-01`;
      customEnd = localDateStr(now);
    }
    profilePage = 1;
    renderDentistProfile(container, id);
  };
  document.getElementById('dpCustomStart')?.addEventListener('change', (e) => { customStart = e.target.value; profilePage = 1; renderDentistProfile(container, id); });
  document.getElementById('dpCustomEnd')?.addEventListener('change', (e) => { customEnd = e.target.value; profilePage = 1; renderDentistProfile(container, id); });

  document.getElementById('dpExportCsvBtn').onclick = () => {
    exportCSV(
      `producao_${dentist.name.replace(/\s+/g, '_')}_${localDateStr()}.csv`,
      ['Data', 'Paciente', 'Procedimento', 'Status', 'Valor', 'Pago', `Repasse (${commissionRate}%)`],
      sortedTreatments.map(t => [
        formatDate(t.startDate),
        getPatientName(t.patientId),
        t.procedure,
        t.status === 'completed' ? 'Concluído' : 'Em andamento',
        Number(t.value || 0).toFixed(2).replace('.', ','),
        Number(t.paid || 0).toFixed(2).replace('.', ','),
        ((Number(t.paid || 0) * commissionRate) / 100).toFixed(2).replace('.', ',')
      ])
    );
  };

  document.getElementById('dpPrintBtn').onclick = () => {
    printFinancialReport({
      title: `Fechamento de Produção — ${dentist.name}`,
      subtitle: `Período: ${range.label} · ${dentist.cro ? `CRO ${dentist.cro} · ` : ''}Taxa de Repasse: ${commissionRate}%`,
      clinicInfo: getClinicInfo(),
      summaryItems: [
        { label: 'Procedimentos', value: String(totalProcedures) },
        { label: 'Produzido', value: formatCurrency(totalValue) },
        { label: 'Recebido (Caixa)', value: formatCurrency(effectiveReceived), color: '#059669' },
        { label: `Repasse (${commissionRate}%)`, value: formatCurrency(commissionDue), color: '#1E6FD9' },
      ],
      headers: ['Data', 'Paciente', 'Procedimento', 'Status', 'Valor', 'Pago'],
      rows: sortedTreatments.map(t => [
        formatDate(t.startDate),
        getPatientName(t.patientId),
        t.procedure,
        t.status === 'completed' ? 'Concluído' : 'Em andamento',
        formatCurrency(t.value),
        formatCurrency(t.paid)
      ])
    });
  };

  bindPagination(container, 'dentist-profile', (newPage) => {
    profilePage = newPage;
    renderDentistProfile(container, id);
  });
}
