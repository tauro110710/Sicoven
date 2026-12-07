import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Company, JournalEntry, PurchaseRecord, SaleRecord } from '../types/accounting';
import { formatBs, formatUsd, formatDate, formatNumberVe } from './formatters';
import { allowsUsdForOperationDate, formatUsdForDate } from './monetaryPolicy';
import { DEFAULT_LOGO_LOS_ANDES } from '../data/defaultLogos';
import { todayLocalIso } from './localDate';
import { resolveVatOwnDailySalesSources } from '../types/vatOwnDeclaration';
import { getDocumentLuxuryTax } from '../types/vatFiscalEngine';
import { getReportScaleDate } from '../types/reportMonetaryReexpression';

/**
 * Descarga explícita del PDF para Chromium y Electron.
 * jsPDF.save() puede no iniciar la descarga en algunos contextos de escritorio;
 * se genera el Blob y se dispara un enlace temporal con nombre de archivo.
 */
async function downloadPdf(doc: jsPDF, filename: string): Promise<void> {
  const blob = doc.output('blob');
  if (!(blob instanceof Blob) || blob.size === 0) throw new Error('El documento PDF generado está vacío.');
  if (window.sicovenStore?.savePdf) {
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('No se pudo preparar el PDF para guardarlo.'));
      reader.onload = () => {
        const result = String(reader.result || '');
        const comma = result.indexOf(',');
        if (comma < 0) reject(new Error('No se pudo codificar el documento PDF.'));
        else resolve(result.slice(comma + 1));
      };
      reader.readAsDataURL(blob);
    });
    const result = await window.sicovenStore.savePdf({ fileName: filename, base64 });
    if (!result.ok && !result.canceled) throw new Error('No se pudo guardar el documento PDF.');
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  try { link.click(); } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}


/**
 * Helper to convert any image or SVG data-uri into PNG data URL for jsPDF
 */
async function getRasterizedLogo(imageSrc?: string): Promise<string | null> {
  const src = imageSrc || DEFAULT_LOGO_LOS_ANDES;
  if (src.startsWith('data:image/png') || src.startsWith('data:image/jpeg')) {
    return src;
  }

  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width || 200;
        canvas.height = img.height || 60;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
          return;
        }
      } catch {
        resolve(null);
      }
      resolve(null);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Standard Venezuelan Accounting Header for PDF
 */
async function addPdfHeader(
  doc: jsPDF,
  company: Company,
  reportTitle: string,
  subtitle: string,
  currencyNote = 'Moneda: Bs. y USD'
): Promise<number> {
  const pageWidth = doc.internal.pageSize.getWidth();
  let currentY = 14;

  // Render Company Logo
  try {
    const logoData = await getRasterizedLogo(company.logoUrl);
    if (logoData) {
      doc.addImage(logoData, 'PNG', 14, currentY, 48, 15);
    }
  } catch {
    // If image fails, fallback to elegant text block
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(company.name.slice(0, 25), 14, currentY + 6);
  }

  // Right-aligned company legal data
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(company.name, pageWidth - 14, currentY + 3, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`RIF: ${company.rif} • ${company.taxpayerType === 'ESPECIAL' ? 'Contribuyente Especial SENIAT' : 'Contribuyente Ordinario'}`, pageWidth - 14, currentY + 7, { align: 'right' });
  doc.text(company.address.slice(0, 60), pageWidth - 14, currentY + 11, { align: 'right' });

  currentY += 19;

  // Separator line
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.8);
  doc.line(14, currentY, pageWidth - 14, currentY);

  currentY += 6;

  // Report Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(reportTitle.toUpperCase(), 14, currentY);

  // Subtitle / Notes & BCV Rate
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(subtitle, 14, currentY + 4.5);

  doc.text(currencyNote, pageWidth - 14, currentY + 4.5, { align: 'right' });

  return currentY + 9;
}

/**
 * Standard Venezuelan Accounting Footer with Signatures & Page Numbers
 */
function addPdfFooter(doc: jsPDF, totalPagesPlaceholder: string = '') {
  const pageCount = (doc as any).internal.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);

    // Bottom border
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);

    // Left info
    doc.text(
      'SICOVEN • Sistema Contable VEN-NIF & SENIAT • Normas de Información Financiera de Venezuela',
      14,
      pageHeight - 8
    );

    // Right page number
    doc.text(`Página ${i} de ${pageCount}`, pageWidth - 14, pageHeight - 8, {
      align: 'right'
    });
  }
}

/**
 * Add signature block on the last page of official statements
 */
function addSignatureBlock(doc: jsPDF, startY: number, company: Company) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // If near bottom, create new page
  if (startY > pageHeight - 45) {
    doc.addPage();
    startY = 35;
  }

  const y = startY + 18;
  const col1X = 25;
  const col2X = pageWidth - 85;
  const lineW = 60;

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);

  // Line 1
  doc.line(col1X, y, col1X + lineW, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('CONTADOR PÚBLICO COLEGIADO', col1X + lineW / 2, y + 4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text('C.P.C. N° ___________', col1X + lineW / 2, y + 8, { align: 'center' });

  // Line 2
  doc.line(col2X, y, col2X + lineW, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('REPRESENTANTE LEGAL', col2X + lineW / 2, y + 4, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(company.name.slice(0, 30), col2X + lineW / 2, y + 8, { align: 'center' });
}

/**
 * 1. EXPORT LIBRO DIARIO TO PDF
 */
export async function exportDiarioPdf(
  company: Company,
  entries: JournalEntry[],
  displayCurrency: 'BS' | 'USD' | 'DUAL'
) {
  // Landscape is preferred for accounting journals to accommodate dual currencies
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });

  // El libro completo puede ser histórico: cada renglón decide si admite USD
  // con la regla monetaria de su propia fecha contable.
  const hasUsdEntries = entries.some(entry => allowsUsdForOperationDate(entry.date));
  const startY = await addPdfHeader(
    doc,
    company,
    'Libro Diario General',
    `Ejercicio Económico ${company.fiscalYear} • Principios VEN-NIF (FCCPV)`,
    hasUsdEntries ? 'Moneda: Bs. y USD' : 'Moneda: Bs. (sin USD antes de 2018)'
  );

  const tableBody: any[] = [];
  let totalDebitBs = 0;
  let totalCreditBs = 0;
  let totalDebitUsd = 0;
  let totalCreditUsd = 0;

  for (const entry of entries) {
    // Entry header row
    tableBody.push([
      {
        content: `Asiento N° ${entry.entryNumber} • Fecha: ${formatDate(entry.date)} • Tipo: ${entry.type} ${entry.referenceDoc ? `(Ref: ${entry.referenceDoc})` : ''} - Glosa: ${entry.description}`,
        colSpan: 6,
        styles: { fillColor: [241, 245, 249], fontStyle: 'bold', textColor: [15, 23, 42] }
      }
    ]);

    const usdAllowed = allowsUsdForOperationDate(entry.date);
    for (const item of entry.items) {
      totalDebitBs += item.debitBs || 0;
      totalCreditBs += item.creditBs || 0;
      totalDebitUsd += usdAllowed ? item.debitUsd || 0 : 0;
      totalCreditUsd += usdAllowed ? item.creditUsd || 0 : 0;

      tableBody.push([
        item.accountCode,
        item.accountName,
        item.debitBs > 0 ? formatNumberVe(item.debitBs) : '-',
        item.creditBs > 0 ? formatNumberVe(item.creditBs) : '-',
        usdAllowed && item.debitUsd > 0 ? `$ ${item.debitUsd.toFixed(2)}` : '-',
        usdAllowed && item.creditUsd > 0 ? `$ ${item.creditUsd.toFixed(2)}` : '-'
      ]);
    }
  }

  // Summary row
  tableBody.push([
    { content: 'TOTALES SUMAS IGUALES:', colSpan: 2, styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } },
    { content: formatNumberVe(totalDebitBs), styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } },
    { content: formatNumberVe(totalCreditBs), styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } },
    { content: hasUsdEntries ? `$ ${totalDebitUsd.toFixed(2)}` : '-', styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } },
    { content: hasUsdEntries ? `$ ${totalCreditUsd.toFixed(2)}` : '-', styles: { halign: 'right', fontStyle: 'bold', fillColor: [226, 232, 240] } }
  ]);

  autoTable(doc, {
    startY,
    head: [['Código Cuenta', 'Denominación de la Cuenta', 'Debe (Bs.)', 'Haber (Bs.)', 'Debe ($ USD)', 'Haber ($ USD)']],
    body: tableBody,
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 2, font: 'helvetica' },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'left' },
    columnStyles: {
      0: { cellWidth: 28, font: 'courier' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 32, halign: 'right', font: 'courier' },
      3: { cellWidth: 32, halign: 'right', font: 'courier' },
      4: { cellWidth: 26, halign: 'right', font: 'courier' },
      5: { cellWidth: 26, halign: 'right', font: 'courier' }
    },
    margin: { left: 14, right: 14, bottom: 20 }
  });

  const finalY = (doc as any).lastAutoTable.finalY || 100;
  addSignatureBlock(doc, finalY, company);
  addPdfFooter(doc);

  const cleanName = company.name.replace(/[^A-Za-z0-9]/g, '_').slice(0, 20);
  await downloadPdf(doc, `Libro_Diario_${cleanName}_${todayLocalIso()}.pdf`);
}

