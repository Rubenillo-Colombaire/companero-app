let preparedClosure = null;
let closurePdfUrl = '';

function clearClosurePreview() {
  $('previewCard').classList.add('hidden');
  $('previewSheet').replaceChildren();
  $('printArea').replaceChildren();
  $('openPdf').removeAttribute('href');
  $('openPdf').classList.add('hidden');
  $('sharePdf').classList.add('hidden');
  $('pdfHelp').textContent = '';
  if (closurePdfUrl) URL.revokeObjectURL(closurePdfUrl);
  closurePdfUrl = '';
  preparedClosure = null;
}

function closureSheet(c) {
  const values = {
    heading: 'CENTRAL DE RESIDUOS ALIMENTARIOS',
    title: 'CENRESA',
    subtitle: 'CONTROL DE ENTRADA DE ACEITE',
    left: [
      ['Fecha', c.date.split('-').reverse().join('/')], ['Hora de llegada', c.arrival],
      ['Matrícula', c.plate], ['Chófer', c.driver],
    ],
    right: [
      ['Ruta', c.route], ['Población ppal / km', c.km ? c.km + ' km' : ''],
      ['Aceite en albaranes', num(c.kg) + ' kg'], ['Servicios realizados', c.services],
    ],
    bins: [
      ['ENTREGA BIDONES', '25 kg · 50 kg · 120 kg · 200 kg · Garrafas · Contenedores'],
      ['DEVOLUCIÓN DE BIDONES', '25 kg · 50 kg · 120 kg · 200 kg · Contenedores'],
    ],
    weight: [
      ['Peso bruto', c.gross === null ? '' : num(c.gross) + ' kg'], ['Total peso bruto', ''],
      ['Descuento tara', c.tare === null ? '' : num(c.tare) + ' kg'], ['Subtotal', ''],
      ['Kilos domiciliario', ''], ['Subtotal', ''], ['Porcentaje de análisis', ''],
      ['Total kilos netos R', c.net === null ? '' : num(c.net) + ' kg'],
    ],
    inFilters: [['Malla', c.mesh], ['Lama inox', c.inox], ['Total', c.mesh + c.inox]],
    outFilters: [['Malla', ''], ['Lama inox', ''], ['Total', '']],
    accounts: [
      ['Dinero al salir', c.opening === null ? '' : money(c.opening)], ['Gastado aceite', money(c.cash)],
      ['Dietas', ''], ['Total gastado', money(c.spent)], ['Le queda', c.remaining === null ? '' : money(c.remaining)],
      ['Se le entregan', c.given === null ? '' : money(c.given)], ['Sale con', c.sale === null ? '' : money(c.sale)],
    ],
    breakdown: [['Aceite', money(c.cash)], ...c.expenses.map(e => [e.name, money(e.amount)]), ['Total', money(c.spent)]],
    filters: ['TOTAL PESO BIDONES Y PALETS VACÍOS', 'TOTAL FILTROS TRAÍDOS DE LA RUTA'],
    sign: ['FIRMA CHÓFER', 'FIRMA ENCARGADO QUE RECIBE'],
  };
  return values;
}

