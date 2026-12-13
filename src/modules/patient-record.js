import { icon } from '../utils/icons.js';
import { formatCurrency, formatDate, formatDateTime, formatPhone, formatCPF, getInitials, getAge, escapeHTML, isNoShow, localDateTimeStr, localDateStr, toLocalDateKey, compressImage } from '../utils/helpers.js';
import { getPatient, getClinicalRecords, saveClinicalRecord, deleteClinicalRecord, getPhotos, getTreatments, saveTreatment, deleteTreatment, getAppointments, saveAppointment, getTransactions, saveTransaction, getDocuments, saveDocument, deleteDocument, getData, getClinicInfo, getProceduresCatalog, getBudgets, saveBudget, deleteBudget, approveBudget, getOdontogram } from '../modules/store.js';
import { openModal, closeAllModals } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { openPatientForm } from './patients.js';
import { openTransactionForm, PAYMENT_METHODS } from './financial.js';
import { openApptForm } from './scheduling.js';
import { renderOdontogramModule } from '../components/odontogram.js';
import { renderHealthAlertBanner, renderAnamnesisTab, renderPhotosTab, openPrescriptionModal, openCertificateModal } from '../components/clinical-helpers.js';
import { printReceipt, printBudget } from '../utils/print.js';

let currentTab = 'dados';
const MAX_PDF_BYTES = 2 * 1024 * 1024;

export function renderPatientRecord(container, patientId) {
  const p = getPatient(patientId);
  if (!p) { container.innerHTML = '<div class="empty-state"><h3>Paciente não encontrado</h3></div>'; return; }

  const photos = getPhotos(patientId);
  const documents = getDocuments(patientId);
  const budgetsCount = getBudgets(patientId).length;
  const treatmentsCount = getTreatments(patientId).length;

  container.innerHTML = `
    <div style="margin-bottom:16px">
      <button class="btn btn-secondary btn-sm" onclick="location.hash='#/pacientes'">${icon('arrowLeft',16)} Voltar</button>
    </div>

    <div id="healthAlertSlot">${renderHealthAlertBanner(p)}</div>

    <div class="card" style="margin-bottom:20px">
      <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap">
        <div class="patient-avatar" style="width:72px;height:72px;font-size:1.4rem">${getInitials(p.name)}</div>
        <div style="flex:1">
          <h2 style="font-size:1.4rem;font-weight:700;margin-bottom:2px">${escapeHTML(p.name)}</h2>
          <div style="display:flex;gap:16px;flex-wrap:wrap;color:var(--text-secondary);font-size:.82rem">
            ${p.birth ? `<span>${getAge(p.birth)} anos</span>` : ''}
            ${p.phone ? `<span>${formatPhone(p.phone)}</span>` : ''}
            ${p.email ? `<span>${escapeHTML(p.email)}</span>` : ''}
          </div>
          <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">
            <span class="status-badge status-${p.status}">${p.status === 'active' ? 'Ativo' : 'Inativo'}</span>
            ${(p.tags||[]).map(t => `<span style="background:var(--primary-bg);color:var(--primary);padding:3px 10px;border-radius:12px;font-size:.72rem;font-weight:600">${escapeHTML(t)}</span>`).join('')}
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-secondary btn-sm" id="editPatientBtn">${icon('edit',14)} Editar</button>
          <button class="btn btn-secondary btn-sm" id="quickRxBtn">${icon('clipboard',14)} Receita</button>
          <button class="btn btn-secondary btn-sm" id="quickCertBtn">${icon('fileText',14)} Atestado</button>
          <button class="btn btn-primary btn-sm" id="quickSchedulePatBtn">${icon('calendar',14)} Agendar</button>
        </div>
      </div>
    </div>

    <div class="tabs" id="recordTabs">
      <button class="tab-btn ${currentTab==='dados'?'active':''}" data-tab="dados">Dados Pessoais</button>
      <button class="tab-btn ${currentTab==='anamnese'?'active':''}" data-tab="anamnese">${icon('heart', 13)} Anamnese</button>
      <button class="tab-btn ${currentTab==='historico'?'active':''}" data-tab="historico">Histórico Clínico</button>
      <button class="tab-btn ${currentTab==='odontograma'?'active':''}" data-tab="odontograma">Odontograma</button>
      <button class="tab-btn ${currentTab==='tratamentos'?'active':''}" data-tab="tratamentos" id="tabTreatBtn">Tratamentos & Orçamentos (${treatmentsCount + budgetsCount})</button>
      <button class="tab-btn ${currentTab==='fotos'?'active':''}" data-tab="fotos" id="tabPhotosBtn">Fotos (${photos.length})</button>
      <button class="tab-btn ${currentTab==='documentos'?'active':''}" data-tab="documentos" id="tabDocsBtn">Documentos (${documents.length})</button>
      <button class="tab-btn ${currentTab==='financeiro'?'active':''}" data-tab="financeiro">Financeiro</button>
      <button class="tab-btn ${currentTab==='agendamentos'?'active':''}" data-tab="agendamentos">Agendamentos</button>
    </div>
    <div id="tabContent"></div>
  `;

  function refreshHeaderBannerAndCounts() {
    const latest = getPatient(patientId) || p;
    const slot = document.getElementById('healthAlertSlot');
    if (slot) slot.innerHTML = renderHealthAlertBanner(latest);
    const phBtn = document.getElementById('tabPhotosBtn');
    const docBtn = document.getElementById('tabDocsBtn');
    const trBtn = document.getElementById('tabTreatBtn');
    if (phBtn) phBtn.textContent = `Fotos (${getPhotos(patientId).length})`;
    if (docBtn) docBtn.textContent = `Documentos (${getDocuments(patientId).length})`;
    if (trBtn) trBtn.textContent = `Tratamentos & Orçamentos (${getTreatments(patientId).length + getBudgets(patientId).length})`;
  }

  document.getElementById('editPatientBtn').onclick = () => openPatientForm(getPatient(patientId) || p);
  document.getElementById('quickRxBtn').onclick = () => openPrescriptionModal(getPatient(patientId) || p, '', () => { refreshHeaderBannerAndCounts(); if (currentTab === 'documentos') renderTab(); });
  document.getElementById('quickCertBtn').onclick = () => openCertificateModal(getPatient(patientId) || p, '', () => { refreshHeaderBannerAndCounts(); if (currentTab === 'documentos') renderTab(); });
  document.getElementById('quickSchedulePatBtn').onclick = () => {
    openApptForm({ patientId }, null, () => {
      if (currentTab === 'agendamentos') renderTab();
    });
  };

  container.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      currentTab = btn.dataset.tab;
      container.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderTab();
    });
  });

  function renderTab() {
    const tc = document.getElementById('tabContent');
    if (!tc) return;
    const latestPatient = getPatient(patientId) || p;
    refreshHeaderBannerAndCounts();

    switch (currentTab) {
      case 'dados': renderDados(tc, latestPatient); break;
      case 'anamnese': renderAnamnesisTab(tc, patientId, refreshHeaderBannerAndCounts); break;
      case 'historico': renderHistorico(tc, patientId, latestPatient, refreshHeaderBannerAndCounts); break;
      case 'odontograma': renderOdontogramModule(tc, patientId); break;
      case 'fotos': renderPhotosTab(tc, patientId, refreshHeaderBannerAndCounts); break;
      case 'documentos': renderDocumentos(tc, patientId, refreshHeaderBannerAndCounts); break;
      case 'tratamentos': renderTratamentosEOrcamentos(tc, patientId, latestPatient, refreshHeaderBannerAndCounts); break;
      case 'financeiro': renderFinanceiro(tc, patientId, latestPatient); break;
      case 'agendamentos': renderAgendamentos(tc, patientId); break;
    }
  }
  renderTab();
}