/**
 * 2. EXPORT LIBRO MAYOR TO PDF
 */
export async function exportMayorPdf(
  company: Company,
  accountsWithMovements: any[],
  displayCurrency: 'BS' | 'USD' | 'DUAL'
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });

  const hasUsdMovements = accountsWithMovements.some(acc =>
    (acc.movements || []).some((mov: any) => allowsUsdForOperationDate(mov.date))
  );
  const startY = await addPdfHeader(
    doc,
    company,
    'Libro Mayor Analítico',
    `Movimientos y Saldos por Cuenta • Normas VEN-NIF • Ejercicio ${company.fiscalYear}`,
    hasUsdMovements ? 'Moneda: Bs. y USD' : 'Moneda: Bs. (sin USD antes de 2018)'
  );

  const tableBody: any[] = [];

  for (const acc of accountsWithMovements) {
    // Account section header
    tableBody.push([
      {
        content: `CUENTA: ${acc.code} - ${acc.name} (${acc.type}) | SALDO: ${formatBs(acc.balanceBs)} (${formatUsdForDate(acc.balanceUsd, acc.movements?.at(-1)?.date)}) [${acc.balanceNature}]`,
        colSpan: 5,
        styles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' }
      }
    ]);

    for (const mov of acc.movements) {
      tableBody.push([
        formatDate(mov.date),
        `#${mov.entryNumber}`,
        mov.description,
        mov.debitBs > 0 ? formatNumberVe(mov.debitBs) : '-',
        mov.creditBs > 0 ? formatNumberVe(mov.creditBs) : '-'
      ]);
    }

    // Account total footer
    tableBody.push([
      { content: `TOTAL ${acc.code}:`, colSpan: 3, styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] } },
      { content: formatNumberVe(acc.totalDebitBs), styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] } },
      { content: formatNumberVe(acc.totalCreditBs), styles: { halign: 'right', fontStyle: 'bold', fillColor: [241, 245, 249] } }
    ]);
  }

  autoTable(doc, {
    startY,
    head: [['Fecha', 'Asiento', 'Concepto / Operación', 'Debe (Bs.)', 'Haber (Bs.)']],
    body: tableBody,
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 2, font: 'helvetica' },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 22, font: 'courier' },
      1: { cellWidth: 16, halign: 'center' },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 32, halign: 'right', font: 'courier' },
      4: { cellWidth: 32, halign: 'right', font: 'courier' }
    },
    margin: { left: 14, right: 14, bottom: 20 }
  });

  const finalY = (doc as any).lastAutoTable.finalY || 100;
  addSignatureBlock(doc, finalY, company);
  addPdfFooter(doc);

  const cleanName = company.name.replace(/[^A-Za-z0-9]/g, '_').slice(0, 20);
  await downloadPdf(doc, `Libro_Mayor_${cleanName}_${todayLocalIso()}.pdf`);
}

/**
 * 3. EXPORT BALANCE DE COMPROBACIÓN TO PDF
 */
export async function exportBalanceComprobacionPdf(company: Company, accounts: any[]) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });

  const startY = await addPdfHeader(
    doc,
    company,
    'Balance de Comprobación de Sumas y Saldos',
    `Al ${new Date().toLocaleDateString('es-VE')} • Normas VEN-NIF (FCCPV)`
  );

  const activeAccounts = accounts.filter(a => a.hasMovement);
  const tableBody: any[] = [];

  let sumDebit = 0;
  let sumCredit = 0;
  let sumBalDebit = 0;
  let sumBalCredit = 0;

  for (const acc of activeAccounts) {
    sumDebit += acc.totalDebitBs;
    sumCredit += acc.totalCreditBs;
    sumBalDebit += acc.adjustedDebitBs;
    sumBalCredit += acc.adjustedCreditBs;

    tableBody.push([
      acc.code,
      acc.name,
      acc.totalDebitBs > 0 ? formatNumberVe(acc.totalDebitBs) : '-',
      acc.totalCreditBs > 0 ? formatNumberVe(acc.totalCreditBs) : '-',
      acc.adjustedDebitBs > 0 ? formatNumberVe(acc.adjustedDebitBs) : '-',
      acc.adjustedCreditBs > 0 ? formatNumberVe(acc.adjustedCreditBs) : '-'
    ]);
  }

  // Grand totals
  tableBody.push([
    { content: 'TOTALES Y COMPROBACIÓN:', colSpan: 2, styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: formatNumberVe(sumDebit), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [52, 211, 153] } },
    { content: formatNumberVe(sumCredit), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [52, 211, 153] } },
    { content: formatNumberVe(sumBalDebit), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [56, 189, 248] } },
    { content: formatNumberVe(sumBalCredit), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [56, 189, 248] } }
  ]);

  autoTable(doc, {
    startY,
    head: [
      [
        { content: 'Código', rowSpan: 2 },
        { content: 'Cuenta Contable', rowSpan: 2 },
        { content: 'SUMAS DEL MAYOR', colSpan: 2, styles: { halign: 'center' } },
        { content: 'SALDOS AJUSTADOS', colSpan: 2, styles: { halign: 'center' } }
      ],
      ['Debe (Bs.)', 'Haber (Bs.)', 'Deudor (Bs.)', 'Acreedor (Bs.)']
    ],
    body: tableBody,
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 2, font: 'helvetica' },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 26, font: 'courier' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 28, halign: 'right', font: 'courier' },
      3: { cellWidth: 28, halign: 'right', font: 'courier' },
      4: { cellWidth: 28, halign: 'right', font: 'courier' },
      5: { cellWidth: 28, halign: 'right', font: 'courier' }
    },
    margin: { left: 14, right: 14, bottom: 20 }
  });

  const finalY = (doc as any).lastAutoTable.finalY || 100;
  addSignatureBlock(doc, finalY, company);
  addPdfFooter(doc);

  const cleanName = company.name.replace(/[^A-Za-z0-9]/g, '_').slice(0, 20);
  await downloadPdf(doc, `Balance_Comprobacion_${cleanName}_${todayLocalIso()}.pdf`);
}

