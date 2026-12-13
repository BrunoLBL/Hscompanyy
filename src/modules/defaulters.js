import { icon } from '../utils/icons.js';
import { formatCurrency, formatDate, formatPhone, formatCPF, getInitials, debounce, escapeHTML, localDateStr, toLocalDateKey, parseLocalDate } from '../utils/helpers.js';
import { getPatients, getTransactions, saveTransaction, savePatient, getClinicInfo } from '../modules/store.js';
import { openPatientForm } from './patients.js';
import { openModal } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { paginate, renderPagination, bindPagination } from '../components/pagination.js';
import { printReceipt } from '../utils/print.js';

export function renderDefaulters(container) {
  let searchTerm = '';
  let modeFilter = 'all'; // 'all' | 'financial' | 'overdue' | 'manual'
  let currentPage = 1;

  function render() {
    const todayStr = localDateStr();
    const todayMs = parseLocalDate(todayStr).getTime();
    const allPatients = getPatients();
    const allTransactions = getTransactions();
    const clinicName = getClinicInfo().clinicName || 'HS Corp';

    // Agrupa receitas pendentes por paciente
    const pendingByPatient = new Map();
    for (const t of allTransactions) {
      if (t.type !== 'income' || t.status === 'paid' || !t.patientId) continue;
      if (!pendingByPatient.has(t.patientId)) pendingByPatient.set(t.patientId, []);
      pendingByPatient.get(t.patientId).push(t);
    }

    // Unifica: todo paciente com pendência financeira OU marcado manualmente como inadimplente
    let rows = [];
    let totalOpenAmount = 0;
    let totalOverdueCount = 0;

    for (const p of allPatients) {
      const txs = pendingByPatient.get(p.id) || [];
      const hasFinPending = txs.length > 0;
      const isManual = p.isDefaulter === true;
      if (!hasFinPending && !isManual) continue;

      const openAmount = txs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
      const overdueTxs = txs.filter(t => {
        const k = toLocalDateKey(t.date);
        return k && k < todayStr;
      });
      const oldestDate = txs.map(t => toLocalDateKey(t.date)).filter(Boolean).sort()[0] || '';
      const oldestMs = oldestDate ? (parseLocalDate(oldestDate)?.getTime() || todayMs) : todayMs;
      const daysLate = oldestDate && oldestMs < todayMs ? Math.floor((todayMs - oldestMs) / 86400000) : 0;

      totalOpenAmount += openAmount;
      totalOverdueCount += overdueTxs.length;

      rows.push({
        patient: p,
        pendingTxs: txs,
        openAmount,
        overdueCount: overdueTxs.length,
        oldestDate,
        daysLate,
        hasFinPending,
        isManual
      });
    }

    // Filtros
    let filtered = rows;
    if (modeFilter === 'financial') filtered = filtered.filter(r => r.hasFinPending);
    else if (modeFilter === 'overdue') filtered = filtered.filter(r => r.overdueCount > 0);
    else if (modeFilter === 'manual') filtered = filtered.filter(r => r.isManual);

    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      filtered = filtered.filter(r =>
        (r.patient.name && r.patient.name.toLowerCase().includes(q)) ||
        (r.patient.cpf && r.patient.cpf.includes(q))
      );
    }

    // Ordena por maior valor em aberto / mais atrasado
    filtered.sort((a, b) => b.openAmount - a.openAmount || b.daysLate - a.daysLate || a.patient.name.localeCompare(b.patient.name));

    const pgInfo = paginate(filtered, currentPage, 20);
    currentPage = pgInfo.page;
    const pageData = pgInfo.pageItems;

    container.innerHTML = `
      <div class="page-title-bar">
        <div>
          <h2>Inadimplentes & Cobrança</h2>
          <p>Integrado automaticamente às receitas pendentes do Financeiro</p>
        </div>
      </div>

      <div class="fin-kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
        <div class="card fin-card expense">
          <span>Total em Aberto</span>
          <h3>${formatCurrency(totalOpenAmount)}</h3>
          <small class="fin-card-sub">Receitas pendentes vinculadas</small>
        </div>
        <div class="card fin-card pending-inc">
          <span>Pacientes com Pendência</span>
          <h3>${rows.length}</h3>
          <small class="fin-card-sub">${rows.filter(r => r.hasFinPending).length} com débito no financeiro</small>
        </div>
        <div class="card fin-card balance">
          <span>Parcelas Vencidas</span>
          <h3 style="color:${totalOverdueCount > 0 ? 'var(--accent-danger)' : 'var(--accent)'}">${totalOverdueCount}</h3>
          <small class="fin-card-sub">Data anterior a hoje</small>
        </div>
      </div>

      <div class="card" style="border-left:4px solid var(--accent-danger);">
        <div class="list-header" style="flex-wrap:wrap;gap:10px">
          <div class="filter-group" style="flex-wrap:wrap">
            <div class="header-search" style="position:relative">
              ${icon('search',16)}
              <input type="text" id="defaulterSearch" placeholder="Buscar paciente ou CPF..." value="${escapeHTML(searchTerm)}" style="width:240px"/>
            </div>
            <div class="odonto-segmented">
              <button type="button" class="odonto-seg-btn ${modeFilter==='all'?'active':''}" data-def-mode="all">Todos (${rows.length})</button>
              <button type="button" class="odonto-seg-btn ${modeFilter==='overdue'?'active':''}" data-def-mode="overdue">Vencidos (${rows.filter(r=>r.overdueCount>0).length})</button>
              <button type="button" class="odonto-seg-btn ${modeFilter==='financial'?'active':''}" data-def-mode="financial">Com Débito</button>
              <button type="button" class="odonto-seg-btn ${modeFilter==='manual'?'active':''}" data-def-mode="manual">Manual</button>
            </div>
          </div>
          <span style="font-size:.8rem;color:var(--text-muted)">${filtered.length} resultados</span>
        </div>

        ${filtered.length === 0 ? '<div class="empty-state"><h3>Nenhum inadimplente encontrado</h3><p>Todos os pacientes estão em dia neste filtro!</p></div>' : `
        <div style="overflow-x:auto">
          <table class="data-table">
            <thead><tr>
              <th>Paciente</th><th>Contato</th><th>Pendências</th><th>Valor em Aberto</th><th>Atraso / Origem</th><th style="width:185px">Ações</th>
            </tr></thead>
            <tbody>
              ${pageData.map(r => {
                const p = r.patient;
                const cleanPhone = (p.phone || '').replace(/\D/g, '');
                const waMsg = encodeURIComponent(
                  r.openAmount > 0
                    ? `Olá ${p.name.split(' ')[0]}! Aqui é da ${clinicName}. Verificamos uma pendência financeira em aberto no valor de ${formatCurrency(r.openAmount)}. Podemos ajudar a regularizar ou enviar a chave PIX?`
                    : `Olá ${p.name.split(' ')[0]}! Aqui é da ${clinicName}. Gostaríamos de conversar sobre a regularização do seu cadastro financeiro conosco.`
                );
                const waUrl = cleanPhone ? `https://wa.me/55${cleanPhone}?text=${waMsg}` : '';

                return `
                <tr>
                  <td>
                    <div style="display:flex;align-items:center;gap:12px;cursor:pointer" onclick="location.hash='#/prontuario/${p.id}'">
                      <div class="patient-avatar">${getInitials(p.name)}</div>
                      <div>
                        <div style="font-weight:600">${escapeHTML(p.name)}</div>
                        <div style="font-size:.72rem;color:var(--text-muted)">${formatCPF(p.cpf) || 'Sem CPF'}</div>
                      </div>
                    </div>
                  </td>
                  <td style="font-size:.82rem">${formatPhone(p.phone) || '-'}</td>
                  <td>
                    ${r.hasFinPending ? `<span style="font-weight:600">${r.pendingTxs.length} título${r.pendingTxs.length !== 1 ? 's' : ''}</span>` : '<span style="color:var(--text-muted)">Sem títulos</span>'}
                    ${r.overdueCount > 0 ? `<span class="status-badge status-cancelled" style="margin-left:6px;font-size:.68rem">${r.overdueCount} vencido${r.overdueCount !== 1 ? 's' : ''}</span>` : ''}
                  </td>
                  <td style="font-weight:700;color:${r.openAmount > 0 ? 'var(--accent-danger)' : 'var(--text-muted)'}">
                    ${r.openAmount > 0 ? formatCurrency(r.openAmount) : '—'}
                  </td>
                  <td style="font-size:.78rem">
                    ${r.daysLate > 0 ? `<span style="color:var(--accent-danger);font-weight:600">${r.daysLate} dia${r.daysLate !== 1 ? 's' : ''} em atraso</span>` : (r.hasFinPending ? '<span style="color:var(--accent-warn)">A vencer</span>' : '<span style="color:var(--text-muted)">Marcação manual</span>')}
                  </td>
                  <td>
                    <div class="action-cell">
                      ${r.hasFinPending ? `<button title="Ver títulos e dar baixa" data-settle="${p.id}" style="color:var(--accent);border-color:var(--accent)">${icon('check',15)}</button>` : ''}
                      ${waUrl ? `<a href="${waUrl}" target="_blank" title="Cobrar via WhatsApp" style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;background:#25D366;color:#fff;text-decoration:none">${icon('messageCircle',14)}</a>` : ''}
                      <button title="Ver prontuário" onclick="location.hash='#/prontuario/${p.id}'">${icon('eye',15)}</button>
                      <button title="Editar cadastro" data-edit="${p.id}">${icon('edit',15)}</button>
                    </div>
                  </td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${renderPagination(pgInfo, 'defaulters', 'inadimplentes')}
        `}
      </div>
    `;

    document.getElementById('defaulterSearch')?.addEventListener('input', debounce(e => {
      searchTerm = e.target.value;
      currentPage = 1;
      render();
    }, 250));

    container.querySelectorAll('[data-def-mode]').forEach(btn => {
      btn.onclick = () => {
        modeFilter = btn.dataset.defMode;
        currentPage = 1;
        render();
      };
    });

    bindPagination(container, 'defaulters', (newPage) => {
      currentPage = newPage;
      render();
    });

    container.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      const p = getPatients().find(x => x.id === b.dataset.edit);
      if (p) openPatientForm(p);
    }));

    container.querySelectorAll('[data-settle]').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      const pat = getPatients().find(x => x.id === b.dataset.settle);
      if (pat) openSettlePendingModal(pat, render);
    }));
  }

  render();
}

