import { icon } from '../utils/icons.js';
import { escapeHTML, formatDate, localDateStr, compressImage } from '../utils/helpers.js';
import { getPatient, savePatient, getPhotos, savePhoto, deletePhoto, saveDocument, getData, getClinicInfo } from '../modules/store.js';
import { openModal, closeAllModals } from './modal.js';
import { toast } from './toast.js';
import { printPrescription, printMedicalCertificate } from '../utils/print.js';

/**
 * Gera a lista de alertas críticos de saúde a partir da anamnese do paciente.
 */
export function getHealthAlertsList(anamnesis) {
  if (!anamnesis) return [];
  const alerts = [];
  if (anamnesis.hasAllergy || (anamnesis.allergies && anamnesis.allergies.trim())) {
    alerts.push({ level: 'danger', text: `ALERGIA: ${anamnesis.allergies?.trim() || 'Sim (verificar ficha)'}` });
  }
  if (anamnesis.anticoagulants) alerts.push({ level: 'danger', text: 'USO DE ANTICOAGULANTES' });
  if (anamnesis.bleedingRisk) alerts.push({ level: 'danger', text: 'DISTÚRBIO DE COAGULAÇÃO / HEMORRAGIA' });
  if (anamnesis.pregnant) alerts.push({ level: 'warn', text: 'GESTANTE / LACTANTE' });
  if (anamnesis.hypertension) alerts.push({ level: 'warn', text: 'HIPERTENSÃO' });
  if (anamnesis.diabetes) alerts.push({ level: 'warn', text: 'DIABETES' });
  if (anamnesis.heartDisease) alerts.push({ level: 'danger', text: 'CARDIOPATIA' });
  if (anamnesis.smoker) alerts.push({ level: 'info', text: 'FUMANTE' });
  return alerts;
}

/**
 * Renderiza o banner fixo de alertas médicos no topo do prontuário.
 */
export function renderHealthAlertBanner(patient) {
  const alerts = getHealthAlertsList(patient?.anamnesis);
  if (alerts.length === 0) return '';
  return `
    <div class="health-alert-banner" role="alert">
      <div class="health-alert-icon">${icon('heart', 18)}</div>
      <div class="health-alert-content">
        <div class="health-alert-title">Alertas Clínicos da Anamnese — Atenção antes do atendimento</div>
        <div class="health-alert-tags">
          ${alerts.map(a => `<span class="health-alert-pill health-alert-pill--${a.level}">${escapeHTML(a.text)}</span>`).join('')}
        </div>
        ${patient.anamnesis?.medications ? `<div class="health-alert-meds"><strong>Medicações em uso:</strong> ${escapeHTML(patient.anamnesis.medications)}</div>` : ''}
      </div>
    </div>
  `;
}

/**
 * Renderiza a aba completa de Anamnese / Ficha de Saúde do paciente.
 */