/**
 * 4. EXPORT BALANCE GENERAL & ESTADO DE RESULTADOS TO PDF
 */
export async function exportBalanceGeneralPdf(
  company: Company,
  activoAccounts: any[],
  pasivoAccounts: any[],
  patrimonioAccounts: any[],
  ingresosAccounts: any[],
  costosAccounts: any[],
  gastosAccounts: any[],
  totals: {
    totalActivoBs: number; totalActivoUsd: number;
    totalPasivoBs: number; totalPasivoUsd: number;
    totalPatrimonioBs: number; totalPatrimonioUsd: number;
    totalPasivoPatrimonioBs: number; totalPasivoPatrimonioUsd: number;
    totalIngresosBs: number; totalIngresosUsd: number;
    totalCostosBs: number; totalCostosUsd: number;
    totalGastosBs: number; totalGastosUsd: number;
    utilidadNetaBs: number; utilidadNetaUsd: number;
  }
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });

  const startY = await addPdfHeader(
    doc,
    company,
    'Estado de Situación Financiera y Estado de Resultados',
    `Clasificado según VEN-NIF NIC 1 • Al ${new Date().toLocaleDateString('es-VE')}`
  );

  const tableBody: any[] = [];

  // El cierre del ejercicio fija la fecha de presentación: antes de 2018 no se
  // muestra equivalente USD, la columna queda en "-" con la regla central.
  const exerciseUsdDate = getReportScaleDate(Number(company.fiscalYear));
  const exerciseUsd = (amount: number) => formatUsdForDate(amount, exerciseUsdDate);
  const exerciseUsdNegative = (amount: number) =>
    allowsUsdForOperationDate(exerciseUsdDate) ? `-${formatUsd(amount)}` : '-';

  // Cada importe se presenta desde su saldo nativo; no se convierte una moneda a otra.
  const addSection = (label: string, bs: number, usd: number, color: number[]) => tableBody.push([
    { content: label, colSpan: 2, styles: { fillColor: color, textColor: [255, 255, 255], fontStyle: 'bold' } },
    { content: formatBs(bs), styles: { fillColor: color, textColor: [255, 255, 255], fontStyle: 'bold', halign: 'right' } },
    { content: exerciseUsd(usd), styles: { fillColor: color, textColor: [255, 255, 255], fontStyle: 'bold', halign: 'right' } }
  ]);
  const addAccount = (acc: any, bs: number, usd: number) => tableBody.push([acc.code, acc.name, formatNumberVe(bs), exerciseUsd(usd)]);
  const addTotal = (label: string, bs: number, usd: number) => tableBody.push([
    { content: label, colSpan: 2, styles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'right' } },
    { content: formatBs(bs), styles: { fillColor: [15, 23, 42], textColor: [56, 189, 248], fontStyle: 'bold', halign: 'right' } },
    { content: exerciseUsd(usd), styles: { fillColor: [15, 23, 42], textColor: [56, 189, 248], fontStyle: 'bold', halign: 'right' } }
  ]);

  addSection('1. ACTIVO', totals.totalActivoBs, totals.totalActivoUsd, [16, 185, 129]);
  for (const acc of activoAccounts) addAccount(acc, acc.adjustedDebitBs - acc.adjustedCreditBs, acc.adjustedDebitUsd - acc.adjustedCreditUsd);
  addSection('2. PASIVO', totals.totalPasivoBs, totals.totalPasivoUsd, [14, 165, 233]);
  for (const acc of pasivoAccounts) addAccount(acc, acc.adjustedCreditBs - acc.adjustedDebitBs, acc.adjustedCreditUsd - acc.adjustedDebitUsd);
  addSection('3. PATRIMONIO NETO', totals.totalPatrimonioBs, totals.totalPatrimonioUsd, [168, 85, 247]);
  for (const acc of patrimonioAccounts) addAccount(acc, acc.adjustedCreditBs - acc.adjustedDebitBs, acc.adjustedCreditUsd - acc.adjustedDebitUsd);
  addAccount({ code: '3.3.1.02', name: 'Resultado Neto del Ejercicio (Ganancia / Pérdida)' }, totals.utilidadNetaBs, totals.utilidadNetaUsd);
  addTotal('TOTAL PASIVO + PATRIMONIO NETO:', totals.totalPasivoPatrimonioBs, totals.totalPasivoPatrimonioUsd);

  tableBody.push([{ content: 'ESTADO DE RESULTADOS DEL EJERCICIO (GANANCIAS Y PÉRDIDAS)', colSpan: 4, styles: { fillColor: [51, 65, 85], textColor: [255, 255, 255], fontStyle: 'bold' } }]);
  tableBody.push(['4.1', '(+) Ingresos Operacionales y Ventas Netas', formatNumberVe(totals.totalIngresosBs), exerciseUsd(totals.totalIngresosUsd)]);
  tableBody.push(['5.1', '(-) Costo de Ventas', '-' + formatNumberVe(totals.totalCostosBs), exerciseUsdNegative(totals.totalCostosUsd)]);
  tableBody.push([{ content: '(=) UTILIDAD BRUTA EN VENTAS:', colSpan: 2, styles: { fontStyle: 'bold', halign: 'right' } }, { content: formatBs(totals.totalIngresosBs - totals.totalCostosBs), styles: { fontStyle: 'bold', halign: 'right' } }, { content: exerciseUsd(totals.totalIngresosUsd - totals.totalCostosUsd), styles: { fontStyle: 'bold', halign: 'right' } }]);
  tableBody.push(['6.1', '(-) Gastos Operacionales y de Administración', '-' + formatNumberVe(totals.totalGastosBs), exerciseUsdNegative(totals.totalGastosUsd)]);
  tableBody.push([{ content: '(=) RESULTADO NETO INTEGRAL DEL EJERCICIO:', colSpan: 2, styles: { fontStyle: 'bold', halign: 'right', fillColor: [241, 245, 249] } }, { content: formatBs(totals.utilidadNetaBs), styles: { fontStyle: 'bold', halign: 'right', fillColor: [241, 245, 249], textColor: [5, 150, 105] } }, { content: exerciseUsd(totals.utilidadNetaUsd), styles: { fontStyle: 'bold', halign: 'right', fillColor: [241, 245, 249], textColor: [5, 150, 105] } }]);
  autoTable(doc, {
    startY,
    head: [['Código', 'Denominación de la Cuenta', 'Monto en Bolívares (Bs.)', 'Monto en Dólares (USD)']],
    body: tableBody,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, font: 'helvetica' },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 26, font: 'courier' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 48, halign: 'right', font: 'courier', fontStyle: 'bold' },
      3: { cellWidth: 38, halign: 'right', font: 'courier', fontStyle: 'bold' }
    },
    margin: { left: 14, right: 14, bottom: 20 }
  });

  const finalY = (doc as any).lastAutoTable.finalY || 100;
  addSignatureBlock(doc, finalY, company);
  addPdfFooter(doc);

  const cleanName = company.name.replace(/[^A-Za-z0-9]/g, '_').slice(0, 20);
  await downloadPdf(doc, `Balance_General_${cleanName}_${todayLocalIso()}.pdf`);
}

