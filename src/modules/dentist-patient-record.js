import { icon } from '../utils/icons.js';
import { formatDate, formatDateTime, formatPhone, formatCPF, getInitials, getAge, escapeHTML, localDateTimeStr } from '../utils/helpers.js';
import { getPatient, getClinicalRecords, saveClinicalRecord, deleteClinicalRecord, getPhotos } from '../modules/store.js';
import { navigate } from '../modules/router.js';
import { toast } from '../components/toast.js';
import { openModal, closeAllModals } from '../components/modal.js';
import { renderOdontogramModule } from '../components/odontogram.js';
import { renderHealthAlertBanner, renderAnamnesisTab, renderPhotosTab, openPrescriptionModal, openCertificateModal } from '../components/clinical-helpers.js';

let currentTab = 'dados';

export function renderDentistPatientRecord(container, patientId) {
  const p = getPatient(patientId);
  if (!p) {
    container.innerHTML = '<div class="empty-state"><h3>Paciente não encontrado</h3></div>';
    return;
  }

  const dentistName = sessionStorage.getItem('dentist_portal_user') || 'Dentista';
  const photos = getPhotos(patientId);

  container.innerHTML = `
    <div style="min-height:100vh;background:var(--bg);display:flex;flex-direction:column;">
      <header style="background:#fff;padding:16px 20px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--border);box-shadow:0 2px 10px rgba(0,0,0,0.02);flex-wrap:wrap;gap:10px">
        <div style="display:flex;align-items:center;gap:12px;">
          <button class="btn btn-secondary btn-sm" id="backToPortalBtn">${icon('arrowLeft', 16)} Voltar ao Portal</button>
          <div>
            <h1 style="font-size:1.1rem;font-weight:700;margin:0;">Prontuário do Paciente</h1>
            <div style="font-size:0.8rem;color:var(--text-secondary);">Visualização Clínica — ${escapeHTML(dentistName)}</div>
          </div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-secondary btn-sm" id="dentistRxBtn">${icon('clipboard', 14)} Receituário</button>
          <button class="btn btn-secondary btn-sm" id="dentistCertBtn">${icon('fileText', 14)} Atestado</button>
        </div>
      </header>

      <div style="padding:20px;max-width:1200px;margin:0 auto;width:100%;">
        <div id="dentistHealthAlertSlot">${renderHealthAlertBanner(p)}</div>

        <div class="card" style="margin-bottom:20px;">
          <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap">
            <div class="patient-avatar" style="width:60px;height:60px;font-size:1.2rem">${getInitials(p.name)}</div>
            <div>
              <h2 style="font-size:1.3rem;font-weight:700;margin-bottom:2px">${escapeHTML(p.name)}</h2>
              <div style="display:flex;gap:16px;flex-wrap:wrap;color:var(--text-secondary);font-size:.82rem">
                ${p.birth ? `<span>${getAge(p.birth)} anos</span>` : ''}
                ${p.phone ? `<span>${formatPhone(p.phone)}</span>` : ''}
              </div>
            </div>
          </div>
        </div>

        <div class="tabs" id="dentistRecordTabs">
          <button class="tab-btn ${currentTab==='dados'?'active':''}" data-tab="dados">Dados Pessoais</button>
          <button class="tab-btn ${currentTab==='anamnese'?'active':''}" data-tab="anamnese">${icon('heart', 13)} Anamnese</button>
          <button class="tab-btn ${currentTab==='historico'?'active':''}" data-tab="historico">Histórico Clínico</button>
          <button class="tab-btn ${currentTab==='odontograma'?'active':''}" data-tab="odontograma">Odontograma</button>
          <button class="tab-btn ${currentTab==='fotos'?'active':''}" data-tab="fotos" id="dentistPhotosTabBtn">Fotos (${photos.length})</button>
        </div>
        <div id="dentistTabContent"></div>
      </div>
    </div>
  `;

  document.getElementById('backToPortalBtn').onclick = () => navigate('/portal');
  document.getElementById('dentistRxBtn').onclick = () => openPrescriptionModal(getPatient(patientId) || p, dentistName);
  document.getElementById('dentistCertBtn').onclick = () => openCertificateModal(getPatient(patientId) || p, dentistName);

  function refreshHeaderAndCounts() {
    const slot = document.getElementById('dentistHealthAlertSlot');
    if (slot) slot.innerHTML = renderHealthAlertBanner(getPatient(patientId) || p);
    const btn = document.getElementById('dentistPhotosTabBtn');
    if (btn) btn.textContent = `Fotos (${getPhotos(patientId).length})`;
  }

  container.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      currentTab = btn.dataset.tab;
      container.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderTab();
    });
  });

  function renderTab() {
    const tc = document.getElementById('dentistTabContent');
    if (!tc) return;
    refreshHeaderAndCounts();
    switch (currentTab) {
      case 'dados': renderDados(tc, getPatient(patientId) || p); break;
      case 'anamnese': renderAnamnesisTab(tc, patientId, refreshHeaderAndCounts); break;
      case 'historico': renderHistorico(tc, patientId, dentistName); break;
      case 'odontograma': renderOdontogramModule(tc, patientId); break;
      case 'fotos': renderPhotosTab(tc, patientId, refreshHeaderAndCounts); break;
    }
  }
  renderTab();
}