export function renderAnamnesisTab(tc, patientId, onSaved) {
  const patient = getPatient(patientId);
  if (!patient) return;
  const a = patient.anamnesis || {};

  tc.innerHTML = `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:18px;padding-bottom:12px;border-bottom:1px solid var(--border-light)">
        <div>
          <h4 style="font-weight:700;margin:0;display:flex;align-items:center;gap:8px">${icon('heart', 18)} Ficha de Anamnese & Saúde</h4>
          <p style="font-size:.78rem;color:var(--text-muted);margin:3px 0 0">Os fatores de risco marcados aparecem em destaque no topo do prontuário para toda a equipe clínica.</p>
        </div>
        ${a.updatedAt ? `<span style="font-size:.75rem;color:var(--text-muted)">Última atualização: ${formatDate(a.updatedAt)}</span>` : ''}
      </div>

      <div class="anamnesis-flags-grid">
        <label class="anamnesis-flag ${a.hasAllergy ? 'checked danger' : ''}">
          <input type="checkbox" id="anAllergy" ${a.hasAllergy ? 'checked' : ''} />
          <span>Alergia a medicamentos / anestésicos</span>
        </label>
        <label class="anamnesis-flag ${a.anticoagulants ? 'checked danger' : ''}">
          <input type="checkbox" id="anAnticoag" ${a.anticoagulants ? 'checked' : ''} />
          <span>Uso de Anticoagulantes</span>
        </label>
        <label class="anamnesis-flag ${a.bleedingRisk ? 'checked danger' : ''}">
          <input type="checkbox" id="anBleeding" ${a.bleedingRisk ? 'checked' : ''} />
          <span>Distúrbio de Coagulação / Hemorragia</span>
        </label>
        <label class="anamnesis-flag ${a.heartDisease ? 'checked danger' : ''}">
          <input type="checkbox" id="anHeart" ${a.heartDisease ? 'checked' : ''} />
          <span>Cardiopatia / Prótese Valvar</span>
        </label>
        <label class="anamnesis-flag ${a.hypertension ? 'checked warn' : ''}">
          <input type="checkbox" id="anHyper" ${a.hypertension ? 'checked' : ''} />
          <span>Hipertensão Arterial</span>
        </label>
        <label class="anamnesis-flag ${a.diabetes ? 'checked warn' : ''}">
          <input type="checkbox" id="anDiabetes" ${a.diabetes ? 'checked' : ''} />
          <span>Diabetes Mellitus</span>
        </label>
        <label class="anamnesis-flag ${a.pregnant ? 'checked warn' : ''}">
          <input type="checkbox" id="anPregnant" ${a.pregnant ? 'checked' : ''} />
          <span>Gestante ou Lactante</span>
        </label>
        <label class="anamnesis-flag ${a.smoker ? 'checked info' : ''}">
          <input type="checkbox" id="anSmoker" ${a.smoker ? 'checked' : ''} />
          <span>Fumante</span>
        </label>
      </div>

      <div class="form-row" style="margin-top:18px">
        <div class="form-group">
          <label>Alergias Específicas (medicamentos, látex, anestésicos)</label>
          <input type="text" id="anAllergiesText" value="${escapeHTML(a.allergies || '')}" placeholder="Ex: Penicilina, Dipirona, Látex..."/>
        </div>
        <div class="form-group">
          <label>Pressão Arterial / Observação Vital</label>
          <input type="text" id="anBP" value="${escapeHTML(a.bloodPressure || '')}" placeholder="Ex: 120/80 mmHg"/>
        </div>
      </div>

      <div class="form-group">
        <label>Medicamentos em Uso Contínuo</label>
        <textarea id="anMeds" rows="2" placeholder="Liste os medicamentos e dosagens informados pelo paciente...">${escapeHTML(a.medications || '')}</textarea>
      </div>

      <div class="form-group">
        <label>Histórico Médico, Cirurgias Anteriores e Queixa Principal</label>
        <textarea id="anNotes" rows="3" placeholder="Ex: Sensibilidade ao frio, bruxismo, cirurgias recentes...">${escapeHTML(a.notes || '')}</textarea>
      </div>

      <div style="display:flex;justify-content:flex-end;margin-top:12px">
        <button type="button" class="btn btn-primary" id="saveAnamnesisBtn">${icon('check', 16)} Salvar Anamnese</button>
      </div>
    </div>
  `;

  tc.querySelectorAll('.anamnesis-flag input[type="checkbox"]').forEach(cb => {
    cb.addEventListener('change', () => {
      cb.closest('.anamnesis-flag').classList.toggle('checked', cb.checked);
    });
  });

  tc.querySelector('#saveAnamnesisBtn').onclick = () => {
    const latest = getPatient(patientId);
    if (!latest) return;
    const allergiesText = tc.querySelector('#anAllergiesText').value.trim();
    const anamnesis = {
      hasAllergy: tc.querySelector('#anAllergy').checked || allergiesText.length > 0,
      allergies: allergiesText,
      anticoagulants: tc.querySelector('#anAnticoag').checked,
      bleedingRisk: tc.querySelector('#anBleeding').checked,
      heartDisease: tc.querySelector('#anHeart').checked,
      hypertension: tc.querySelector('#anHyper').checked,
      diabetes: tc.querySelector('#anDiabetes').checked,
      pregnant: tc.querySelector('#anPregnant').checked,
      smoker: tc.querySelector('#anSmoker').checked,
      bloodPressure: tc.querySelector('#anBP').value.trim(),
      medications: tc.querySelector('#anMeds').value.trim(),
      notes: tc.querySelector('#anNotes').value.trim(),
      updatedAt: new Date().toISOString()
    };
    savePatient({ ...latest, anamnesis });
    toast.success('Ficha de Anamnese salva com sucesso!');
    if (typeof onSaved === 'function') onSaved();
  };
}

/**
 * Renderiza a aba Fotos Clínicas com Categoria, Filtro, Lightbox e Exclusão.
 */