/**
 * 5. EXPORT BALANCE DE COMPROBACIÓN AJUSTADO (HOJA DE TRABAJO 6/8 COLUMNAS) TO PDF
 */
export async function exportBalanceAjustadoPdf(company: Company, accounts: any[]) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });

  const startY = await addPdfHeader(
    doc,
    company,
    'Balance de Comprobación Ajustado (Hoja de Trabajo)',
    `Al ${new Date().toLocaleDateString('es-VE')} • Normas VEN-NIF (FCCPV)`
  );

  const activeAccounts = accounts.filter(a => a.hasMovement);
  const tableBody: any[] = [];

  let sumPreDebe = 0;
  let sumPreHaber = 0;
  let sumAdjDebe = 0;
  let sumAdjHaber = 0;
  let sumFinalDeudor = 0;
  let sumFinalAcreedor = 0;

  for (const acc of activeAccounts) {
    sumPreDebe += acc.unadjustedDebitBs;
    sumPreHaber += acc.unadjustedCreditBs;
    sumAdjDebe += acc.adjDebitBs;
    sumAdjHaber += acc.adjCreditBs;
    sumFinalDeudor += acc.adjustedDebitBs;
    sumFinalAcreedor += acc.adjustedCreditBs;

    tableBody.push([
      acc.code,
      acc.name,
      acc.unadjustedDebitBs > 0 ? formatNumberVe(acc.unadjustedDebitBs) : '-',
      acc.unadjustedCreditBs > 0 ? formatNumberVe(acc.unadjustedCreditBs) : '-',
      acc.adjDebitBs > 0 ? formatNumberVe(acc.adjDebitBs) : '-',
      acc.adjCreditBs > 0 ? formatNumberVe(acc.adjCreditBs) : '-',
      acc.adjustedDebitBs > 0 ? formatNumberVe(acc.adjustedDebitBs) : '-',
      acc.adjustedCreditBs > 0 ? formatNumberVe(acc.adjustedCreditBs) : '-'
    ]);
  }

  // Grand totals row
  tableBody.push([
    { content: 'TOTALES Y CUADRE:', colSpan: 2, styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: formatNumberVe(sumPreDebe), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: formatNumberVe(sumPreHaber), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: formatNumberVe(sumAdjDebe), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [251, 191, 36] } },
    { content: formatNumberVe(sumAdjHaber), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [251, 191, 36] } },
    { content: formatNumberVe(sumFinalDeudor), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [52, 211, 153] } },
    { content: formatNumberVe(sumFinalAcreedor), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [52, 211, 153] } }
  ]);

  autoTable(doc, {
    startY,
    head: [
      [
        { content: 'Código', rowSpan: 2 },
        { content: 'Cuenta Contable', rowSpan: 2 },
        { content: 'SALDOS PREVIOS', colSpan: 2, styles: { halign: 'center' } },
        { content: 'AJUSTES DEL PERÍODO', colSpan: 2, styles: { halign: 'center' } },
        { content: 'SALDOS AJUSTADOS', colSpan: 2, styles: { halign: 'center' } }
      ],
      ['Debe (Bs.)', 'Haber (Bs.)', 'Debe (Bs.)', 'Haber (Bs.)', 'Deudor (Bs.)', 'Acreedor (Bs.)']
    ],
    body: tableBody,
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 1.8, font: 'helvetica' },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 24, font: 'courier' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 26, halign: 'right', font: 'courier' },
      3: { cellWidth: 26, halign: 'right', font: 'courier' },
      4: { cellWidth: 26, halign: 'right', font: 'courier' },
      5: { cellWidth: 26, halign: 'right', font: 'courier' },
      6: { cellWidth: 26, halign: 'right', font: 'courier' },
      7: { cellWidth: 26, halign: 'right', font: 'courier' }
    },
    margin: { left: 14, right: 14, bottom: 20 }
  });

  const finalY = (doc as any).lastAutoTable.finalY || 100;
  addSignatureBlock(doc, finalY, company);
  addPdfFooter(doc);

  const cleanName = company.name.replace(/[^A-Za-z0-9]/g, '_').slice(0, 20);
  await downloadPdf(doc, `Balance_Comprobacion_Ajustado_${cleanName}_${todayLocalIso()}.pdf`);
}

/**
 * 6. EXPORT CÉDULA DE CONCILIACIÓN BANCARIA TO PDF
 */