function renderDados(tc, p) {
  tc.innerHTML = `<div class="card"><div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Nome Completo</label><span style="font-weight:600">${escapeHTML(p.name)}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">CPF</label><span>${formatCPF(p.cpf)||'-'}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Telefone</label><span>${formatPhone(p.phone)||'-'}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Data de Nascimento</label><span>${formatDate(p.birth)||'-'} ${p.birth?'('+getAge(p.birth)+' anos)':''}</span></div>
    <div><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Gênero</label><span>${p.gender==='M'?'Masculino':p.gender==='F'?'Feminino':p.gender||'-'}</span></div>
    <div style="grid-column:span 2"><label style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:2px">Observações</label><span>${escapeHTML(p.notes||'Nenhuma observação')}</span></div>
  </div></div>`;
}

function renderHistorico(tc, patientId, dentistName) {
  function draw() {
    const records = getClinicalRecords(patientId);
    const sorted = [...records].sort((a,b) => new Date(b.date || b.createdAt || 0) - new Date(a.date || a.createdAt || 0));
    tc.innerHTML = `<div style="display:flex;justify-content:flex-end;margin-bottom:16px">
      <button class="btn btn-primary btn-sm" id="addRecordBtnDentist">${icon('plus',14)} Novo Registro</button>
    </div>
    ${sorted.length === 0 ? '<div class="card"><div class="empty-state"><h3>Nenhum registro clínico</h3></div></div>' : `
    <div class="card"><div class="timeline">
      ${sorted.map(r => `
        <div class="timeline-item" style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
          <div>
            <div class="t-date">${formatDateTime(r.date)}</div>
            <div class="t-title">${escapeHTML(r.procedure)} ${r.tooth?'(Dente '+escapeHTML(r.tooth)+')':''}</div>
            <div class="t-desc">${escapeHTML(r.dentist)} — ${escapeHTML(r.notes||'')}</div>
          </div>
          <div class="action-cell" style="flex-shrink:0">
            <button title="Editar" data-d-edit-rec="${r.id}">${icon('edit', 13)}</button>
            <button title="Excluir" data-d-del-rec="${r.id}">${icon('trash', 13)}</button>
          </div>
        </div>
      `).join('')}
    </div></div>`}`;

    const openRecForm = (existing) => {
      let isSubmitting = false;
      const modal = openModal({
        title: existing ? 'Editar Registro Clínico' : 'Novo Registro Clínico',
        content: `
          <div class="form-row">
            <div class="form-group"><label>Procedimento *</label><input type="text" id="recProc" value="${escapeHTML(existing?.procedure || '')}"/></div>
            <div class="form-group"><label>Dente (opcional)</label><input type="text" id="recTooth" value="${escapeHTML(existing?.tooth || '')}" placeholder="Ex: 36"/></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label>Dentista</label><input type="text" id="recDentist" value="${escapeHTML(existing?.dentist || dentistName)}" readonly style="background:var(--bg-lighter)"/></div>
            <div class="form-group"><label>Data</label><input type="datetime-local" id="recDate" value="${existing?.date ? localDateTimeStr(new Date(existing.date)) : localDateTimeStr()}"/></div>
          </div>
          <div class="form-group"><label>Observações</label><textarea id="recNotes" rows="3">${escapeHTML(existing?.notes || '')}</textarea></div>
        `,
        footer: `<button class="btn btn-secondary" id="cancelRecDentistBtn">Cancelar</button>
          <button class="btn btn-primary" id="saveRecBtn">Salvar</button>`
      });
      modal.querySelector('#cancelRecDentistBtn').onclick = () => modal.remove();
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
        toast.success('Registro salvo!');
        draw();
      };
    };

    tc.querySelector('#addRecordBtnDentist')?.addEventListener('click', () => openRecForm(null));
    tc.querySelectorAll('[data-d-edit-rec]').forEach(btn => {
      btn.onclick = () => {
        const rec = getClinicalRecords(patientId).find(r => r.id === btn.dataset.dEditRec);
        if (rec) openRecForm(rec);
      };
    });
    tc.querySelectorAll('[data-d-del-rec]').forEach(btn => {
      btn.onclick = () => {
        if (confirm('Excluir este registro clínico?')) {
          deleteClinicalRecord(btn.dataset.dDelRec);
          toast.success('Registro excluído.');
          draw();
        }
      };
    });
  }

  draw();
}