function renderDados(tc, p) {
  tc.innerHTML = `<div class="card"><div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Nome Completo</label><span style="font-weight:600">${escapeHTML(p.name)}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">CPF</label><span>${formatCPF(p.cpf)||'-'}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Telefone</label><span>${formatPhone(p.phone)||'-'}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Email</label><span>${escapeHTML(p.email||'-')}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Data de Nascimento</label><span>${formatDate(p.birth)||'-'} ${p.birth?'('+getAge(p.birth)+' anos)':''}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Gênero</label><span>${p.gender==='M'?'Masculino':p.gender==='F'?'Feminino':p.gender||'-'}</span></div>
    <div style="grid-column:span 2"><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Endereço</label><span>${escapeHTML(p.address||'-')}</span></div>
    <div style="grid-column:span 2"><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Observações</label><span>${escapeHTML(p.notes||'Nenhuma observação')}</span></div>
  </div></div>`;
}

// ─── Histórico Clínico (Editável + Busca + Receita/Atestado) ─
function renderHistorico(tc, patientId, patient, onCountsChanged) {
  let filterQ = '';

  function draw() {
    const allRecords = getClinicalRecords(patientId);
    let sorted = [...allRecords].sort((a,b) => new Date(b.date || b.createdAt || 0) - new Date(a.date || a.createdAt || 0));
    if (filterQ.trim()) {
      const q = filterQ.toLowerCase().trim();
      sorted = sorted.filter(r =>
        (r.procedure && r.procedure.toLowerCase().includes(q)) ||
        (r.tooth && String(r.tooth).toLowerCase().includes(q)) ||
        (r.notes && r.notes.toLowerCase().includes(q)) ||
        (r.dentist && r.dentist.toLowerCase().includes(q))
      );
    }

    tc.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:16px">
        <div class="header-search" style="position:relative;max-width:300px;width:100%">
          ${icon('search', 15)}
          <input type="text" id="recSearchInput" placeholder="Filtrar por dente, procedimento ou nota..." value="${escapeHTML(filterQ)}" style="width:100%"/>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-secondary btn-sm" id="histRxBtn">${icon('clipboard', 14)} Emitir Receita</button>
          <button class="btn btn-secondary btn-sm" id="histCertBtn">${icon('fileText', 14)} Emitir Atestado</button>
          <button class="btn btn-primary btn-sm" id="addRecordBtn">${icon('plus',14)} Novo Registro</button>
        </div>
      </div>
      ${sorted.length === 0 ? '<div class="card"><div class="empty-state"><h3>Nenhum registro clínico</h3><p>Registre a evolução do paciente ou ajuste sua busca.</p></div></div>' : `
      <div class="card"><div class="timeline">
        ${sorted.map(r => `
          <div class="timeline-item" style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
            <div style="flex:1">
              <div class="t-date">${formatDateTime(r.date)}</div>
              <div class="t-title">${escapeHTML(r.procedure)} ${r.tooth ? `<span style="background:var(--primary-bg);color:var(--primary);padding:1px 7px;border-radius:8px;font-size:.72rem;margin-left:4px">Dente ${escapeHTML(r.tooth)}</span>` : ''}</div>
              <div class="t-desc">${escapeHTML(r.dentist)} — ${escapeHTML(r.notes || 'Sem observações')}</div>
            </div>
            <div class="action-cell" style="flex-shrink:0">
              <button title="Editar registro" data-edit-rec="${r.id}">${icon('edit', 13)}</button>
              <button title="Excluir registro" data-del-rec="${r.id}">${icon('trash', 13)}</button>
            </div>
          </div>
        `).join('')}
      </div></div>`}
    `;

    tc.querySelector('#recSearchInput')?.addEventListener('input', (e) => {
      filterQ = e.target.value;
      draw();
    });
    tc.querySelector('#histRxBtn')?.addEventListener('click', () => openPrescriptionModal(patient, '', onCountsChanged));
    tc.querySelector('#histCertBtn')?.addEventListener('click', () => openCertificateModal(patient, '', onCountsChanged));
    tc.querySelector('#addRecordBtn')?.addEventListener('click', () => openClinicalRecordModal(patientId, null, draw));

    tc.querySelectorAll('[data-edit-rec]').forEach(btn => {
      btn.onclick = () => {
        const rec = getClinicalRecords(patientId).find(r => r.id === btn.dataset.editRec);
        if (rec) openClinicalRecordModal(patientId, rec, draw);
      };
    });
    tc.querySelectorAll('[data-del-rec]').forEach(btn => {
      btn.onclick = () => {
        if (confirm('Excluir este registro clínico do histórico?')) {
          deleteClinicalRecord(btn.dataset.delRec);
          toast.success('Registro excluído.');
          draw();
        }
      };
    });
  }

  draw();
}

function openClinicalRecordModal(patientId, existing, onSaved) {
  const isEdit = !!existing;
  const dentists = getData().settings?.dentists || [];
  let isSubmitting = false;

  const initDate = existing?.date ? localDateTimeStr(new Date(existing.date)) : localDateTimeStr();

  const modal = openModal({
    title: isEdit ? 'Editar Registro Clínico' : 'Novo Registro Clínico',
    content: `
      <div class="form-row">
        <div class="form-group"><label>Procedimento *</label><input type="text" id="recProc" value="${escapeHTML(existing?.procedure || '')}"/></div>
        <div class="form-group"><label>Dente (opcional)</label><input type="text" id="recTooth" value="${escapeHTML(existing?.tooth || '')}" placeholder="Ex: 36"/></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Dentista</label>
          <select id="recDentist">
            ${dentists.length === 0 ? '<option value="Recepção">Recepção</option>' : dentists.map(d => `<option value="${escapeHTML(d.name)}" ${existing?.dentist === d.name ? 'selected' : ''}>${escapeHTML(d.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Data e Hora</label><input type="datetime-local" id="recDate" value="${initDate}"/></div>
      </div>
      <div class="form-group"><label>Evolução / Observações</label><textarea id="recNotes" rows="3">${escapeHTML(existing?.notes || '')}</textarea></div>
    `,
    footer: `<button class="btn btn-secondary" id="cancelRecBtn">Cancelar</button>
      <button class="btn btn-primary" id="saveRecBtn">${isEdit ? 'Salvar Alterações' : 'Salvar Registro'}</button>`
  });

  modal.querySelector('#cancelRecBtn').onclick = () => modal.remove();
  modal.querySelector('#saveRecBtn').onclick = () => {
    if (isSubmitting) return;
    const proc = modal.querySelector('#recProc').value.trim();
    if (!proc) { toast.error('Procedimento é obrigatório'); return; }
    isSubmitting = true;
    const dateInput = modal.querySelector('#recDate').value;
    saveClinicalRecord({
      ...(existing || {}),
      patientId,
      procedure: proc,
      tooth: modal.querySelector('#recTooth').value.trim(),
      dentist: modal.querySelector('#recDentist').value,
      date: dateInput ? new Date(dateInput).toISOString() : new Date().toISOString(),
      notes: modal.querySelector('#recNotes').value.trim()
    });
    closeAllModals();
    toast.success(isEdit ? 'Registro atualizado!' : 'Registro salvo!');
    if (onSaved) onSaved();
  };
}

// ─── Tratamentos Vivos & Orçamentos Conectados ───────────
function renderTratamentosEOrcamentos(tc, patientId, patient, onCountsChanged) {
  function draw() {
    const budgets = getBudgets(patientId).sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    const treatments = getTreatments(patientId).sort((a, b) => new Date(b.startDate || b.createdAt || 0) - new Date(a.startDate || a.createdAt || 0));

    tc.innerHTML = `
      <!-- SEÇÃO 1: ORÇAMENTOS / PLANOS DE TRATAMENTO -->
      <div class="card" style="margin-bottom:20px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px">
          <div>
            <h4 style="font-weight:700;margin:0;display:flex;align-items:center;gap:8px">${icon('clipboard', 17)} Orçamentos & Planos de Tratamento</h4>
            <p style="font-size:.76rem;color:var(--text-muted);margin:2px 0 0">Ao aprovar um orçamento, o tratamento e as parcelas financeiras são criados automaticamente.</p>
          </div>
          <button class="btn btn-primary btn-sm" id="addBudgetBtn">${icon('plus', 14)} Novo Orçamento</button>
        </div>

        ${budgets.length === 0 ? `
          <div style="text-align:center;padding:22px;border:1px dashed var(--border);border-radius:10px;color:var(--text-muted);font-size:.84rem">
            Nenhum orçamento criado para este paciente. Clique em <strong>Novo Orçamento</strong> (você pode importar achados direto do Odontograma!).
          </div>
        ` : `
          <div style="display:flex;flex-direction:column;gap:10px">
            ${budgets.map(b => {
              const statusMap = { draft: { cls: 'pending', lbl: 'Aguardando Aprovação' }, approved: { cls: 'completed', lbl: 'Aprovado' }, rejected: { cls: 'cancelled', lbl: 'Recusado' } };
              const st = statusMap[b.status] || statusMap.draft;
              return `
                <div class="treatment-live-card">
                  <div style="flex:1;min-width:220px">
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
                      <span style="font-weight:700;font-size:.94rem">Orçamento #${escapeHTML(String(b.id).slice(0, 6).toUpperCase())}</span>
                      <span class="status-badge status-${st.cls}" style="font-size:.7rem">${st.lbl}</span>
                      <span style="font-size:.75rem;color:var(--text-muted)">${formatDate(b.createdAt)} · ${escapeHTML(b.dentist || 'Equipe')}</span>
                    </div>
                    <div style="font-size:.8rem;color:var(--text-secondary)">
                      ${(b.items || []).map(it => `${escapeHTML(it.procedure)}${it.tooth ? ` (D${escapeHTML(it.tooth)})` : ''} ×${it.qty || 1}`).join(' · ')}
                    </div>
                  </div>
                  <div style="text-align:right;margin-right:8px">
                    <div style="font-size:1.05rem;font-weight:800;color:var(--primary)">${formatCurrency(b.total)}</div>
                    ${b.discount > 0 ? `<div style="font-size:.72rem;color:var(--accent)">Desconto: −${formatCurrency(b.discount)}</div>` : ''}
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap">
                    <button type="button" class="btn btn-secondary btn-sm print-budget-btn" data-id="${b.id}" title="Imprimir Orçamento PDF">${icon('printer', 13)} PDF</button>
                    ${b.status !== 'approved' ? `<button type="button" class="btn btn-primary btn-sm approve-budget-btn" data-id="${b.id}" style="background:var(--accent);border-color:var(--accent)">${icon('checkCircle', 13)} Aprovar</button>` : ''}
                    ${b.status !== 'approved' ? `<button type="button" class="btn btn-secondary btn-sm edit-budget-btn" data-id="${b.id}" title="Editar">${icon('edit', 13)}</button>` : ''}
                    <button type="button" class="btn btn-danger btn-sm del-budget-btn" data-id="${b.id}" title="Excluir">${icon('trash', 13)}</button>
                  </div>
                </div>`;
            }).join('')}
          </div>
        `}
      </div>

      <!-- SEÇÃO 2: TRATAMENTOS ATIVOS E CONCLUÍDOS (COM AÇÕES REAIS!) -->
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:16px">
          <div>
            <h4 style="font-weight:700;margin:0;display:flex;align-items:center;gap:8px">${icon('activity', 17)} Tratamentos em Andamento & Histórico</h4>
            <p style="font-size:.76rem;color:var(--text-muted);margin:2px 0 0">Avance sessões, registre pagamentos vinculados ao Financeiro e acompanhe o saldo real.</p>
          </div>
          <button class="btn btn-primary btn-sm" id="addTreatBtn">${icon('plus',14)} Novo Tratamento</button>
        </div>

        ${treatments.length === 0 ? '<div class="empty-state"><h3>Nenhum tratamento registrado</h3></div>' : `
        <div style="display:flex;flex-direction:column;gap:12px">
          ${treatments.map(t => {
            const val = Number(t.value) || 0;
            const paid = Number(t.paid) || 0;
            const remaining = Math.max(0, val - paid);
            const pct = Math.min(100, Math.round((Number(t.completedSessions || 0) / Math.max(1, Number(t.totalSessions || 1))) * 100));
            return `
            <div class="treatment-live-card" style="flex-direction:column;align-items:stretch;gap:12px">
              <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap">
                <div style="flex:1;min-width:220px">
                  <div style="font-weight:700;font-size:.96rem;margin-bottom:3px">${escapeHTML(t.procedure)}</div>
                  <div style="font-size:.8rem;color:var(--text-secondary)">${escapeHTML(t.dentist || 'Recepção')} · Início: ${formatDate(t.startDate)}</div>
                  <div style="display:flex;align-items:center;gap:10px;margin-top:10px">
                    <div style="flex:1;height:8px;background:var(--border);border-radius:999px;overflow:hidden">
                      <div style="height:100%;width:100%;transform-origin:left center;transform:scaleX(${pct/100});background:${t.status==='completed'?'var(--accent)':'var(--primary)'};border-radius:999px;transition:transform .8s cubic-bezier(0.16, 1, 0.3, 1)"></div>
                    </div>
                    <span style="font-size:.76rem;font-weight:700;color:var(--text-secondary)">${t.completedSessions}/${t.totalSessions} sessões (${pct}%)</span>
                  </div>
                </div>
                <div style="text-align:right">
                  <div style="font-weight:800;font-size:1.05rem;color:var(--primary)">${formatCurrency(val)}</div>
                  <div style="font-size:.76rem;color:var(--accent);font-weight:600">Pago: ${formatCurrency(paid)}</div>
                  ${remaining > 0 ? `<div style="font-size:.76rem;color:var(--accent-danger);font-weight:600">Restante: ${formatCurrency(remaining)}</div>` : `<div style="font-size:.74rem;color:var(--accent)">Quitado ✓</div>`}
                  <span class="status-badge status-${t.status === 'completed' ? 'completed' : 'pending'}" style="margin-top:4px;display:inline-block">
                    ${t.status === 'completed' ? 'Concluído' : 'Em andamento'}
                  </span>
                </div>
              </div>

              <div style="display:flex;gap:8px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border-light)">
                ${t.status !== 'completed' ? `<button type="button" class="btn btn-primary btn-sm tr-next-sess-btn" data-id="${t.id}">${icon('plus', 13)} +1 Sessão</button>` : ''}
                ${remaining > 0 ? `<button type="button" class="btn btn-secondary btn-sm tr-pay-btn" data-id="${t.id}" style="color:var(--accent);border-color:rgba(0,196,140,.4)">${icon('dollar', 13)} Registrar Pagamento</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm tr-toggle-done-btn" data-id="${t.id}">
                  ${t.status === 'completed' ? 'Reabrir' : `${icon('check', 13)} Concluir`}
                </button>
                <button type="button" class="btn btn-secondary btn-sm tr-edit-btn" data-id="${t.id}">${icon('edit', 13)} Editar</button>
                <div style="flex:1"></div>
                <button type="button" class="btn btn-danger btn-sm tr-del-btn" data-id="${t.id}" title="Excluir tratamento">${icon('trash', 13)}</button>
              </div>
            </div>`;
          }).join('')}
        </div>`}
      </div>
    `;

    // Orçamentos listeners
    tc.querySelector('#addBudgetBtn').onclick = () => openBudgetBuilderModal(patientId, patient, null, () => { onCountsChanged(); draw(); });
    tc.querySelectorAll('.print-budget-btn').forEach(btn => {
      btn.onclick = () => {
        const b = getBudgets(patientId).find(x => x.id === btn.dataset.id);
        if (b) printBudget(b, getClinicInfo(), patient);
      };
    });
    tc.querySelectorAll('.edit-budget-btn').forEach(btn => {
      btn.onclick = () => {
        const b = getBudgets(patientId).find(x => x.id === btn.dataset.id);
        if (b) openBudgetBuilderModal(patientId, patient, b, () => { onCountsChanged(); draw(); });
      };
    });
    tc.querySelectorAll('.approve-budget-btn').forEach(btn => {
      btn.onclick = () => {
        const b = getBudgets(patientId).find(x => x.id === btn.dataset.id);
        if (b) openApproveBudgetModal(b, () => { onCountsChanged(); draw(); });
      };
    });
    tc.querySelectorAll('.del-budget-btn').forEach(btn => {
      btn.onclick = () => {
        if (confirm('Excluir este orçamento?')) {
          deleteBudget(btn.dataset.id);
          toast.success('Orçamento excluído.');
          onCountsChanged();
          draw();
        }
      };
    });

    // Tratamentos listeners
    tc.querySelector('#addTreatBtn').onclick = () => openTreatmentFormModal(patientId, null, () => { onCountsChanged(); draw(); });

    tc.querySelectorAll('.tr-next-sess-btn').forEach(btn => {
      btn.onclick = () => {
        const tr = getTreatments(patientId).find(x => x.id === btn.dataset.id);
        if (!tr) return;
        const nextSess = Math.min(Number(tr.totalSessions || 1), Number(tr.completedSessions || 0) + 1);
        const reachedEnd = nextSess >= Number(tr.totalSessions || 1);
        const note = prompt(`Registrar Sessão ${nextSess}/${tr.totalSessions} de "${tr.procedure}".\nObservação clínica (salva no Histórico Clínico):`, `Sessão ${nextSess}/${tr.totalSessions} realizada.`);
        if (note === null) return;

        saveTreatment({
          ...tr,
          completedSessions: nextSess,
          status: reachedEnd ? 'completed' : 'in_progress'
        });
        saveClinicalRecord({
          patientId,
          procedure: tr.procedure,
          dentist: tr.dentist || 'Recepção',
          date: new Date().toISOString(),
          notes: note.trim() || `Sessão ${nextSess}/${tr.totalSessions} concluída.`,
          tooth: ''
        });
        toast.success(reachedEnd ? `Sessão ${nextSess}/${tr.totalSessions} registrada — Tratamento Concluído!` : `Sessão ${nextSess}/${tr.totalSessions} registrada no Histórico Clínico!`);
        draw();
      };
    });

    tc.querySelectorAll('.tr-pay-btn').forEach(btn => {
      btn.onclick = () => {
        const tr = getTreatments(patientId).find(x => x.id === btn.dataset.id);
        if (!tr) return;
        const rem = Math.max(0, (Number(tr.value) || 0) - (Number(tr.paid) || 0));
        openTransactionForm({
          type: 'income',
          prefillPatientId: patientId,
          prefillTreatmentId: tr.id,
          prefillDesc: tr.procedure,
          prefillAmount: rem > 0 ? rem.toFixed(2) : '',
          prefillDentist: tr.dentist || '',
          onSaved: () => draw()
        });
      };
    });

    tc.querySelectorAll('.tr-toggle-done-btn').forEach(btn => {
      btn.onclick = () => {
        const tr = getTreatments(patientId).find(x => x.id === btn.dataset.id);
        if (!tr) return;
        const newStatus = tr.status === 'completed' ? 'in_progress' : 'completed';
        saveTreatment({
          ...tr,
          status: newStatus,
          completedSessions: newStatus === 'completed' ? Math.max(tr.completedSessions, tr.totalSessions) : tr.completedSessions
        });
        toast.success(newStatus === 'completed' ? 'Tratamento concluído!' : 'Tratamento reaberto!');
        draw();
      };
    });

    tc.querySelectorAll('.tr-edit-btn').forEach(btn => {
      btn.onclick = () => {
        const tr = getTreatments(patientId).find(x => x.id === btn.dataset.id);
        if (tr) openTreatmentFormModal(patientId, tr, draw);
      };
    });

    tc.querySelectorAll('.tr-del-btn').forEach(btn => {
      btn.onclick = () => {
        if (confirm('Excluir este tratamento? (As transações já lançadas no Financeiro não serão apagadas.)')) {
          deleteTreatment(btn.dataset.id);
          toast.success('Tratamento excluído.');
          onCountsChanged();
          draw();
        }
      };
    });
  }

  draw();
}

function openTreatmentFormModal(patientId, existing, onSaved) {
  const isEdit = !!existing;
  const dentists = getData().settings?.dentists || [];
  const catalog = getProceduresCatalog();
  let isSubmitting = false;

  const modal = openModal({
    title: isEdit ? 'Editar Tratamento' : 'Novo Tratamento',
    content: `
      <div class="form-group">
        <label>Procedimento *</label>
        <input type="text" id="trProc" list="trCatalogList" value="${escapeHTML(existing?.procedure || '')}" placeholder="Digite ou selecione do catálogo..."/>
        <datalist id="trCatalogList">${catalog.map(c => `<option value="${escapeHTML(c.name)}"></option>`).join('')}</datalist>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Total de Sessões</label><input type="number" id="trSess" value="${existing?.totalSessions || 1}" min="1"/></div>
        <div class="form-group"><label>Sessões Concluídas</label><input type="number" id="trDoneSess" value="${existing?.completedSessions || 0}" min="0"/></div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Valor Total (R$)</label><input type="number" id="trValue" step="0.01" min="0" value="${existing ? existing.value : ''}"/></div>
        <div class="form-group"><label>Dentista</label>
          <select id="trDentist">
            ${dentists.length === 0 ? '<option value="Recepção">Recepção</option>' : dentists.map(d => `<option value="${escapeHTML(d.name)}" ${existing?.dentist === d.name ? 'selected' : ''}>${escapeHTML(d.name)}</option>`).join('')}
          </select>
        </div>
      </div>
    `,
    footer: `<button class="btn btn-secondary" id="cancelTrBtn">Cancelar</button>
      <button class="btn btn-primary" id="saveTrBtn">${isEdit ? 'Salvar Alterações' : 'Salvar'}</button>`
  });

  modal.querySelector('#trProc').addEventListener('change', (e) => {
    const match = catalog.find(c => c.name.toLowerCase() === e.target.value.trim().toLowerCase());
    const vEl = modal.querySelector('#trValue');
    if (match && match.defaultPrice > 0 && !vEl.value) vEl.value = match.defaultPrice.toFixed(2);
  });

  modal.querySelector('#cancelTrBtn').onclick = () => modal.remove();
  modal.querySelector('#saveTrBtn').onclick = () => {
    if (isSubmitting) return;
    const proc = modal.querySelector('#trProc').value.trim();
    if (!proc) { toast.error('Informe o procedimento'); return; }
    isSubmitting = true;
    const totalSess = Math.max(1, parseInt(modal.querySelector('#trSess').value, 10) || 1);
    const doneSess = Math.min(totalSess, Math.max(0, parseInt(modal.querySelector('#trDoneSess').value, 10) || 0));
    saveTreatment({
      ...(existing || {}),
      patientId,
      procedure: proc,
      totalSessions: totalSess,
      completedSessions: doneSess,
      value: Math.max(0, Number(modal.querySelector('#trValue').value) || 0),
      paid: existing ? (Number(existing.paid) || 0) : 0,
      dentist: modal.querySelector('#trDentist').value,
      status: doneSess >= totalSess ? 'completed' : 'in_progress',
      startDate: existing?.startDate || new Date().toISOString()
    });
    closeAllModals();
    toast.success(isEdit ? 'Tratamento atualizado!' : 'Tratamento criado!');
    if (onSaved) onSaved();
  };
}

function openBudgetBuilderModal(patientId, patient, existing, onSaved) {
  const isEdit = !!existing;
  const catalog = getProceduresCatalog();
  const dentists = getData().settings?.dentists || [];
  let items = existing?.items?.length ? existing.items.map(x => ({ ...x })) : [{ procedure: catalog[0]?.name || 'Avaliação', tooth: '', qty: 1, unitPrice: catalog[0]?.defaultPrice || 100 }];

  const modal = openModal({
    title: isEdit ? 'Editar Orçamento' : `Novo Orçamento — ${escapeHTML(patient.name)}`,
    size: 'lg',
    content: `
      <div class="form-row">
        <div class="form-group"><label>Dentista Responsável</label>
          <select id="bgDentist">
            ${dentists.length === 0 ? '<option value="Recepção">Recepção</option>' : dentists.map(d => `<option value="${escapeHTML(d.name)}" ${existing?.dentist === d.name ? 'selected' : ''}>${escapeHTML(d.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Forma de Pagamento Sugerida</label>
          <select id="bgMethod">${PAYMENT_METHODS.map(m => `<option ${existing?.method === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px">
        <strong style="font-size:.86rem">Itens do Plano de Tratamento</strong>
        <div style="display:flex;gap:6px">
          <button type="button" class="btn btn-secondary btn-sm" id="importOdontoBtn">${icon('tooth', 13)} Importar do Odontograma</button>
          <button type="button" class="btn btn-primary btn-sm" id="addBgItemBtn">${icon('plus', 13)} Item</button>
        </div>
      </div>

      <div id="bgItemsList" style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px;max-height:260px;overflow-y:auto"></div>

      <div class="form-row">
        <div class="form-group"><label>Desconto (R$)</label><input type="number" id="bgDiscount" step="0.01" min="0" value="${existing?.discount || 0}"/></div>
        <div class="form-group"><label>Total Líquido</label><div id="bgTotalDisplay" style="font-size:1.3rem;font-weight:800;color:var(--primary);padding-top:6px">R$ 0,00</div></div>
      </div>
      <div class="form-group"><label>Observações / Validade do Orçamento</label><textarea id="bgNotes" rows="2" placeholder="Ex: Orçamento válido por 30 dias...">${escapeHTML(existing?.notes || 'Orçamento válido por 30 dias.')}</textarea></div>
    `,
    footer: `<button class="btn btn-secondary" id="cancelBgBtn">Cancelar</button>
      <button class="btn btn-primary" id="saveBgBtn">${isEdit ? 'Salvar Orçamento' : 'Criar Orçamento'}</button>`
  });

  modal.querySelector('#cancelBgBtn').onclick = () => modal.remove();

  function updateTotal() {
    const subtotal = items.reduce((s, it) => s + (Number(it.qty || 1) * Number(it.unitPrice || 0)), 0);
    const disc = Math.max(0, Number(modal.querySelector('#bgDiscount').value) || 0);
    const total = Math.max(0, subtotal - disc);
    modal.querySelector('#bgTotalDisplay').textContent = formatCurrency(total);
  }

  function renderItems() {
    const listEl = modal.querySelector('#bgItemsList');
    listEl.innerHTML = items.map((it, i) => `
      <div style="display:grid;grid-template-columns:2fr 70px 65px 110px 32px;gap:6px;align-items:center;padding:8px;background:var(--bg-subtle);border:1px solid var(--border);border-radius:8px">
        <select class="bg-it-proc" data-idx="${i}" style="font-size:.82rem;padding:6px">
          ${catalog.map(c => `<option value="${escapeHTML(c.name)}" data-price="${c.defaultPrice || 0}" ${it.procedure === c.name ? 'selected' : ''}>${escapeHTML(c.name)}</option>`).join('')}
          ${!catalog.some(c => c.name === it.procedure) ? `<option value="${escapeHTML(it.procedure)}" selected>${escapeHTML(it.procedure)}</option>` : ''}
        </select>
        <input type="text" class="bg-it-tooth" data-idx="${i}" value="${escapeHTML(it.tooth || '')}" placeholder="Dente" style="font-size:.82rem;padding:6px"/>
        <input type="number" class="bg-it-qty" data-idx="${i}" value="${it.qty || 1}" min="1" title="Qtd" style="font-size:.82rem;padding:6px"/>
        <input type="number" class="bg-it-price" data-idx="${i}" value="${it.unitPrice || 0}" step="0.01" min="0" title="Valor Unit." style="font-size:.82rem;padding:6px"/>
        <button type="button" class="btn btn-danger btn-sm bg-it-del" data-idx="${i}" style="padding:5px">${icon('trash', 12)}</button>
      </div>
    `).join('');

    listEl.querySelectorAll('.bg-it-proc').forEach(el => {
      el.onchange = () => {
        const idx = Number(el.dataset.idx);
        items[idx].procedure = el.value;
        const suggested = Number(el.selectedOptions[0]?.dataset?.price || 0);
        if (suggested > 0) {
          items[idx].unitPrice = suggested;
          listEl.querySelector(`.bg-it-price[data-idx="${idx}"]`).value = suggested;
        }
        updateTotal();
      };
    });
    listEl.querySelectorAll('.bg-it-tooth').forEach(el => { el.oninput = () => { items[Number(el.dataset.idx)].tooth = el.value; }; });
    listEl.querySelectorAll('.bg-it-qty').forEach(el => { el.oninput = () => { items[Number(el.dataset.idx)].qty = Math.max(1, Number(el.value) || 1); updateTotal(); }; });
    listEl.querySelectorAll('.bg-it-price').forEach(el => { el.oninput = () => { items[Number(el.dataset.idx)].unitPrice = Math.max(0, Number(el.value) || 0); updateTotal(); }; });
    listEl.querySelectorAll('.bg-it-del').forEach(el => {
      el.onclick = () => {
        if (items.length <= 1) { toast.info('O orçamento precisa ter pelo menos 1 item.'); return; }
        items.splice(Number(el.dataset.idx), 1);
        renderItems();
      };
    });
    updateTotal();
  }

  modal.querySelector('#addBgItemBtn').onclick = () => {
    items.push({ procedure: catalog[1]?.name || 'Restauração', tooth: '', qty: 1, unitPrice: catalog[1]?.defaultPrice || 200 });
    renderItems();
  };

  // Integração Odontograma -> Orçamento em 1 clique!
  modal.querySelector('#importOdontoBtn').onclick = () => {
    const odo = getOdontogram(patientId);
    const condToProc = {
      cavity: 'Restauração',
      rootCanal: 'Canal',
      crown: 'Prótese',
      implant: 'Implante'
    };
    const imported = [];
    for (const [toothStr, faces] of Object.entries(odo)) {
      if (isNaN(Number(toothStr)) || !faces || typeof faces !== 'object') continue;
      const conds = new Set(Object.values(faces).filter(v => condToProc[v]));
      for (const c of conds) {
        const procName = condToProc[c];
        const catMatch = catalog.find(x => x.name.toLowerCase().includes(procName.toLowerCase()));
        imported.push({
          procedure: catMatch ? catMatch.name : procName,
          tooth: toothStr,
          qty: 1,
          unitPrice: catMatch ? (catMatch.defaultPrice || 250) : 250
        });
      }
    }
    if (imported.length === 0) {
      toast.info('Nenhum achado clínico (Cárie, Canal, Coroa ou Implante) encontrado no Odontograma.');
      return;
    }
    items = imported;
    renderItems();
    toast.success(`${imported.length} item(ns) importado(s) do Odontograma!`);
  };

  modal.querySelector('#bgDiscount').addEventListener('input', updateTotal);
  renderItems();

  modal.querySelector('#saveBgBtn').onclick = () => {
    if (items.length === 0) { toast.error('Adicione ao menos 1 item'); return; }
    saveBudget({
      ...(existing || {}),
      patientId,
      patientName: patient.name,
      dentist: modal.querySelector('#bgDentist').value,
      method: modal.querySelector('#bgMethod').value,
      items,
      discount: Math.max(0, Number(modal.querySelector('#bgDiscount').value) || 0),
      notes: modal.querySelector('#bgNotes').value.trim()
    });
    closeAllModals();
    toast.success(isEdit ? 'Orçamento atualizado!' : 'Orçamento criado!');
    if (onSaved) onSaved();
  };
}

function openApproveBudgetModal(budget, onApproved) {
  const modal = openModal({
    title: 'Aprovar Orçamento & Gerar Financeiro',
    content: `
      <div style="padding:12px 14px;background:rgba(0,196,140,.08);border:1px solid rgba(0,196,140,.3);border-radius:10px;margin-bottom:14px">
        <div style="font-size:.84rem;color:var(--text-secondary)">Valor Total do Orçamento:</div>
        <div style="font-size:1.35rem;font-weight:800;color:var(--accent)">${formatCurrency(budget.total)}</div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Forma de Pagamento</label>
          <select id="apMethod">${PAYMENT_METHODS.map(m => `<option ${budget.method === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
        </div>
        <div class="form-group"><label>Parcelas (1x a 24x)</label>
          <input type="number" id="apInstallments" min="1" max="24" value="${budget.installments || 1}"/>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group"><label>Data do 1º Pagamento</label><input type="date" id="apDate" value="${localDateStr()}"/></div>
        <div class="form-group" style="display:flex;align-items:flex-end">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:8px;font-weight:500">
            <input type="checkbox" id="apFirstPaid" checked /> 1ª parcela já paga hoje
          </label>
        </div>
      </div>
    `,
    footer: `<button class="btn btn-secondary" id="cancelApBtn">Cancelar</button>
      <button class="btn btn-primary" id="confirmApBtn" style="background:var(--accent);border-color:var(--accent)">${icon('checkCircle', 15)} Aprovar e Lançar no Caixa</button>`
  });

  modal.querySelector('#cancelApBtn').onclick = () => modal.remove();
  modal.querySelector('#confirmApBtn').onclick = () => {
    const res = approveBudget(budget.id, {
      method: modal.querySelector('#apMethod').value,
      installments: parseInt(modal.querySelector('#apInstallments').value, 10) || 1,
      firstPaid: modal.querySelector('#apFirstPaid').checked,
      startDate: modal.querySelector('#apDate').value || localDateStr()
    });
    closeAllModals();
    if (res) {
      toast.success('Orçamento aprovado! Tratamento e parcelas gerados automaticamente.');
      if (onApproved) onApproved();
    }
  };
}

// ─── Aba Financeiro do Prontuário (Interativa!) ──────────
function renderFinanceiro(tc, patientId, patient) {
  function draw() {
    const transactions = getTransactions().filter(t => t.patientId === patientId);
    const totalPaid = transactions.filter(t => t.type === 'income' && t.status === 'paid').reduce((s, t) => s + (Number(t.amount)||0), 0);
    const totalPending = transactions.filter(t => t.type === 'income' && t.status !== 'paid').reduce((s, t) => s + (Number(t.amount)||0), 0);
    const sorted = [...transactions].sort((a, b) => {
      const da = toLocalDateKey(a.date);
      const db = toLocalDateKey(b.date);
      if (da !== db) return db.localeCompare(da);
      return (new Date(b.createdAt || b.updatedAt || 0).getTime() || 0) - (new Date(a.createdAt || a.updatedAt || 0).getTime() || 0);
    });

    tc.innerHTML = `
      <div style="display:flex;justify-content:flex-end;margin-bottom:14px">
        <button class="btn btn-primary btn-sm" id="patAddPayBtn">${icon('plus', 14)} Lançar Pagamento</button>
      </div>
      <div class="financial-summary">
        <div class="card fin-card income"><h3>${formatCurrency(totalPaid)}</h3><span>Total Pago</span></div>
        <div class="card fin-card expense"><h3>${formatCurrency(totalPending)}</h3><span>Pendente (A Receber)</span></div>
        <div class="card fin-card balance"><h3>${formatCurrency(totalPaid + totalPending)}</h3><span>Total Geral</span></div>
      </div>
      <div class="card">
        ${sorted.length === 0 ? '<div class="empty-state"><h3>Nenhuma transação registrada</h3></div>' : `
        <div style="overflow-x:auto">
          <table class="data-table"><thead><tr><th>Data</th><th>Descrição</th><th>Dentista</th><th>Método</th><th>Valor</th><th>Status</th><th>Ações</th></tr></thead>
          <tbody>${sorted.map(t => `
            <tr>
              <td>${formatDate(t.date)}</td>
              <td style="font-weight:500">${escapeHTML(t.description)}</td>
              <td style="font-size:.8rem;color:var(--text-muted)">${escapeHTML(t.dentist || '-')}</td>
              <td>${escapeHTML(t.method||'-')}</td>
              <td style="font-weight:700;color:${t.type==='income'?'var(--accent)':'var(--accent-danger)'}">${t.type==='income'?'+':'−'} ${formatCurrency(t.amount)}</td>
              <td><span class="status-badge status-${t.status==='paid'?'completed':'pending'}">${t.status==='paid'?'Pago':'Pendente'}</span></td>
              <td><div class="action-cell">
                ${t.status!=='paid' ? `<button title="Dar baixa (Confirmar pago)" data-pat-confirm="${t.id}" style="color:var(--accent);border-color:var(--accent)">${icon('check', 13)}</button>` : `<button title="Imprimir Recibo PDF" data-pat-receipt="${t.id}">${icon('printer', 13)}</button>`}
                <button title="Editar lançamento" data-pat-edit="${t.id}">${icon('edit', 13)}</button>
              </div></td>
            </tr>
          `).join('')}</tbody></table>
        </div>`}
      </div>`;

    tc.querySelector('#patAddPayBtn').onclick = () => {
      openTransactionForm({ type: 'income', prefillPatientId: patientId, onSaved: draw });
    };
    tc.querySelectorAll('[data-pat-confirm]').forEach(btn => {
      btn.onclick = () => {
        if (confirm('Confirmar pagamento deste lançamento?')) {
          const tx = getTransactions().find(t => t.id === btn.dataset.patConfirm);
          if (tx) {
            saveTransaction({ ...tx, status: 'paid', paidAt: new Date().toISOString() });
            toast.success('Pagamento confirmado!');
            draw();
          }
        }
      };
    });
    tc.querySelectorAll('[data-pat-receipt]').forEach(btn => {
      btn.onclick = () => {
        const tx = getTransactions().find(t => t.id === btn.dataset.patReceipt);
        if (tx) printReceipt(tx, getClinicInfo(), patient);
      };
    });
    tc.querySelectorAll('[data-pat-edit]').forEach(btn => {
      btn.onclick = () => {
        const tx = getTransactions().find(t => t.id === btn.dataset.patEdit);
        if (tx) openTransactionForm({ type: tx.type, existing: tx, onSaved: draw });
      };
    });
  }

  draw();
}

// ─── Aba Agendamentos do Prontuário (Interativa!) ────────
function renderAgendamentos(tc, patientId) {
  function draw() {
    const appointments = getAppointments().filter(a => a.patientId === patientId);
    const now = new Date();
    const totalAppts = appointments.length;
    const completedAppts = appointments.filter(a => a.status === 'completed').length;
    const faltasAppts = appointments.filter(a => isNoShow(a, now)).length;
    const sorted = [...appointments].sort((a,b) => toLocalDateKey(b.date).localeCompare(toLocalDateKey(a.date)) || (b.time||'').localeCompare(a.time||''));

    tc.innerHTML = `
      <div style="display:flex;justify-content:flex-end;margin-bottom:14px">
        <button class="btn btn-primary btn-sm" id="patNewApptBtn">${icon('plus', 14)} Agendar Consulta</button>
      </div>
      <div class="patient-appt-dashboard">
        <div class="patient-appt-dash-card patient-appt-dash-card--total">
          <div class="patient-appt-dash-icon patient-appt-dash-icon--total">${icon('calendar', 22)}</div>
          <div class="patient-appt-dash-data"><div class="patient-appt-dash-count">${totalAppts}</div><div class="patient-appt-dash-label">Consultas Marcadas</div></div>
        </div>
        <div class="patient-appt-dash-card patient-appt-dash-card--faltas">
          <div class="patient-appt-dash-icon patient-appt-dash-icon--faltas">${icon('alertCircle', 22)}</div>
          <div class="patient-appt-dash-data"><div class="patient-appt-dash-count">${faltasAppts}</div><div class="patient-appt-dash-label">Faltas</div></div>
        </div>
        <div class="patient-appt-dash-card patient-appt-dash-card--completed">
          <div class="patient-appt-dash-icon patient-appt-dash-icon--completed">${icon('check', 22)}</div>
          <div class="patient-appt-dash-data"><div class="patient-appt-dash-count">${completedAppts}</div><div class="patient-appt-dash-label">Consultas Realizadas</div></div>
        </div>
      </div>

      <div class="card">
      ${sorted.length === 0 ? '<div class="empty-state"><h3>Nenhum agendamento</h3></div>' : `
      <div style="overflow-x:auto">
        <table class="data-table"><thead><tr><th>Data</th><th>Hora</th><th>Procedimento</th><th>Dentista</th><th>Status</th><th>Ações</th></tr></thead>
        <tbody>${sorted.map(a => {
          const noShow = isNoShow(a, now);
          const statusLabel = noShow ? 'Faltou' : a.status==='confirmed'?'Confirmado':a.status==='completed'?'Concluído':a.status==='cancelled'?'Cancelado':'Pendente';
          const statusClass = noShow ? 'cancelled' : a.status;
          return `
          <tr>
            <td>${formatDate(a.date)}</td>
            <td>${escapeHTML(a.time||'')}</td>
            <td>${escapeHTML(a.procedure)}</td>
            <td>${escapeHTML(a.dentist)}</td>
            <td><span class="status-badge status-${statusClass}">${statusLabel}</span></td>
            <td><div class="action-cell">
              ${a.status === 'pending' ? `<button title="Confirmar" data-pa-confirm="${a.id}" style="color:var(--accent);border-color:var(--accent)">${icon('check', 13)}</button>` : ''}
              ${a.status !== 'completed' ? `<button title="Remarcar" data-pa-edit="${a.id}">${icon('edit', 13)}</button>` : ''}
              ${a.status !== 'completed' && a.status !== 'cancelled' ? `<button title="Cancelar consulta" data-pa-cancel="${a.id}" style="color:var(--accent-danger)">${icon('xCircle', 13)}</button>` : ''}
            </div></td>
          </tr>`;
        }).join('')}</tbody></table>
      </div>`}
      </div>`;

    tc.querySelector('#patNewApptBtn').onclick = () => openApptForm({ patientId }, null, draw);
    tc.querySelectorAll('[data-pa-confirm]').forEach(btn => {
      btn.onclick = () => {
        const ap = getAppointments().find(x => x.id === btn.dataset.paConfirm);
        if (ap) { saveAppointment({ ...ap, status: 'confirmed' }); toast.success('Consulta confirmada!'); draw(); }
      };
    });
    tc.querySelectorAll('[data-pa-edit]').forEach(btn => {
      btn.onclick = () => {
        const ap = getAppointments().find(x => x.id === btn.dataset.paEdit);
        if (ap) openApptForm({ existing: ap }, null, draw);
      };
    });
    tc.querySelectorAll('[data-pa-cancel]').forEach(btn => {
      btn.onclick = () => {
        const ap = getAppointments().find(x => x.id === btn.dataset.paCancel);
        if (!ap) return;
        const reason = prompt('Motivo do cancelamento:', 'Paciente solicitou cancelamento');
        if (reason === null) return;
        saveAppointment({ ...ap, status: 'cancelled', cancelReason: reason.trim() });
        toast.info('Consulta cancelada.');
        draw();
      };
    });
  }

  draw();
}

// ─── Documentos (Imagens, PDFs e Receitas/Atestados HTML) ─
function renderDocumentos(tc, patientId, onUpdate) {
  const docTypes = ['RG', 'CPF', 'Contrato', 'Receita', 'Atestado', 'Laudo', 'Radiografia', 'Termo de Consentimento', 'Outro'];

  function draw() {
    const documents = getDocuments(patientId);
    const grouped = {};
    documents.forEach(doc => {
      const type = doc.type || 'Outro';
      if (!grouped[type]) grouped[type] = [];
      grouped[type].push(doc);
    });

    tc.innerHTML = `
      <div style="display:flex;justify-content:flex-end;margin-bottom:16px">
        <button class="btn btn-primary btn-sm" id="addDocBtn">${icon('plus',14)} Adicionar Documento</button>
      </div>
      ${documents.length === 0 ? `
        <div class="card">
          <div class="empty-state">
            <h3>Nenhum documento</h3>
            <p>Adicione documentos (RG, CPF, contratos, laudos) ou emita Receitas e Atestados no prontuário.</p>
          </div>
        </div>
      ` : `
        <div style="display:flex;flex-direction:column;gap:20px;">
          ${Object.entries(grouped).map(([type, docs]) => `
            <div class="card">
              <h4 style="font-weight:600;margin-bottom:16px;display:flex;align-items:center;gap:8px;color:var(--primary);">
                ${icon('fileText', 16)} ${escapeHTML(type)}
                <span style="font-size:.75rem;background:var(--primary-bg);padding:2px 8px;border-radius:10px;font-weight:500;">${docs.length}</span>
              </h4>
              <div class="doc-grid">
                ${docs.map(doc => {
                  const isPdf = doc.mimeType === 'application/pdf';
                  const isHtml = doc.mimeType === 'text/html';
                  return `
                    <div class="doc-card">
                      <div class="doc-card-preview" data-view="${doc.id}">
                        ${isPdf ? `
                          <div class="doc-pdf-icon">
                            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#e74c3c" stroke-width="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                            <span>PDF</span>
                          </div>
                        ` : isHtml ? `
                          <div class="doc-pdf-icon" style="color:var(--primary)">
                            ${icon('printer', 34)}
                            <span>${escapeHTML(type)}</span>
                          </div>
                        ` : `
                          <img src="${doc.data}" alt="${escapeHTML(doc.name)}" style="width:100%;height:100%;object-fit:cover;"/>
                        `}
                      </div>
                      <div class="doc-card-info">
                        <span class="doc-card-name" title="${escapeHTML(doc.name)}">${escapeHTML(doc.name)}</span>
                        <span class="doc-card-date">${formatDate(doc.createdAt)}</span>
                      </div>
                      <div class="doc-card-actions">
                        <button class="btn btn-icon btn-secondary btn-sm doc-view-btn" data-id="${doc.id}" title="Visualizar / Imprimir">${icon('eye', 14)}</button>
                        <button class="btn btn-icon btn-danger btn-sm doc-del-btn" data-id="${doc.id}" title="Excluir">${icon('trash', 14)}</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      `}
    `;

    tc.querySelector('#addDocBtn')?.addEventListener('click', () => {
      let isSubmitting = false;
      const modal = openModal({
        title: 'Adicionar Documento',
        content: `
          <div class="form-group" style="margin-bottom:16px;">
            <label>Tipo de Documento</label>
            <select id="docType" class="input">${docTypes.map(t => `<option value="${t}">${t}</option>`).join('')}</select>
          </div>
          <div class="form-group">
            <label>Arquivo (PDF até 2MB ou Imagem)</label>
            <input type="file" id="docFileModal" accept="image/*,.pdf" class="input" />
          </div>
        `,
        footer: `<button class="btn btn-secondary" id="cancelDocBtn">Cancelar</button>
          <button class="btn btn-primary" id="saveDocBtn">Salvar</button>`
      });
      modal.querySelector('#cancelDocBtn').onclick = () => modal.remove();
      modal.querySelector('#saveDocBtn').onclick = async () => {
        if (isSubmitting) return;
        const file = modal.querySelector('#docFileModal').files[0];
        const docType = modal.querySelector('#docType').value;
        if (!file) { toast.error('Selecione um arquivo'); return; }
        if (file.type === 'application/pdf' && file.size > MAX_PDF_BYTES) {
          toast.error('PDF muito grande (máximo 2MB para não exceder o armazenamento local).');
          return;
        }
        isSubmitting = true;
        try {
          let dataUrl, mimeType = file.type;
          if (file.type && file.type.startsWith('image/')) {
            dataUrl = await compressImage(file, 1400, 0.78);
            mimeType = 'image/jpeg';
          } else {
            dataUrl = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = (ev) => resolve(ev.target.result);
              reader.onerror = reject;
              reader.readAsDataURL(file);
            });
          }
          saveDocument({ patientId, type: docType, name: file.name, data: dataUrl, mimeType });
          closeAllModals();
          toast.success('Documento adicionado!');
          if (onUpdate) onUpdate();
          draw();
        } catch {
          isSubmitting = false;
          toast.error('Erro ao processar o documento.');
        }
      };
    });

    tc.querySelectorAll('.doc-view-btn, [data-view]').forEach(el => {
      el.onclick = (e) => {
        const docId = e.currentTarget.dataset.id || e.currentTarget.dataset.view;
        const doc = getDocuments(patientId).find(d => d.id === docId);
        if (!doc) return;

        if (doc.mimeType === 'text/html') {
          const win = window.open('', '_blank', 'width=900,height=760');
          if (win) { win.document.open(); win.document.write(doc.data); win.document.close(); }
        } else if (doc.mimeType === 'application/pdf') {
          const win = window.open();
          if (win) win.document.write(`<iframe src="${doc.data}" style="width:100%;height:100%;border:none;" frameborder="0"></iframe>`);
        } else {
          openModal({
            title: escapeHTML(doc.name),
            size: 'lg',
            content: `<div style="text-align:center;"><img src="${doc.data}" style="max-width:100%;max-height:70vh;border-radius:8px;"/></div>`,
            footer: `<button class="btn btn-secondary" onclick="this.closest('.modal-backdrop')?.remove()">Fechar</button>`
          });
        }
      };
    });

    tc.querySelectorAll('.doc-del-btn').forEach(btn => {
      btn.onclick = () => {
        if (confirm('Excluir este documento?')) {
          deleteDocument(btn.dataset.id);
          toast.success('Documento excluído!');
          if (onUpdate) onUpdate();
          draw();
        }
      };
    });
  }

  draw();
}