export async function exportConciliacionPdf(
  company: Company,
  bankAccount: any,
  cutoffDate: string,
  data: {
    bankStatementBalanceBs: number;
    bankStatementBalanceUsd: number;
    depositsInTransit: any[];
    checksInTransit: any[];
    adjustedBankBalanceBs: number;
    adjustedBankBalanceUsd: number;
    bookBalanceBs: number;
    bookBalanceUsd: number;
    bankCreditsNotInBooks: any[];
    bankDebitsNotInBooks: any[];
    adjustedBookBalanceBs: number;
    adjustedBookBalanceUsd: number;
    differenceBs: number;
    differenceUsd: number;
  }
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });

  const startY = await addPdfHeader(
    doc,
    company,
    'Cédula de Conciliación Bancaria',
    `Banco: ${bankAccount.bankName} • Cta: ${bankAccount.accountNumber} • Al ${formatDate(cutoffDate)}`
  );

  const tableBody: any[] = [];

  // SECCIÓN 1: SALDO SEGÚN EXTRACTO BANCARIO
  tableBody.push([
    { content: '1. SALDO SEGÚN ESTADO DE CUENTA BANCARIO', colSpan: 2, styles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' } },
    { content: formatBs(data.bankStatementBalanceBs), styles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'right' } }
  ]);

  tableBody.push([
    { content: '(+) Depósitos en Tránsito (Cargados en Libros no Acreditados en Banco):', colSpan: 3, styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } }
  ]);
  if (data.depositsInTransit.length === 0) {
    tableBody.push(['-', 'Sin depósitos en tránsito a la fecha de corte', '0,00']);
  } else {
    for (const d of data.depositsInTransit) {
      tableBody.push([formatDate(d.date), `${d.description} ${d.referenceDoc ? `(Ref: ${d.referenceDoc})` : ''}`, formatNumberVe(d.debitBs)]);
    }
  }

  tableBody.push([
    { content: '(-) Cheques y Transferencias en Tránsito (Emitidos en Libros no Cobrados en Banco):', colSpan: 3, styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } }
  ]);
  if (data.checksInTransit.length === 0) {
    tableBody.push(['-', 'Sin cheques ni pagos pendientes en banco', '0,00']);
  } else {
    for (const c of data.checksInTransit) {
      tableBody.push([formatDate(c.date), `${c.description} ${c.referenceDoc ? `(Ref: ${c.referenceDoc})` : ''}`, `-${formatNumberVe(c.creditBs)}`]);
    }
  }

  tableBody.push([
    { content: '(=) SALDO BANCARIO CONCILIADO / AJUSTADO:', colSpan: 2, styles: { fontStyle: 'bold', fillColor: [226, 232, 240], halign: 'right' } },
    { content: formatBs(data.adjustedBankBalanceBs), styles: { fontStyle: 'bold', fillColor: [226, 232, 240], halign: 'right', textColor: [5, 150, 105] } }
  ]);

  // SECCIÓN 2: SALDO SEGÚN LIBROS DE CONTABILIDAD
  tableBody.push([
    { content: '2. SALDO SEGÚN LIBROS DE CONTABILIDAD (MAYOR GENERAL)', colSpan: 2, styles: { fillColor: [51, 65, 85], textColor: [255, 255, 255], fontStyle: 'bold' } },
    { content: formatBs(data.bookBalanceBs), styles: { fillColor: [51, 65, 85], textColor: [255, 255, 255], fontStyle: 'bold', halign: 'right' } }
  ]);

  tableBody.push([
    { content: '(+) Notas de Crédito Bancarias no Registradas en Libros (Intereses / Abonos Directos):', colSpan: 3, styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } }
  ]);
  if (data.bankCreditsNotInBooks.length === 0) {
    tableBody.push(['-', 'Sin créditos bancarios pendientes de registrar', '0,00']);
  } else {
    for (const cr of data.bankCreditsNotInBooks) {
      tableBody.push([formatDate(cr.date), `${cr.description} (Ref: ${cr.reference})`, formatNumberVe(cr.amountBs)]);
    }
  }

  tableBody.push([
    { content: '(-) Notas de Débito Bancarias no Registradas en Libros (Comisiones / IGTF / Gastos):', colSpan: 3, styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } }
  ]);
  if (data.bankDebitsNotInBooks.length === 0) {
    tableBody.push(['-', 'Sin débitos bancarios pendientes de registrar', '0,00']);
  } else {
    for (const db of data.bankDebitsNotInBooks) {
      tableBody.push([formatDate(db.date), `${db.description} (Ref: ${db.reference})`, `-${formatNumberVe(db.amountBs)}`]);
    }
  }

  tableBody.push([
    { content: '(=) SALDO EN LIBROS CONCILIADO / AJUSTADO:', colSpan: 2, styles: { fontStyle: 'bold', fillColor: [226, 232, 240], halign: 'right' } },
    { content: formatBs(data.adjustedBookBalanceBs), styles: { fontStyle: 'bold', fillColor: [226, 232, 240], halign: 'right', textColor: [5, 150, 105] } }
  ]);

  // DIFERENCIA DE CONCILIACIÓN
  const isSquare = data.differenceBs < 0.05 && data.differenceUsd <= 0.000001;
  tableBody.push([
    { content: isSquare ? 'ESTADO: CONCILIACIÓN CUADRADA EN Bs. Y USD' : 'DIFERENCIA PENDIENTE EN UNA O AMBAS MONEDAS:', colSpan: 2, styles: { fontStyle: 'bold', fillColor: isSquare ? [220, 252, 231] : [254, 226, 226], textColor: isSquare ? [22, 101, 52] : [153, 27, 27], halign: 'right' } },
    { content: formatBs(data.differenceBs), styles: { fontStyle: 'bold', fillColor: isSquare ? [220, 252, 231] : [254, 226, 226], textColor: isSquare ? [22, 101, 52] : [153, 27, 27], halign: 'right' } }
  ]);

  tableBody.push([
    { content: 'RESUMEN DE CONCILIACIÓN EN DOBLE MONEDA (VALORES HISTÓRICOS)', colSpan: 3, styles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' } }
  ]);
  // La fecha de corte es la fecha contable del corte: antes de 2018 los saldos
  // históricos USD no se presentan y la fila queda en "-".
  tableBody.push(['USD', 'Saldo según extracto', formatUsdForDate(data.bankStatementBalanceUsd, cutoffDate)]);
  tableBody.push(['USD', 'Saldo según libros', formatUsdForDate(data.bookBalanceUsd, cutoffDate)]);
  tableBody.push(['USD', 'Saldo bancario ajustado', formatUsdForDate(data.adjustedBankBalanceUsd, cutoffDate)]);
  tableBody.push(['USD', 'Saldo en libros ajustado', formatUsdForDate(data.adjustedBookBalanceUsd, cutoffDate)]);
  tableBody.push(['USD', 'Diferencia de conciliación', formatUsdForDate(data.differenceUsd, cutoffDate)]);

  autoTable(doc, {
    startY,
    head: [['Fecha / Ref', 'Descripción del Concepto Bancario / Contable', 'Monto en Bolívares (Bs.)']],
    body: tableBody,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, font: 'helvetica' },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 26, font: 'courier' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 44, halign: 'right', font: 'courier', fontStyle: 'bold' }
    },
    margin: { left: 14, right: 14, bottom: 20 }
  });

  const finalY = (doc as any).lastAutoTable.finalY || 100;
  addSignatureBlock(doc, finalY, company);
  addPdfFooter(doc);

  const cleanName = company.name.replace(/[^A-Za-z0-9]/g, '_').slice(0, 20);
  await downloadPdf(doc, `Conciliacion_Bancaria_${cleanName}_${todayLocalIso()}.pdf`);
}

/**
 * 7. EXPORT LIBRO DE COMPRAS FISCAL TO PDF (SENIAT)
 */