function openSettlePendingModal(patient, onChanged) {
  function drawModal(modal) {
    const pending = getTransactions()
      .filter(t => t.patientId === patient.id && t.type === 'income' && t.status !== 'paid')
      .sort((a, b) => toLocalDateKey(a.date).localeCompare(toLocalDateKey(b.date)));
    const total = pending.reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const body = modal.querySelector('.modal-body');

    body.innerHTML = pending.length === 0 ? `
      <div style="text-align:center;padding:28px 16px">
        <div style="color:var(--accent);margin-bottom:10px">${icon('checkCircle', 44)}</div>
        <h4 style="margin-bottom:6px">Todas as pendências foram quitadas!</h4>
        <p style="font-size:.86rem;color:var(--text-secondary)">${escapeHTML(patient.name)} não possui mais débitos pendentes.</p>
      </div>
    ` : `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;background:rgba(231,76,60,.07);border-radius:10px;margin-bottom:14px">
        <span style="font-size:.86rem;color:var(--text-secondary)">Total em aberto de <strong style="color:var(--text)">${escapeHTML(patient.name)}</strong></span>
        <strong style="font-size:1.1rem;color:var(--accent-danger)">${formatCurrency(total)}</strong>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;max-height:360px;overflow-y:auto">
        ${pending.map(t => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg)">
            <div>
              <div style="font-weight:600;font-size:.88rem">${escapeHTML(t.description)}</div>
              <div style="font-size:.76rem;color:var(--text-muted)">Vencimento: ${formatDate(t.date)} · ${escapeHTML(t.method || 'PIX')}</div>
            </div>
            <div style="display:flex;align-items:center;gap:10px">
              <strong style="color:var(--accent-danger)">${formatCurrency(t.amount)}</strong>
              <button type="button" class="btn btn-primary btn-sm settle-tx-btn" data-tx="${t.id}">${icon('check', 13)} Dar Baixa</button>
            </div>
          </div>
        `).join('')}
      </div>
    `;

    body.querySelectorAll('.settle-tx-btn').forEach(btn => {
      btn.onclick = () => {
        const tx = getTransactions().find(t => t.id === btn.dataset.tx);
        if (!tx) return;
        const saved = saveTransaction({ ...tx, status: 'paid', paidAt: new Date().toISOString() });
        const remaining = getTransactions().filter(t => t.patientId === patient.id && t.type === 'income' && t.status !== 'paid');
        if (remaining.length === 0 && patient.isDefaulter === true) {
          savePatient({ ...patient, isDefaulter: false });
          patient.isDefaulter = false;
        }
        toast.success(`Baixa confirmada (${formatCurrency(saved.amount)})!`);
        if (confirm('Deseja imprimir o Recibo de Pagamento agora?')) {
          printReceipt(saved, getClinicInfo(), patient);
        }
        drawModal(modal);
        onChanged();
      };
    });
  }

  const modal = openModal({
    title: `Pendências — ${escapeHTML(patient.name)}`,
    size: 'lg',
    content: '<div></div>',
    footer: `<button class="btn btn-secondary" id="closeSettleModalBtn">Fechar</button>`
  });
  modal.querySelector('#closeSettleModalBtn').onclick = () => modal.remove();
  drawModal(modal);
}
