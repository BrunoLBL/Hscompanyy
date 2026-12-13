import { formatCurrency, formatDate, formatCPF, formatPhone, escapeHTML, localDateStr } from './helpers.js';

/**
 * Exporta tabela para CSV UTF-8 com BOM (abre perfeitamente no Excel PT-BR).
 */
export function exportCSV(filename, headers, rows) {
  const csvEscape = (val) => {
    const str = val == null ? '' : String(val);
    if (/[;"\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };
  const lines = [
    headers.map(csvEscape).join(';'),
    ...rows.map(r => r.map(csvEscape).join(';'))
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Abre janela formatada pronta para impressão / Salvar como PDF.
 */
function openPrintDocument(title, bodyHtml) {
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHTML(title)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #1E293B; padding: 32px; background: #fff; line-height: 1.5; }
    .doc-wrap { max-width: 780px; margin: 0 auto; }
    .doc-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1E6FD9; padding-bottom: 16px; margin-bottom: 24px; }
    .doc-brand h1 { font-size: 20px; color: #1E6FD9; font-weight: 800; }
    .doc-brand p { font-size: 12px; color: #64748B; margin-top: 2px; }
    .doc-meta { text-align: right; font-size: 12px; color: #475569; }
    .doc-title { font-size: 16px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: #0F172A; margin-bottom: 16px; }
    .box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; padding: 16px 20px; margin-bottom: 18px; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 24px; font-size: 13px; }
    .lbl { font-size: 11px; color: #64748B; text-transform: uppercase; letter-spacing: .04em; display: block; }
    .val { font-weight: 600; color: #0F172A; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 18px; }
    th { text-align: left; padding: 9px 10px; background: #F1F5F9; border-bottom: 1px solid #CBD5E1; font-size: 11px; text-transform: uppercase; color: #475569; }
    td { padding: 9px 10px; border-bottom: 1px solid #E2E8F0; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .total-box { display: flex; justify-content: flex-end; gap: 24px; font-size: 15px; font-weight: 700; padding: 12px 16px; background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 8px; color: #1E3A8A; }
    .sig-row { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; margin-top: 56px; text-align: center; font-size: 12px; color: #475569; }
    .sig-line { border-top: 1px solid #94A3B8; padding-top: 8px; }
    .print-bar { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 20px; }
    .print-btn { background: #1E6FD9; color: #fff; border: none; padding: 9px 18px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 13px; }
    .close-btn { background: #E2E8F0; color: #334155; border: none; padding: 9px 16px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 13px; }
    @media print { .print-bar { display: none !important; } body { padding: 12px; } }
  </style>
</head>
<body>
  <div class="doc-wrap">
    <div class="print-bar">
      <button class="close-btn" onclick="window.close()">Fechar</button>
      <button class="print-btn" onclick="window.print()">Imprimir / Salvar PDF</button>
    </div>
    ${bodyHtml}
  </div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=900,height=760');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  }
  return html;
}

function clinicHeaderHtml(clinicInfo = {}, docLabel = '', code = '') {
  const name = clinicInfo.clinicName || 'HS Corp Odontologia';
  const details = [
    clinicInfo.cnpj ? `CNPJ: ${clinicInfo.cnpj}` : '',
    clinicInfo.cro ? `CRO Clínica: ${clinicInfo.cro}` : '',
    clinicInfo.phone ? `Tel: ${formatPhone(clinicInfo.phone)}` : ''
  ].filter(Boolean).join(' · ');

  return `
    <div class="doc-header">
      <div class="doc-brand">
        <h1>${escapeHTML(name)}</h1>
        ${details ? `<p>${escapeHTML(details)}</p>` : ''}
        ${clinicInfo.address ? `<p>${escapeHTML(clinicInfo.address)}</p>` : ''}
      </div>
      <div class="doc-meta">
        <div style="font-weight:700;color:#0F172A;font-size:13px">${escapeHTML(docLabel)}</div>
        ${code ? `<div>Nº ${escapeHTML(code)}</div>` : ''}
        <div>Emitido em ${formatDate(localDateStr())}</div>
      </div>
    </div>`;
}

/**
 * Recibo de Pagamento Odontológico (para IR / Convênio / Paciente)
 */
export function printReceipt(tx, clinicInfo = {}, patient = null) {
  const code = String(tx.id || '').slice(0, 8).toUpperCase();
  const patientName = tx.patientName || patient?.name || 'Paciente não informado';
  const patientCpf = patient?.cpf ? formatCPF(patient.cpf) : 'Não informado';
  const body = `
    ${clinicHeaderHtml(clinicInfo, 'RECIBO DE PAGAMENTO', code)}
    <div class="box">
      <p style="font-size:14px;line-height:1.8">
        Recebemos de <strong>${escapeHTML(patientName)}</strong> (CPF: <strong>${escapeHTML(patientCpf)}</strong>)
        a importância de <strong>${formatCurrency(tx.amount)}</strong>, referente a
        <strong>${escapeHTML(tx.description || 'Serviços Odontológicos')}</strong>
        ${tx.dentist ? `, realizado por <strong>${escapeHTML(tx.dentist)}</strong>` : ''}.
      </p>
    </div>
    <div class="box grid-2">
      <div><span class="lbl">Data do Pagamento</span><span class="val">${formatDate(tx.date)}</span></div>
      <div><span class="lbl">Forma de Pagamento</span><span class="val">${escapeHTML(tx.method || '-')}</span></div>
      <div><span class="lbl">Categoria</span><span class="val">${escapeHTML(tx.category || 'Procedimento')}</span></div>
      <div><span class="lbl">Status</span><span class="val">${tx.status === 'paid' ? 'QUITADO' : 'PENDENTE'}</span></div>
    </div>
    <div class="total-box">
      <span>VALOR RECEBIDO:</span>
      <span>${formatCurrency(tx.amount)}</span>
    </div>
    <div class="sig-row">
      <div class="sig-line">${escapeHTML(clinicInfo.clinicName || 'HS Corp Odontologia')}<br/>Responsável / Financeiro</div>
      <div class="sig-line">${escapeHTML(patientName)}<br/>Paciente / Responsável</div>
    </div>
  `;
  return openPrintDocument(`Recibo_${code}`, body);
}

/**
 * Orçamento / Plano de Tratamento Odontológico
 */
export function printBudget(budget, clinicInfo = {}, patient = null) {
  const code = String(budget.id || '').slice(0, 8).toUpperCase();
  const items = budget.items || [];
  const subtotal = items.reduce((s, it) => s + (Number(it.qty || 1) * Number(it.unitPrice || 0)), 0);
  const discount = Number(budget.discount || 0);
  const total = Math.max(0, subtotal - discount);

  const body = `
    ${clinicHeaderHtml(clinicInfo, 'ORÇAMENTO ODONTOLÓGICO', code)}
    <div class="box grid-2">
      <div><span class="lbl">Paciente</span><span class="val">${escapeHTML(budget.patientName || patient?.name || '-')}</span></div>
      <div><span class="lbl">CPF / Telefone</span><span class="val">${escapeHTML(patient?.cpf ? formatCPF(patient.cpf) : '-')} · ${escapeHTML(patient?.phone ? formatPhone(patient.phone) : '-')}</span></div>
      <div><span class="lbl">Profissional</span><span class="val">${escapeHTML(budget.dentist || 'Equipe Clínica')}</span></div>
      <div><span class="lbl">Condição Prevista</span><span class="val">${escapeHTML(budget.method || 'A combinar')} ${budget.installments > 1 ? `(${budget.installments}x)` : '(À vista)'}</span></div>
    </div>
    <table>
      <thead>
        <tr><th>Procedimento</th><th>Dente</th><th class="num">Qtd</th><th class="num">Valor Unit.</th><th class="num">Subtotal</th></tr>
      </thead>
      <tbody>
        ${items.map(it => {
          const lineTotal = Number(it.qty || 1) * Number(it.unitPrice || 0);
          return `<tr>
            <td>${escapeHTML(it.procedure)}</td>
            <td>${escapeHTML(it.tooth || '-')}</td>
            <td class="num">${Number(it.qty || 1)}</td>
            <td class="num">${formatCurrency(it.unitPrice)}</td>
            <td class="num"><strong>${formatCurrency(lineTotal)}</strong></td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>
    <div class="box" style="display:flex;flex-direction:column;gap:6px;align-items:flex-end;font-size:13px">
      <div>Subtotal: <strong>${formatCurrency(subtotal)}</strong></div>
      ${discount > 0 ? `<div style="color:#059669">Desconto: <strong>− ${formatCurrency(discount)}</strong></div>` : ''}
      <div style="font-size:17px;color:#1E6FD9;font-weight:800;margin-top:4px">TOTAL: ${formatCurrency(total)}</div>
    </div>
    ${budget.notes ? `<div class="box"><span class="lbl">Observações / Validade</span><p style="font-size:13px;margin-top:4px">${escapeHTML(budget.notes)}</p></div>` : ''}
    <div class="sig-row">
      <div class="sig-line">${escapeHTML(budget.dentist || clinicInfo.clinicName || 'Cirurgião-Dentista')}<br/>Profissional Responsável</div>
      <div class="sig-line">${escapeHTML(budget.patientName || patient?.name || 'Paciente')}<br/>De acordo (Aprovação do Orçamento)</div>
    </div>
  `;
  return openPrintDocument(`Orcamento_${code}`, body);
}

/**
 * Receituário Odontológico Oficial
 */
export function printPrescription({ patient, dentist, dentistCro, clinicInfo = {}, itemsText, notes, date }) {
  const body = `
    ${clinicHeaderHtml(clinicInfo, 'RECEITUÁRIO ODONTOLÓGICO')}
    <div class="box grid-2">
      <div><span class="lbl">Paciente</span><span class="val">${escapeHTML(patient?.name || '-')}</span></div>
      <div><span class="lbl">Data</span><span class="val">${formatDate(date || localDateStr())}</span></div>
    </div>
    <div class="box" style="min-height:260px;background:#fff">
      <div class="doc-title" style="font-size:13px;color:#1E6FD9;margin-bottom:12px">Uso Interno / Prescrição</div>
      <div style="white-space:pre-line;font-size:14px;line-height:1.9">${escapeHTML(itemsText)}</div>
      ${notes ? `<div style="margin-top:20px;padding-top:12px;border-top:1px dashed #CBD5E1;font-size:13px;color:#475569"><strong>Orientações:</strong><br/>${escapeHTML(notes)}</div>` : ''}
    </div>
    <div class="sig-row" style="grid-template-columns:1fr;max-width:340px;margin:64px auto 0">
      <div class="sig-line"><strong>${escapeHTML(dentist || 'Cirurgião-Dentista')}</strong><br/>${dentistCro ? `CRO: ${escapeHTML(dentistCro)}` : 'Cirurgião-Dentista'}</div>
    </div>
  `;
  return openPrintDocument(`Receituario_${patient?.name || 'Paciente'}`, body);
}

/**
 * Atestado Odontológico Oficial
 */
export function printMedicalCertificate({ patient, dentist, dentistCro, clinicInfo = {}, durationText, cid, reason, date }) {
  const body = `
    ${clinicHeaderHtml(clinicInfo, 'ATESTADO ODONTOLÓGICO')}
    <div class="box" style="padding:28px;background:#fff;min-height:220px">
      <p style="font-size:15px;line-height:2;text-align:justify">
        Atesto, para os devidos fins, que o(a) Sr.(a) <strong>${escapeHTML(patient?.name || '-')}</strong>${patient?.cpf ? `, portador(a) do CPF <strong>${escapeHTML(formatCPF(patient.cpf))}</strong>` : ''},
        esteve sob meus cuidados profissionais odontológicos na data de <strong>${formatDate(date || localDateStr())}</strong>,
        necessitando de afastamento de suas atividades por <strong>${escapeHTML(durationText || '1 dia')}</strong>${reason ? ` em decorrência de ${escapeHTML(reason)}` : ''}.
      </p>
      ${cid ? `<p style="margin-top:18px;font-size:13px;color:#475569"><strong>CID-10:</strong> ${escapeHTML(cid)} <span style="font-size:11px">(autorizado pelo paciente)</span></p>` : ''}
    </div>
    <div class="sig-row" style="grid-template-columns:1fr;max-width:340px;margin:64px auto 0">
      <div class="sig-line"><strong>${escapeHTML(dentist || 'Cirurgião-Dentista')}</strong><br/>${dentistCro ? `CRO: ${escapeHTML(dentistCro)}` : 'Cirurgião-Dentista'}</div>
    </div>
  `;
  return openPrintDocument(`Atestado_${patient?.name || 'Paciente'}`, body);
}

/**
 * Relatório Financeiro / Fechamento de Caixa / Produção de Dentista (PDF/Impressão)
 */
export function printFinancialReport({ title, subtitle = '', clinicInfo = {}, summaryItems = [], headers = [], rows = [] }) {
  const body = `
    ${clinicHeaderHtml(clinicInfo, title)}
    ${subtitle ? `<p style="font-size:13px;color:#475569;margin-bottom:16px">${escapeHTML(subtitle)}</p>` : ''}
    ${summaryItems.length > 0 ? `
      <div class="box" style="display:grid;grid-template-columns:repeat(${Math.min(summaryItems.length, 4)}, 1fr);gap:12px">
        ${summaryItems.map(s => `<div><span class="lbl">${escapeHTML(s.label)}</span><span class="val" style="font-size:15px;color:${s.color || '#0F172A'}">${escapeHTML(s.value)}</span></div>`).join('')}
      </div>
    ` : ''}
    ${headers.length > 0 ? `
      <table>
        <thead><tr>${headers.map(h => `<th>${escapeHTML(h)}</th>`).join('')}</tr></thead>
        <tbody>
          ${rows.map(r => `<tr>${r.map(cell => `<td>${escapeHTML(cell)}</td>`).join('')}</tr>`).join('')}
        </tbody>
      </table>
    ` : ''}
  `;
  return openPrintDocument(title.replace(/\s+/g, '_'), body);
}