export async function exportComprasPdf(
  company: Company,
  purchases: PurchaseRecord[],
  monthFilter?: string
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });

  const periodLabel = monthFilter
    ? `Período Fiscal: ${monthFilter}`
    : `Ejercicio Económico ${company.fiscalYear}`;

  const startY = await addPdfHeader(
    doc,
    company,
    'Libro de Compras Fiscal',
    `${periodLabel} • Providencia Administrativa SNAT/2015/0049 • SENIAT`
  );

  let totalMonto = 0;
  let totalExento = 0;
  let totalBase = 0;
  let totalIva = 0;
  let totalRetenido = 0;
  let totalIslrRetenido = 0;
  let totalIgtf = 0;

  const hasCorrectionNotes = purchases.some(p => p.documentType === '02' || p.documentType === '03');
  const tableBody: any[] = purchases.map(p => {
    const sign = p.documentType === '03' ? -1 : 1;
    totalMonto += sign * (p.totalAmountBs || 0);
    totalExento += sign * (p.exemptAmountBs || 0);
    totalBase += sign * (p.taxableBaseBs || 0);
    totalIva += sign * (p.vatAmountBs || 0);
    totalRetenido += sign * (p.vatWithheldBs || 0);
    totalIslrRetenido += sign * (p.islrWithheldBs || 0);
    totalIgtf += sign * Number(p.igtfAmountBs || 0);

    return [
      p.opNumber,
      formatDate(p.invoiceDate),
      p.supplierRif,
      p.supplierName.slice(0, 32),
      (p.documentType === '03' ? 'NC ' : p.documentType === '02' ? 'ND ' : '') + p.invoiceNumber + (p.affectedInvoiceNumber ? ' / FAC ' + p.affectedInvoiceNumber : ''),
      p.controlNumber,
      formatNumberVe(sign * (p.totalAmountBs || 0)),
      Number(p.igtfAmountBs || 0) > 0 ? formatNumberVe(sign * Number(p.igtfAmountBs)) : '-',
      p.exemptAmountBs > 0 ? formatNumberVe(sign * p.exemptAmountBs) : '-',
      formatNumberVe(sign * p.taxableBaseBs),
      `${p.taxRate}%`,
      formatNumberVe(sign * p.vatAmountBs),
      p.retentionRate > 0 ? `${p.retentionRate}%` : '0%',
      p.vatWithheldBs > 0 ? formatNumberVe(sign * p.vatWithheldBs) : '-',
      (p.islrWithheldBs || 0) > 0 ? formatNumberVe(sign * (p.islrWithheldBs || 0)) : '-'
    ];
  });

  // Totals row
  tableBody.push([
    { content: hasCorrectionNotes ? 'TOTALES AJUSTADOS DEL PERÍODO:' : 'TOTALES DEL PERÍODO:', colSpan: 6, styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: formatNumberVe(totalMonto), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: formatNumberVe(totalIgtf), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [251, 191, 36] } },
    { content: formatNumberVe(totalExento), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: formatNumberVe(totalBase), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: '', styles: { fillColor: [15, 23, 42] } },
    { content: formatNumberVe(totalIva), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [52, 211, 153] } },
    { content: '', styles: { fillColor: [15, 23, 42] } },
    { content: formatNumberVe(totalRetenido), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [192, 132, 252] } },
    { content: formatNumberVe(totalIslrRetenido), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [129, 140, 248] } }
  ]);

  autoTable(doc, {
    startY,
    head: [[
      'Op.',
      'Fecha',
      'RIF Proveedor',
      'Razón Social',
      'N° Factura',
      'N° Control',
      'Total Compras (Bs.)',
      'IGTF (Bs.)',
      'Exento (Bs.)',
      'Base Imp. (Bs.)',
      '% Alíc.',
      'IVA Débito (Bs.)',
      '% Ret.',
      'IVA Retenido (Bs.)',
      'ISLR Retenido (Bs.)'
    ]],
    body: tableBody,
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 1.8, font: 'helvetica' },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 16, font: 'courier' },
      2: { cellWidth: 20, font: 'courier' },
      3: { cellWidth: 'auto' },
      4: { cellWidth: 16, font: 'courier' },
      5: { cellWidth: 16, font: 'courier' },
      6: { cellWidth: 20, halign: 'right', font: 'courier', fontStyle: 'bold' },
      7: { cellWidth: 14, halign: 'right', font: 'courier' },
      8: { cellWidth: 17, halign: 'right', font: 'courier' },
      9: { cellWidth: 18, halign: 'right', font: 'courier' },
      10: { cellWidth: 9, halign: 'center' },
      11: { cellWidth: 17, halign: 'right', font: 'courier' },
      12: { cellWidth: 9, halign: 'center' },
      13: { cellWidth: 18, halign: 'right', font: 'courier' },
      14: { cellWidth: 18, halign: 'right', font: 'courier' }
    },
    margin: { left: 14, right: 14, bottom: 20 }
  });

  const finalY = (doc as any).lastAutoTable.finalY || 100;
  addSignatureBlock(doc, finalY, company);
  addPdfFooter(doc);

  const cleanName = company.name.replace(/[^A-Za-z0-9]/g, '_').slice(0, 20);
  await downloadPdf(doc, `Libro_Compras_${cleanName}_${todayLocalIso()}.pdf`);
}

/**
 * 8. EXPORT LIBRO DE VENTAS FISCAL TO PDF (SENIAT)
 */