export function renderPhotosTab(tc, patientId, onUpdate) {
  let catFilter = 'Todas';
  const categories = ['Antes', 'Depois', 'Intraoral', 'Raio-X', 'Clínica'];

  function draw() {
    const allPhotos = getPhotos(patientId).sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    const filtered = catFilter === 'Todas' ? allPhotos : allPhotos.filter(p => (p.category || 'Clínica') === catFilter);

    tc.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:16px">
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-sm ${catFilter==='Todas'?'btn-primary':'btn-secondary'}" data-phcat="Todas">Todas (${allPhotos.length})</button>
          ${categories.map(c => {
            const cnt = allPhotos.filter(p => (p.category || 'Clínica') === c).length;
            return `<button type="button" class="btn btn-sm ${catFilter===c?'btn-primary':'btn-secondary'}" data-phcat="${c}">${c} (${cnt})</button>`;
          }).join('')}
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <select id="uploadPhotoCat" style="padding:6px 10px;border-radius:8px;border:1px solid var(--border);font-size:.8rem">
            ${categories.map(c => `<option value="${c}">Categoria: ${c}</option>`).join('')}
          </select>
          <button class="btn btn-primary btn-sm" id="addPhotoBtn">${icon('camera',14)} Adicionar Fotos</button>
          <input type="file" id="photoInput" accept="image/*" multiple style="display:none"/>
        </div>
      </div>

      ${filtered.length === 0 ? '<div class="card"><div class="empty-state"><h3>Nenhuma foto encontrada</h3><p>Selecione a categoria e adicione fotos clínicas, antes/depois ou radiografias.</p></div></div>' : `
      <div class="photo-grid">
        ${filtered.map(ph => `
          <div class="photo-card" data-photo-id="${ph.id}">
            <img src="${ph.data}" alt="${escapeHTML(ph.category||'Foto')}" class="photo-zoom-trigger" data-id="${ph.id}" style="cursor:zoom-in"/>
            <div class="photo-overlay" style="display:flex;justify-content:space-between;align-items:center;gap:6px">
              <span>${escapeHTML(ph.category||'Clínica')} · ${formatDate(ph.createdAt)}</span>
              <div style="display:flex;gap:4px">
                <button type="button" class="photo-act-btn photo-zoom-trigger" data-id="${ph.id}" title="Ampliar">${icon('eye', 13)}</button>
                <button type="button" class="photo-act-btn photo-del-btn" data-id="${ph.id}" title="Excluir foto" style="background:rgba(231,76,60,.85)">${icon('trash', 13)}</button>
              </div>
            </div>
          </div>
        `).join('')}
      </div>`}
    `;

    tc.querySelectorAll('[data-phcat]').forEach(btn => {
      btn.onclick = () => { catFilter = btn.dataset.phcat; draw(); };
    });

    tc.querySelector('#addPhotoBtn')?.addEventListener('click', () => tc.querySelector('#photoInput').click());
    tc.querySelector('#photoInput')?.addEventListener('change', (e) => {
      const cat = tc.querySelector('#uploadPhotoCat')?.value || 'Clínica';
      Array.from(e.target.files).forEach(async (file) => {
        try {
          const compressed = await compressImage(file, 1200, 0.78);
          savePhoto({ patientId, data: compressed, category: cat, name: file.name });
          toast.success(`Foto (${cat}) adicionada!`);
          if (onUpdate) onUpdate();
          draw();
        } catch {
          toast.error('Erro ao processar imagem');
        }
      });
    });

    // Lightbox fullscreen
    tc.querySelectorAll('.photo-zoom-trigger').forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const ph = getPhotos(patientId).find(x => x.id === el.dataset.id);
        if (!ph) return;
        const lb = openModal({
          title: `${escapeHTML(ph.category || 'Clínica')} — ${formatDate(ph.createdAt)}`,
          size: 'lg',
          content: `
            <div style="text-align:center">
              <img src="${ph.data}" alt="${escapeHTML(ph.name || 'Foto')}" style="max-width:100%;max-height:72vh;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.15)"/>
              ${ph.name ? `<p style="font-size:.8rem;color:var(--text-muted);margin-top:8px">${escapeHTML(ph.name)}</p>` : ''}
            </div>
          `,
          footer: `
            <button class="btn btn-danger btn-sm" id="lbDelPhotoBtn">${icon('trash', 14)} Excluir Foto</button>
            <div style="flex:1"></div>
            <button class="btn btn-secondary" id="lbCloseBtn">Fechar</button>
          `
        });
        lb.querySelector('#lbCloseBtn').onclick = () => lb.remove();
        lb.querySelector('#lbDelPhotoBtn').onclick = () => {
          if (confirm('Excluir esta foto permanentemente?')) {
            deletePhoto(ph.id);
            lb.remove();
            toast.success('Foto excluída!');
            if (onUpdate) onUpdate();
            draw();
          }
        };
      };
    });

    // Exclusão direta no card
    tc.querySelectorAll('.photo-del-btn').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        if (confirm('Excluir esta foto do prontuário?')) {
          deletePhoto(btn.dataset.id);
          toast.success('Foto excluída!');
          if (onUpdate) onUpdate();
          draw();
        }
      };
    });
  }

  draw();
}

/**
 * Modal de Receituário Odontológico (Imprime PDF e salva cópia em Documentos).
 */
export function openPrescriptionModal(patient, defaultDentist = '', onDocSaved = null) {
  const dentists = getData().settings?.dentists || [];
  const presets = [
    { label: 'Amoxicilina 500mg', text: '1) Amoxicilina 500mg — 21 cápsulas\n   Tomar 1 cápsula via oral de 8 em 8 horas por 7 dias.' },
    { label: 'Ibuprofeno 600mg', text: '2) Ibuprofeno 600mg — 12 comprimidos\n   Tomar 1 comprimido via oral de 8 em 8 horas por 4 dias (após refeições).' },
    { label: 'Dipirona 500mg', text: '3) Dipirona Sódica 500mg — 10 comprimidos\n   Tomar 1 comprimido via oral de 6 em 6 horas em caso de dor.' },
    { label: 'Clorexidina 0,12%', text: '4) Digluconato de Clorexidina 0,12% (Enxaguante) — 1 frasco\n   Fazer bochecho suave com 15ml por 1 minuto, 2x ao dia, por 7 dias.' },
  ];

  const modal = openModal({
    title: `Receituário Odontológico — ${escapeHTML(patient.name)}`,
    size: 'lg',
    content: `
      <div class="form-row">
        <div class="form-group">
          <label>Profissional Prescritor</label>
          <select id="rxDentist">
            ${dentists.length === 0 ? `<option value="${escapeHTML(defaultDentist || 'Cirurgião-Dentista')}">${escapeHTML(defaultDentist || 'Cirurgião-Dentista')}</option>` :
              dentists.map(d => `<option value="${escapeHTML(d.name)}" data-cro="${escapeHTML(d.cro || '')}" ${defaultDentist === d.name ? 'selected' : ''}>${escapeHTML(d.name)}${d.cro ? ` (CRO ${escapeHTML(d.cro)})` : ''}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label>Data</label>
          <input type="date" id="rxDate" value="${localDateStr()}"/>
        </div>
      </div>
      <div style="margin-bottom:10px">
        <span style="font-size:.75rem;color:var(--text-muted);display:block;margin-bottom:6px">Inserir prescrição rápida:</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${presets.map((p, i) => `<button type="button" class="btn btn-secondary btn-sm rx-preset-btn" data-idx="${i}" style="font-size:.74rem;padding:4px 9px">+ ${p.label}</button>`).join('')}
        </div>
      </div>
      <div class="form-group">
        <label>Prescrição / Posologia *</label>
        <textarea id="rxItems" rows="6" placeholder="Digite os medicamentos e orientações de uso..."></textarea>
      </div>
      <div class="form-group">
        <label>Orientações Complementares</label>
        <textarea id="rxNotes" rows="2" placeholder="Ex: Evitar alimentos quentes por 24h, aplicar compressa fria..."></textarea>
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" id="cancelRxBtn">Cancelar</button>
      <button class="btn btn-primary" id="emitRxBtn">${icon('printer', 15)} Emitir PDF e Salvar nos Documentos</button>
    `
  });

  modal.querySelector('#cancelRxBtn').onclick = () => modal.remove();
  modal.querySelectorAll('.rx-preset-btn').forEach(btn => {
    btn.onclick = () => {
      const ta = modal.querySelector('#rxItems');
      const add = presets[Number(btn.dataset.idx)].text;
      ta.value = ta.value.trim() ? `${ta.value.trim()}\n\n${add}` : add;
    };
  });

  modal.querySelector('#emitRxBtn').onclick = () => {
    const itemsText = modal.querySelector('#rxItems').value.trim();
    if (!itemsText) { toast.error('Preencha a prescrição'); return; }
    const sel = modal.querySelector('#rxDentist');
    const dentist = sel.value;
    const dentistCro = sel.selectedOptions[0]?.dataset?.cro || '';
    const date = modal.querySelector('#rxDate').value || localDateStr();
    const notes = modal.querySelector('#rxNotes').value.trim();

    const htmlDoc = printPrescription({ patient, dentist, dentistCro, clinicInfo: getClinicInfo(), itemsText, notes, date });

    // Salva cópia automática na aba Documentos do prontuário
    saveDocument({
      patientId: patient.id,
      type: 'Receita',
      name: `Receituario_${formatDate(date).replace(/\//g, '-')}.html`,
      data: htmlDoc,
      mimeType: 'text/html'
    });

    closeAllModals();
    toast.success('Receituário emitido e arquivado em Documentos!');
    if (typeof onDocSaved === 'function') onDocSaved();
  };
}

/**
 * Modal de Atestado Odontológico (Imprime PDF e salva cópia em Documentos).
 */
export function openCertificateModal(patient, defaultDentist = '', onDocSaved = null) {
  const dentists = getData().settings?.dentists || [];

  const modal = openModal({
    title: `Atestado Odontológico — ${escapeHTML(patient.name)}`,
    size: 'lg',
    content: `
      <div class="form-row">
        <div class="form-group">
          <label>Profissional Responsável</label>
          <select id="certDentist">
            ${dentists.length === 0 ? `<option value="${escapeHTML(defaultDentist || 'Cirurgião-Dentista')}">${escapeHTML(defaultDentist || 'Cirurgião-Dentista')}</option>` :
              dentists.map(d => `<option value="${escapeHTML(d.name)}" data-cro="${escapeHTML(d.cro || '')}" ${defaultDentist === d.name ? 'selected' : ''}>${escapeHTML(d.name)}${d.cro ? ` (CRO ${escapeHTML(d.cro)})` : ''}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label>Data do Atendimento</label>
          <input type="date" id="certDate" value="${localDateStr()}"/>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label>Período de Afastamento *</label>
          <select id="certDuration">
            <option value="o período da consulta (comparecimento)">Somente comparecimento</option>
            <option value="1 (um) dia" selected>1 dia</option>
            <option value="2 (dois) dias">2 dias</option>
            <option value="3 (três) dias">3 dias</option>
            <option value="5 (cinco) dias">5 dias</option>
            <option value="7 (sete) dias">7 dias</option>
          </select>
        </div>
        <div class="form-group">
          <label>CID-10 (opcional — somente com autorização)</label>
          <input type="text" id="certCid" placeholder="Ex: K08.1, K04.0, K02.9"/>
        </div>
      </div>
      <div class="form-group">
        <label>Finalidade / Motivo (opcional)</label>
        <input type="text" id="certReason" placeholder="Ex: procedimento cirúrgico odontológico / exodontia"/>
      </div>
    `,
    footer: `
      <button class="btn btn-secondary" id="cancelCertBtn">Cancelar</button>
      <button class="btn btn-primary" id="emitCertBtn">${icon('printer', 15)} Emitir PDF e Salvar nos Documentos</button>
    `
  });

  modal.querySelector('#cancelCertBtn').onclick = () => modal.remove();
  modal.querySelector('#emitCertBtn').onclick = () => {
    const sel = modal.querySelector('#certDentist');
    const dentist = sel.value;
    const dentistCro = sel.selectedOptions[0]?.dataset?.cro || '';
    const date = modal.querySelector('#certDate').value || localDateStr();
    const durationText = modal.querySelector('#certDuration').value;
    const cid = modal.querySelector('#certCid').value.trim();
    const reason = modal.querySelector('#certReason').value.trim();

    const htmlDoc = printMedicalCertificate({ patient, dentist, dentistCro, clinicInfo: getClinicInfo(), durationText, cid, reason, date });

    saveDocument({
      patientId: patient.id,
      type: 'Atestado',
      name: `Atestado_${formatDate(date).replace(/\//g, '-')}.html`,
      data: htmlDoc,
      mimeType: 'text/html'
    });

    closeAllModals();
    toast.success('Atestado emitido e arquivado em Documentos!');
    if (typeof onDocSaved === 'function') onDocSaved();
  };
}