function sheetHTML(sheet) {
  const fields = rows => rows.map(([label, value]) => `<div class="pfield"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('');
  return `<article class="sheet">
    <div class="sheethead">
      <div>${fields(sheet.left)}</div>
      <div class="sheettitle"><b>${sheet.heading}</b><h2>${sheet.title}</h2><b>${sheet.subtitle}</b></div>
      <div>${fields(sheet.right)}</div>
    </div>
    <div class="barline">${sheet.bins.map(([label, value]) => `<div>${label}<br><small>${value}</small></div>`).join('')}</div>
    <div class="sheetbody">
      <div class="weight"><h3>CONTROL DE PESO</h3>${fields(sheet.weight)}</div>
      <div class="midblank">${sheet.filters.map(label => `<div>${label} <span>__________</span></div>`).join('')}
        <div class="filters"><h3>ENTRADOS HOY</h3>${fields(sheet.inFilters)}<h3>SALIDA MAÑANA</h3>${fields(sheet.outFilters)}</div>
      </div>
      <div class="cashbox"><h3>CUENTAS DÍA</h3>${fields(sheet.accounts)}
        <div class="breakdown"><b>DESGLOSE TOTAL GASTADO</b>${fields(sheet.breakdown)}</div>
      </div>
    </div>
    <div class="signatures">${sheet.sign.map(label => `<span>${label}</span>`).join('')}</div>
  </article>`;
}

function makeClosurePdf(sheet) {
  const pdf = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  pdf.setProperties({ title: 'Cierre CENRESA' });
  pdf.setLineWidth(.25);
  const title = (label, x, y, size = 10) => {
    pdf.setFont('helvetica', 'bold').setFontSize(size).text(label, x, y, { align: 'center' });
  };
  const fields = (rows, x, y, width, rowHeight = 7) => {
    for (const [label, value] of rows) {
      pdf.setFont('helvetica', 'normal').setFontSize(8.5);
      const labelLines = pdf.splitTextToSize(String(label), width * .54);
      pdf.setFont('helvetica', 'bold');
      const valueLines = pdf.splitTextToSize(String(value ?? ''), width * .42);
      const height = Math.max(rowHeight, 2 + 3.5 * Math.max(labelLines.length, valueLines.length));
      pdf.text(valueLines, x + width - 1, y + 3.5, { align: 'right' });
      pdf.setFont('helvetica', 'normal').text(labelLines, x + 1, y + 3.5);
      pdf.line(x, y + height, x + width, y + height);
      y += height;
    }
    return y;
  };
  const leftEnd = fields(sheet.left, 9, 12, 86);
  const rightEnd = fields(sheet.right, 202, 12, 86);
  title(sheet.heading, 148.5, 16, 10);
  title(sheet.title, 148.5, 28, 24);
  title(sheet.subtitle, 148.5, 36, 10);

  const barY = Math.max(47, leftEnd + 5, rightEnd + 5);
  pdf.rect(9, barY, 279, 13).line(148.5, barY, 148.5, barY + 13);
  sheet.bins.forEach(([label, value], i) => {
    const center = 78.75 + i * 139.5;
    title(label, center, barY + 4.7);
    pdf.setFont('helvetica', 'normal').setFontSize(8).text(value, center, barY + 9.5, { align: 'center' });
  });

  const columnsY = barY + 18, columnWidth = 89;
  const weightX = 9, filtersX = 104, cashX = 199;
  title('CONTROL DE PESO', weightX + columnWidth / 2, columnsY + 6);
  title('CUENTAS DÍA', cashX + columnWidth / 2, columnsY + 6);
  const weightEnd = fields(sheet.weight, weightX + 3, columnsY + 9, 83);
  const cashEnd = fields(sheet.accounts, cashX + 3, columnsY + 9, 83);
  pdf.setFont('helvetica', 'normal').setFontSize(8);
  sheet.filters.forEach((label, i) => pdf.text(label + '  __________', filtersX + 3, columnsY + 6 + 6 * i));
  title('ENTRADOS HOY', filtersX + columnWidth / 2, columnsY + 22);
  const enteredEnd = fields(sheet.inFilters, filtersX + 8, columnsY + 24, 73, 5);
  title('SALIDA MAÑANA', filtersX + columnWidth / 2, enteredEnd + 6);
  const filtersEnd = fields(sheet.outFilters, filtersX + 8, enteredEnd + 8, 73, 5);

  const breakdownLabel = 'DESGLOSE TOTAL GASTADO';
  const linesNeeded = sheet.breakdown.reduce((n, [label]) => {
    pdf.setFontSize(8.5);
    return n + Math.max(5, 2 + 3.5 * pdf.splitTextToSize(label, 83 * .54).length);
  }, 0);
  const fits = cashEnd + 8 + linesNeeded <= 175;
  const bottom = Math.max(columnsY + 81, weightEnd + 4, filtersEnd + 4, cashEnd + 8 + (fits ? linesNeeded : 0));
  for (const x of [weightX, filtersX, cashX]) pdf.rect(x, columnsY, columnWidth, bottom - columnsY);
  if (fits) {
    title(breakdownLabel, cashX + columnWidth / 2, cashEnd + 5, 8);
    fields(sheet.breakdown, cashX + 3, cashEnd + 6, 83, 5);
  } else {
    title('Desglose en la página siguiente', cashX + columnWidth / 2, cashEnd + 5, 8);
  }
  sheet.sign.forEach((label, i) => {
    const center = 77 + i * 143, y = Math.max(180, bottom + 12);
    pdf.line(center - 36, y, center + 36, y);
    title(label, center, y + 5, 9);
  });

  if (!fits) {
    const addBreakdownPage = () => {
      pdf.addPage();
      title(breakdownLabel, 148.5, 16, 13);
      return 23;
    };
    let y = addBreakdownPage();
    for (const row of sheet.breakdown) {
      pdf.setFontSize(8.5);
      const lines = pdf.splitTextToSize(row[0], 279 * .54);
      if (y + Math.max(7, 2 + 3.5 * lines.length) >= 196) y = addBreakdownPage();
      y = fields([row], 9, y, 279);
    }
  }
  return pdf.output('blob');
}

function preparePrint() {
  const closeDate = $('closeDate');
  if (!closeDate.value) {
    $('closeMessage').textContent = 'Selecciona la fecha de la jornada.';
    closeDate.focus();
    return;
  }
  const closure = closureData();
  for (const field of ['opening', 'given', 'gross', 'tare']) {
    if (val(field) === '') closure[field] = null;
  }
  if (closure.gross === null || closure.tare === null) closure.net = null;
  if (closure.opening === null) closure.remaining = null;
  if (closure.remaining === null || closure.given === null) closure.sale = null;
  if (closure.gross !== null && closure.tare !== null && closure.gross < closure.tare) {
    $('closeMessage').textContent = 'El peso bruto debe ser igual o superior a la tara.';
    return;
  }
  clearClosurePreview();
  const sheet = closureSheet(closure);
  const markup = sheetHTML(sheet);
  $('printArea').innerHTML = markup;
  $('previewSheet').innerHTML = markup;
  $('previewCard').classList.remove('hidden');
  $('closeMessage').textContent = 'Vista previa lista. Pulsa «Guardar cierre» si quieres conservar esta jornada.';
  try {
    const pdf = makeClosurePdf(sheet);
    const filename = 'Cierre-CENRESA-' + closure.date + '.pdf';
    preparedClosure = new File([pdf], filename, { type: 'application/pdf' });
    closurePdfUrl = URL.createObjectURL(preparedClosure);
    $('openPdf').href = closurePdfUrl;
    $('openPdf').classList.remove('hidden');
    if (navigator.canShare?.({ files: [preparedClosure] })) $('sharePdf').classList.remove('hidden');
    $('pdfHelp').textContent = 'En iPhone, puedes abrir el PDF y elegir Compartir → Imprimir.';
  } catch {
    $('pdfHelp').textContent = 'Puedes usar «Imprimir» y guardar el PDF desde el menú de impresión.';
  }
  $('previewCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function printPrepared() {
  if (!$('printArea').firstElementChild) return;
  document.body.classList.add('print-closure');
  try { window.print(); }
  catch {
    document.body.classList.remove('print-closure');
    $('pdfHelp').textContent = 'El navegador no ha abierto la impresión. Abre el PDF y elige Compartir → Imprimir.';
  }
}

addEventListener('afterprint', () => document.body.classList.remove('print-closure'));

async function sharePrepared() {
  if (!preparedClosure) return;
  try {
    await navigator.share({ files: [preparedClosure], title: 'Cierre CENRESA' });
  } catch (error) {
    if (error.name !== 'AbortError') $('pdfHelp').textContent = 'Abre el PDF y usa Compartir desde el visor del iPhone.';
  }
}