export async function exportVentasPdf(
  company: Company,
  sales: SaleRecord[],
  monthFilter?: string,
  zReportEntries: JournalEntry[] = [],
  sourceChoices: Record<string, 'Z' | 'INDIVIDUAL'> = {}
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'letter' });

  const periodLabel = monthFilter
    ? `Período Fiscal: ${monthFilter}`
    : `Ejercicio Económico ${company.fiscalYear}`;

  const hasUsdSales = sales.some(s => allowsUsdForOperationDate(s.invoiceDate)) ||
    zReportEntries.some(entry => entry.companyId === company.id && entry.fiscalZReport &&
      allowsUsdForOperationDate(entry.fiscalZReport.date || entry.date));
  const startY = await addPdfHeader(
    doc,
    company,
    'Libro de Ventas Fiscal',
    `${periodLabel} • Providencia Administrativa SNAT/2015/0049 • SENIAT`,
    hasUsdSales ? 'Moneda: Bs. y USD' : 'Moneda: Bs. (sin USD antes de 2018)'
  );

  let totalMonto = 0;
  let totalMontoUsd = 0;
  let totalExento = 0;
  let totalBase = 0;
  let totalIva = 0;
  let totalRetenido = 0;
  let totalIgtf = 0;
  let totalLuxuryTax = 0;

  const fiscalZEntries = zReportEntries.filter(entry => entry.companyId === company.id && entry.fiscalZReport);
  const sourceResolution = resolveVatOwnDailySalesSources({
    zReports: fiscalZEntries.map(entry => ({
      id: entry.id, date: entry.fiscalZReport!.date || entry.date,
      taxableBase16Bs: entry.fiscalZReport!.taxableBase16Bs, vat16Bs: entry.fiscalZReport!.vat16Bs,
      taxableBase8Bs: entry.fiscalZReport!.taxableBase8Bs, vat8Bs: entry.fiscalZReport!.vat8Bs,
      taxableBase31Bs: entry.fiscalZReport!.taxableBase31Bs, vat31Bs: entry.fiscalZReport!.vat31Bs,
      exemptSalesBs: entry.fiscalZReport!.exemptSalesBs
    })),
    sales: sales.filter(s => !s.isCancelled).map(s => ({
      id: s.id, date: s.invoiceDate, documentType: s.documentType, taxableBaseBs: s.taxableBaseBs,
      taxRate: s.taxRate, vatAmountBs: s.vatAmountBs, exemptAmountBs: s.exemptAmountBs
    })),
    choices: sourceChoices
  });
  const selectedIndividualIds = new Set(sourceResolution.days.filter(day => day.source === 'INDIVIDUAL').flatMap(day => day.sourceIds));
  const selectedZIds = new Set(sourceResolution.days.filter(day => day.source === 'Z').flatMap(day => day.sourceIds));
  const unresolvedDates = new Set(sourceResolution.unresolvedDates);
  const hasSalesCorrectionNotes = sales.some(s => s.documentType === '02' || s.documentType === '03');
  const tableBody: any[] = sales.map(s => {
    const sign = s.documentType === '03' ? -1 : 1;
    const included = selectedIndividualIds.has(s.id);
    const saleLuxuryTax = getDocumentLuxuryTax(s);
    const saleUsdAllowed = allowsUsdForOperationDate(s.invoiceDate);
    if (included) {
      totalMonto += sign * (s.totalAmountBs || 0);
      totalMontoUsd += saleUsdAllowed ? sign * (s.totalAmountUsd || 0) : 0;
      totalExento += sign * (s.exemptAmountBs || 0);
      totalBase += sign * (s.taxableBaseBs || 0);
      totalLuxuryTax += sign * saleLuxuryTax;
      totalIva += sign * (s.vatAmountBs || 0);
      totalRetenido += sign * (s.vatWithheldBs || 0);
      totalIgtf += sign * (s.igtfAmountBs || 0);
    }

    return [
      s.opNumber,
      formatDate(s.invoiceDate),
      s.customerRif,
      s.customerName.slice(0, 32),
      (s.documentType === '03' ? 'NC ' : s.documentType === '02' ? 'ND ' : '') + s.invoiceNumber + (s.affectedInvoiceNumber ? ' / FAC ' + s.affectedInvoiceNumber : ''),
      s.documentType === '03' ? 'NOTA CRÉDITO' : s.documentType === '02' ? 'NOTA DÉBITO' : 'FACTURA',
      s.controlNumber,
      formatNumberVe(sign * s.totalAmountBs),
      formatUsdForDate(sign * (s.totalAmountUsd || 0), s.invoiceDate),
      s.exemptAmountBs > 0 ? formatNumberVe(sign * s.exemptAmountBs) : '-',
      formatNumberVe(sign * s.taxableBaseBs),
      `${s.taxRate}%`,
      formatNumberVe(sign * s.vatAmountBs),
      saleLuxuryTax > 0 ? formatNumberVe(sign * saleLuxuryTax) : '-',
      s.vatWithheldBs > 0 ? formatNumberVe(sign * s.vatWithheldBs) : '-',
      s.retentionVoucherNumber || '-',
      s.retentionVoucherDate ? formatDate(s.retentionVoucherDate) : '-',
      (s.igtfAmountBs || 0) > 0 ? formatNumberVe(sign * (s.igtfAmountBs || 0)) : '-',
      !saleUsdAllowed ? '-' : s.bcvRate > 0 ? formatNumberVe(s.bcvRate) : '—',
      included ? 'INCLUIDO' : unresolvedDates.has(s.invoiceDate) ? 'PENDIENTE' : s.isCancelled ? 'ANULADA' : 'FUENTE ALTERNATIVA'
    ];
  });

  // Los cierres Z se incorporan como renglones consolidados; no se simulan facturas ni RIF individuales.
  fiscalZEntries.forEach(entry => {
    const z = entry.fiscalZReport!;
    const base = z.taxableBase16Bs + z.taxableBase8Bs + z.taxableBase31Bs;
    const vat = z.vat16Bs + z.vat8Bs + z.vat31Bs;
    const included = selectedZIds.has(entry.id);
    if (included) {
      totalMonto += z.totalSalesBs;
      totalMontoUsd += entry.bcvRate > 0 ? z.totalSalesBs / entry.bcvRate : 0;
      totalExento += z.exemptSalesBs;
      totalBase += base;
      totalIva += vat;
      totalLuxuryTax += z.additionalLuxuryTaxBs || 0;
      totalIgtf += z.igtfBs;
    }
    tableBody.push([
      'Z-' + entry.entryNumber,
      formatDate(z.date),
      '—',
      'VENTAS CONSOLIDADAS · MÁQUINA FISCAL',
      'Z ' + z.zNumber + ' · FAC. ' + z.invoiceStart + '–' + z.invoiceEnd,
      'REPORTE Z',
      z.controlStart ? z.controlStart + '–' + z.controlEnd : '—',
      formatNumberVe(z.totalSalesBs),
      entry.bcvRate > 0 ? formatUsdForDate(z.totalSalesBs / entry.bcvRate, z.date) : allowsUsdForOperationDate(z.date) ? '—' : '-',
      z.exemptSalesBs > 0 ? formatNumberVe(z.exemptSalesBs) : '-',
      formatNumberVe(base),
      '16 / 8 / 31',
      formatNumberVe(vat),
      (z.additionalLuxuryTaxBs || 0) > 0 ? formatNumberVe(z.additionalLuxuryTaxBs) : '-',
      '-', '-', '-',
      z.igtfBs > 0 ? formatNumberVe(z.igtfBs) : '-',
      !allowsUsdForOperationDate(z.date) ? '-' : entry.bcvRate > 0 ? formatNumberVe(entry.bcvRate) : '—',
      included ? 'INCLUIDO' : unresolvedDates.has(z.date) ? 'PENDIENTE' : 'FUENTE ALTERNATIVA'
    ]);
  });



  // Totals row
  tableBody.push([
    { content: (hasSalesCorrectionNotes ? 'TOTALES AJUSTADOS' : 'TOTALES') + (fiscalZEntries.length ? ' · INCLUYE REPORTES Z:' : ' DEL PERÍODO:'), colSpan: 7, styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: formatNumberVe(totalMonto), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: hasUsdSales ? formatUsd(totalMontoUsd) : '-', styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: formatNumberVe(totalExento), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: formatNumberVe(totalBase), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [255, 255, 255] } },
    { content: '', styles: { fillColor: [15, 23, 42] } },
    { content: formatNumberVe(totalIva), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [52, 211, 153] } },
    { content: formatNumberVe(totalLuxuryTax), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [251, 191, 36] } },
    { content: formatNumberVe(totalRetenido), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [192, 132, 252] } },
    { content: '', styles: { fillColor: [15, 23, 42] } },
    { content: '', styles: { fillColor: [15, 23, 42] } },
    { content: formatNumberVe(totalIgtf), styles: { halign: 'right', fontStyle: 'bold', fillColor: [15, 23, 42], textColor: [125, 211, 252] } },
    { content: '', styles: { fillColor: [15, 23, 42] } },
    { content: '', styles: { fillColor: [15, 23, 42] } }
  ]);

  autoTable(doc, {
    startY,
    head: [[
      'Op.',
      'Fecha',
      'RIF Cliente',
      'Nombre o Razón Social',
      'N° Factura',
      'Tipo',
      'N° Control',
      'Total Ventas (Bs.)',
      'Total USD',
      'Exento (Bs.)',
      'Base Imp. (Bs.)',
      '% Alíc.',
      'IVA Débito (Bs.)',
      'Imp. Adicional 15%',
      'IVA Retenido (Bs.)',
      'Comprobante Ret.',
      'Fecha Ret.',
      'IGTF (Bs.)',
      'Tasa BCV',
      'Cómputo fiscal'
    ]],
    body: tableBody,
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 1.8, font: 'helvetica' },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 18, font: 'courier' },
      2: { cellWidth: 22, font: 'courier' },
      3: { cellWidth: 'auto' },
      4: { cellWidth: 18, font: 'courier' },
      5: { cellWidth: 16 },
      6: { cellWidth: 18, font: 'courier' },
      7: { cellWidth: 22, halign: 'right', font: 'courier', fontStyle: 'bold' },
      8: { cellWidth: 17, halign: 'right', font: 'courier' },
      9: { cellWidth: 17, halign: 'right', font: 'courier' },
      10: { cellWidth: 24, halign: 'right', font: 'courier' },
      11: { cellWidth: 12, halign: 'center' },
      12: { cellWidth: 25, halign: 'right', font: 'courier' },
      13: { cellWidth: 18, halign: 'right', font: 'courier' },
      14: { cellWidth: 20, halign: 'right', font: 'courier' },
      15: { cellWidth: 20, font: 'courier' },
      16: { cellWidth: 16, font: 'courier' },
      17: { cellWidth: 18, halign: 'right', font: 'courier' },
      18: { cellWidth: 14, halign: 'right', font: 'courier' },
      19: { cellWidth: 22, halign: 'center', fontStyle: 'bold' }
    },
    margin: { left: 14, right: 14, bottom: 20 }
  });

  const finalY = (doc as any).lastAutoTable.finalY || 100;
  addSignatureBlock(doc, finalY, company);
  addPdfFooter(doc);

  const cleanName = company.name.replace(/[^A-Za-z0-9]/g, '_').slice(0, 20);
  await downloadPdf(doc, `Libro_Ventas_${cleanName}_${todayLocalIso()}.pdf`);
}




/** Exportación del Estado de Resultados NIIF 18 (presentación, no asiento). */
export async function exportIfrs18StatementPdf(
  company: Company,
  reportDate: string,
  currency: 'BS' | 'USD',
  lines: Array<{ accountCode: string; label: string; amount: number; category: string }>,
  totals: Array<{ label: string; value: number }>,
  unmappedAccountCodes: string[],
  comparative?: {
    lines: Array<{ code: string; label: string; legacyAmount: number; ifrs18Amount: number; ifrs18Category: string; presentationDifference: number }>;
    legacyProfit: number; ifrs18Profit: number; totalPresentationDifference: number; blocked: boolean; blockers: string[];
  },
  mpmRows: Array<{reportingPeriodStart:string;reportingPeriodEnd:string;measureName:string;definition:string;calculationMethod:string;amount:number;reconciliation:{label:string;amount:number}[];taxEffect:number|null;nonControllingInterestsEffect:number|null;managementReason:string}> = []
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' });
  const currencyLabel = currency === 'USD' ? 'USD' : 'Bs.';
  const startY = await addPdfHeader(
    doc, company, 'Estado de Resultados · NIIF 18',
    'Presentación por categorías y subtotales requeridos',
    `Moneda: ${currencyLabel} • Fecha: ${reportDate}`
  );
  const categoryLabels: Record<string, string> = {
    OPERATING: 'Categoría operativa',
    INVESTING: 'Categoría de inversión',
    FINANCING: 'Categoría de financiación',
    INCOME_TAX: 'Impuesto a las ganancias',
    DISCONTINUED_OPERATIONS: 'Operaciones discontinuadas'
  };
  const categories = ['OPERATING','INVESTING','FINANCING','INCOME_TAX','DISCONTINUED_OPERATIONS'];
  const body: any[] = [];
  for (const category of categories) {
    const rows = lines.filter(line => line.category === category);
    for (const line of rows) body.push([line.accountCode, line.label, categoryLabels[category], formatNumberVe(line.amount)]);
    if (rows.length) body.push([{ content: `Subtotal · ${categoryLabels[category]}`, colSpan: 3, styles: { fontStyle: 'bold', fillColor: [241,245,249] } }, { content: formatNumberVe(rows.reduce((sum, line) => sum + line.amount, 0)), styles: { fontStyle: 'bold', halign: 'right', fillColor: [241,245,249] } }]);
  }
  autoTable(doc, {
    startY,
    head: [['Código','Cuenta / rubro','Categoría NIIF 18',`Importe (${currencyLabel})`]],
    body,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [15,23,42], textColor: [255,255,255], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 22, font: 'courier' }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 48 }, 3: { cellWidth: 32, halign: 'right', font: 'courier' } },
    margin: { left: 14, right: 14, bottom: 20 }
  });
  let y = ((doc as any).lastAutoTable.finalY || startY) + 7;
  doc.setFont('helvetica','bold'); doc.setFontSize(10); doc.text('SUBTOTALES Y RESULTADO',14,y); y += 3;
  autoTable(doc, {
    startY: y,
    body: totals.map(row => [row.label, formatNumberVe(row.value)]),
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 2 },
    columnStyles: { 0: { cellWidth: 'auto', fontStyle: 'bold' }, 1: { cellWidth: 42, halign: 'right', font: 'courier' } },
    margin: { left: 14, right: 14, bottom: 20 }
  });
  if (unmappedAccountCodes.length) {
    const nextY = ((doc as any).lastAutoTable.finalY || y) + 6;
    doc.setTextColor(180, 60, 20); doc.setFont('helvetica','bold'); doc.setFontSize(9);
    doc.text('INFORME INCOMPLETO · Cuentas sin clasificación:',14,nextY);
    doc.setFont('helvetica','normal');
    const wrapped = doc.splitTextToSize(unmappedAccountCodes.join(', '), doc.internal.pageSize.getWidth() - 28);
    doc.text(wrapped,14,nextY + 5);
    doc.setTextColor(0,0,0);
  }
  if (comparative) {
    doc.addPage();
    const compareY = await addPdfHeader(doc,company,'Comparativo 2026 · NIIF 18','Conciliación de presentación contra el resultado histórico','Moneda: '+currencyLabel);
    if (comparative.blocked) {
      doc.setTextColor(180,60,20); doc.setFontSize(9);
      doc.text('Comparativo con clasificación pendiente: '+comparative.blockers.join(' · '),14,compareY);
      doc.setTextColor(0,0,0);
    }
    autoTable(doc, {
      startY: comparative.blocked ? compareY + 5 : compareY,
      head: [['Cuenta','Categoría NIIF 18','Histórico 2026','Presentación NIIF 18','Diferencia']],
      body: comparative.lines.map(row => [row.code+' · '+row.label,categoryLabels[row.ifrs18Category] || row.ifrs18Category,formatNumberVe(row.legacyAmount),formatNumberVe(row.ifrs18Amount),formatNumberVe(row.presentationDifference)]),
      foot: [['Resultado del período','—',formatNumberVe(comparative.legacyProfit),formatNumberVe(comparative.ifrs18Profit),formatNumberVe(comparative.totalPresentationDifference)]],
      theme: 'grid', styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [15,23,42], textColor: [255,255,255], fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 'auto' }, 1: { cellWidth: 38 }, 2: { cellWidth: 30, halign: 'right' }, 3: { cellWidth: 35, halign: 'right' }, 4: { cellWidth: 25, halign: 'right' } },
      margin: { left: 14, right: 14, bottom: 20 }
    });
  }
  if (mpmRows.length) {
    doc.addPage();
    const mpmY = await addPdfHeader(doc,company,'Revelación de MPM · NIIF 18','Medidas del rendimiento definidas por la gerencia','Periodo de reporte: '+reportDate);
    const mpmBody:any[]=[];
    for (const m of mpmRows) {
      mpmBody.push([{content:m.measureName,styles:{fontStyle:'bold'}},{content:m.definition},{content:formatNumberVe(m.amount),styles:{halign:'right'}}]);
      mpmBody.push([{content:'Método de cálculo: '+m.calculationMethod,colSpan:3}]);
      mpmBody.push([{content:'Conciliación',styles:{fontStyle:'bold'}},{content:m.reconciliation.map(x=>x.label+': '+formatNumberVe(x.amount)).join('\n')},{content:'Efecto fiscal: '+(m.taxEffect==null?'—':formatNumberVe(m.taxEffect))+'\nEfecto NCI: '+(m.nonControllingInterestsEffect==null?'—':formatNumberVe(m.nonControllingInterestsEffect))}]);
      mpmBody.push([{content:'Uso por gerencia: '+m.managementReason,colSpan:3}]);
    }
    autoTable(doc,{startY:mpmY,head:[['Medida','Definición / conciliación','Importe']],body:mpmBody,theme:'grid',styles:{fontSize:8,cellPadding:3},headStyles:{fillColor:[15,23,42],textColor:[255,255,255],fontStyle:'bold'},columnStyles:{0:{cellWidth:40},1:{cellWidth:'auto'},2:{cellWidth:35,halign:'right'}},margin:{left:14,right:14,bottom:20}});
    let noteY = ((doc as any).lastAutoTable.finalY || mpmY) + 7;\n    const note = 'Las MPM incluidas son registros capturados por el Contador. Su inclusión no certifica por sí sola que cumplan todos los requisitos normativos.';\n    const noteLines = doc.splitTextToSize(note, doc.internal.pageSize.getWidth() - 28);\n    if (noteY + noteLines.length * 4 > doc.internal.pageSize.getHeight() - 15) { doc.addPage(); noteY = 25; }\n    doc.setFontSize(8); doc.text(noteLines, 14, noteY);
  }
  addPdfFooter(doc);
  const cleanName = company.name.replace(/[^A-Za-z0-9]/g, '_').slice(0, 20);
  await downloadPdf(doc, `Estado_Resultados_NIIF18_${cleanName}_${reportDate}.pdf`);
}
