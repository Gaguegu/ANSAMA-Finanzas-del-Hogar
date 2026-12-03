import * as pdfjsLib from 'pdfjs-dist';
import {
  ParsedStatementRow,
  ParseResult,
  StatementColumnMapping,
  guessCategory,
  parseDateString,
  parseAmountNumber
} from './statementParser';
import { BankAccount, Transaction, TransactionCategory } from '../types';

// Configurar worker de pdfjs desde CDN oficial coincidente con la versión instalada
if (typeof window !== 'undefined') {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
  } catch (e) {
    console.warn('No se pudo inicializar worker externo de PDF.js:', e);
  }
}

interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PdfLine {
  y: number;
  items: PdfTextItem[];
  fullText: string;
}

const norm = (s: any): string =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

/**
 * Extrae todas las líneas de texto estructuradas ordenadas por coordenada Y descendente y X ascendente
 */
async function extractLinesFromPdf(fileData: ArrayBuffer): Promise<{
  linesByPage: PdfLine[][];
  allLines: PdfLine[];
  fullDocText: string;
}> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(fileData),
    useSystemFonts: true,
  });

  const pdfDoc = await loadingTask.promise;
  const linesByPage: PdfLine[][] = [];
  const allLines: PdfLine[] = [];
  let fullDocText = '';

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const rawItems: PdfTextItem[] = [];

    for (const item of textContent.items) {
      if ('str' in item && item.str.trim() !== '') {
        const transform = item.transform;
        rawItems.push({
          str: item.str,
          x: transform[4],
          y: transform[5],
          width: item.width || 0,
          height: item.height || 0
        });
      }
    }

    // Agrupar items por línea vertical (Y similar con tolerancia de ~3.5px)
    // En PDF el eje Y va desde abajo hacia arriba (Y mayor = más arriba en la página)
    rawItems.sort((a, b) => b.y - a.y || a.x - b.x);

    const pageLines: PdfLine[] = [];
    let currentLine: PdfTextItem[] = [];
    let currentY: number | null = null;

    for (const item of rawItems) {
      if (currentY === null) {
        currentY = item.y;
        currentLine.push(item);
      } else if (Math.abs(item.y - currentY) <= 3.8) {
        currentLine.push(item);
      } else {
        // Guardar línea anterior ordenada de izquierda a derecha (X)
        currentLine.sort((a, b) => a.x - b.x);
        const fullText = currentLine.map(it => it.str).join(' ').trim();
        if (fullText) {
          pageLines.push({ y: currentY, items: [...currentLine], fullText });
        }
        currentY = item.y;
        currentLine = [item];
      }
    }

    if (currentLine.length > 0 && currentY !== null) {
      currentLine.sort((a, b) => a.x - b.x);
      const fullText = currentLine.map(it => it.str).join(' ').trim();
      if (fullText) {
        pageLines.push({ y: currentY, items: [...currentLine], fullText });
      }
    }

    linesByPage.push(pageLines);
    for (const line of pageLines) {
      allLines.push(line);
      fullDocText += line.fullText + '\n';
    }
  }

  return { linesByPage, allLines, fullDocText };
}

// Extrae con máxima precisión la fecha de una línea de PDF o combinada con la siguiente línea
function extractDateFromPdfLine(
  line: PdfLine,
  nextLine?: PdfLine
): { date: string; hasYearOnNextLine: boolean } | null {
  const words = line.fullText.trim().split(/\s+/);
  if (words.length === 0) return null;

  // Si la línea empieza solo por un año aislado de 4 dígitos ("2026", "2025") sin día ni mes,
  // NO puede ser el inicio de una transacción.
  if (/^\d{4}$/.test(words[0])) {
    const isFullYmd = parseDateString(`${words[0]} ${words[1] || ''} ${words[2] || ''}`);
    if (!isFullYmd) {
      return null;
    }
  }

  // 1. Probar combinaciones de 1, 2 o 3 items al inicio de la línea
  for (let j = 0; j < Math.min(line.items.length, 4); j++) {
    const d1 = parseDateString(line.items[j].str);
    if (d1) return { date: d1, hasYearOnNextLine: false };
    if (j + 1 < line.items.length) {
      const d2 = parseDateString(`${line.items[j].str} ${line.items[j + 1].str}`);
      if (d2) return { date: d2, hasYearOnNextLine: false };
    }
    if (j + 2 < line.items.length) {
      const d3 = parseDateString(`${line.items[j].str} ${line.items[j + 1].str} ${line.items[j + 2].str}`);
      if (d3) return { date: d3, hasYearOnNextLine: false };
    }
  }

  // 2. Probar sobre los primeros tokens del texto completo de la línea
  if (words.length >= 3) {
    const d = parseDateString(`${words[0]} ${words[1]} ${words[2]}`);
    if (d) return { date: d, hasYearOnNextLine: false };
  }
  if (words.length >= 2) {
    const d = parseDateString(`${words[0]} ${words[1]}`);
    if (d) return { date: d, hasYearOnNextLine: false };
  }
  if (words.length >= 1) {
    const d = parseDateString(words[0]);
    if (d) return { date: d, hasYearOnNextLine: false };
  }

  // 3. Probar si la fecha está dividida: día y mes en esta línea y año en la siguiente línea
  // (caso típico de Trade Republic: "19 mar" en una línea y "2026" en la siguiente)
  if (nextLine) {
    const nextWords = nextLine.fullText.trim().split(/\s+/);
    const nextFirst = nextWords[0] || '';
    if (/^\d{4}$/.test(nextFirst)) {
      if (words.length >= 2) {
        const d = parseDateString(`${words[0]} ${words[1]} ${nextFirst}`);
        if (d) return { date: d, hasYearOnNextLine: true };
      }
      if (words.length >= 1) {
        const d = parseDateString(`${words[0]} ${nextFirst}`);
        if (d) return { date: d, hasYearOnNextLine: true };
      }
      if (line.items.length >= 2) {
        const d = parseDateString(`${line.items[0].str} ${line.items[1].str} ${nextFirst}`);
        if (d) return { date: d, hasYearOnNextLine: true };
      }
      if (line.items.length >= 1) {
        const d = parseDateString(`${line.items[0].str} ${nextFirst}`);
        if (d) return { date: d, hasYearOnNextLine: true };
      }
    }
  }

  return null;
}

/**
 * Parser especializado para PDFs de bancos (Trade Republic, BBVA, Santander, CaixaBank, ING, etc.)
 */
export async function parsePdfStatementFile(
  fileData: ArrayBuffer,
  fileName: string,
  categories: TransactionCategory[],
  existingAccounts: BankAccount[] = [],
  existingTransactions: Transaction[] = []
): Promise<ParseResult> {
  const { allLines, fullDocText } = await extractLinesFromPdf(fileData);

  if (allLines.length === 0) {
    throw new Error('No se pudo extraer texto del archivo PDF. Puede que sea un PDF escaneado como imagen.');
  }

  // 1. Detectar IBAN o Banco para sugerir cuenta
  let suggestedAccountId: string | undefined;
  const ibanMatch = fullDocText.match(/([A-Z]{2}[0-9]{2}[A-Z0-9]{10,30})/i);
  if (ibanMatch && existingAccounts.length > 0) {
    const rawIban = ibanMatch[1].replace(/\s+/g, '').toUpperCase();
    const last4 = rawIban.slice(-4);
    const foundAcc = existingAccounts.find(a => {
      const aIban = (a.iban || '').replace(/\s+/g, '').toUpperCase();
      return (aIban && aIban.includes(rawIban)) || (aIban && aIban.endsWith(last4));
    });
    if (foundAcc) {
      suggestedAccountId = foundAcc.id;
    }
  }

  if (!suggestedAccountId && existingAccounts.length > 0) {
    const normFull = norm(fullDocText);
    for (const acc of existingAccounts) {
      const aName = norm(acc.accountName);
      const aBank = norm(acc.bankName);
      if ((aName && normFull.includes(aName)) || (aBank && normFull.includes(aBank))) {
        suggestedAccountId = acc.id;
        break;
      }
      if (normFull.includes('trade republic') && (aName.includes('trade') || aBank.includes('trade'))) {
        suggestedAccountId = acc.id;
        break;
      }
    }
  }

  // 2. Extraer Saldo Final o de Cierre explícito del extracto (Trade Republic, BBVA, Santander, etc.)
  let detectedStatementBalance: number | undefined;
  let detectedStatementBalanceDate: string | undefined;

  // A. Búsqueda específica en "RESUMEN DEL BALANCE" (Trade Republic / brokers)
  for (let i = 0; i < allLines.length; i++) {
    const lineNorm = norm(allLines[i].fullText);
    if (
      lineNorm.includes('resumen del balance') ||
      lineNorm.includes('balance summary') ||
      lineNorm.includes('saldenubersicht') ||
      lineNorm.includes('cuentas colectivas') ||
      lineNorm.includes('cuentas fiduciarias') ||
      lineNorm.includes('omnibus trust')
    ) {
      // Buscar en las siguientes líneas la fecha ("a 31 mar 2025") y el saldo del banco custodio (Citibank, Deutsche Bank, Efectivo, etc.)
      for (let k = i; k < Math.min(allLines.length, i + 15); k++) {
        const subLine = allLines[k];
        const subLineNorm = norm(subLine.fullText);

        // Fecha del balance (ej: "a 31 mar 2025", "31/03/2025", "31.03.2025")
        if (!detectedStatementBalanceDate) {
          const dMatch = subLine.fullText.match(/\b(\d{1,2}\s+(?:de\s+)?[a-z]{3,10}(?:\s+de)?\s+\d{4})\b/i) ||
                         subLine.fullText.match(/\b(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\b/);
          if (dMatch) {
            const parsedD = parseDateString(dMatch[1]);
            if (parsedD) detectedStatementBalanceDate = parsedD;
          }
        }

        // Importe del saldo de la cuenta de efectivo (ej: "Citibank 15.420,50 €", "Efectivo 15.420,50 €")
        // Extraer si es una línea de entidad bancaria custodia, fiduciaria, o saldo total de efectivo
        const isCustodianLine =
          subLineNorm.includes('citibank') ||
          subLineNorm.includes('deutsche') ||
          subLineNorm.includes('j.p. morgan') ||
          subLineNorm.includes('jp morgan') ||
          subLineNorm.includes('solaris') ||
          subLineNorm.includes('cuentas colectivas') ||
          subLineNorm.includes('cuentas fiduciarias') ||
          subLineNorm.includes('omnibus') ||
          subLineNorm.includes('efectivo') ||
          subLineNorm.includes('saldo total') ||
          subLineNorm.includes('total efectivo');

        if (isCustodianLine) {
          for (let j = subLine.items.length - 1; j >= 0; j--) {
            const val = parseAmountNumber(subLine.items[j].str);
            if (val !== null && val > 0 && Math.abs(val) < 100000000) {
              detectedStatementBalance = val;
              break;
            }
          }
        }
        if (detectedStatementBalance !== undefined && detectedStatementBalanceDate) break;
      }
      if (detectedStatementBalance !== undefined) break;
    }
  }

  // B. Búsqueda genérica estándar ("Saldo final", "Saldo de cierre", etc.)
  if (detectedStatementBalance === undefined) {
    for (const line of allLines) {
      const lineNorm = norm(line.fullText);
      if (
        lineNorm.includes('saldo final') ||
        lineNorm.includes('saldo al cierre') ||
        lineNorm.includes('saldo de cierre') ||
        lineNorm.includes('closing balance') ||
        lineNorm.includes('end balance') ||
        lineNorm.includes('kontostand am ende') ||
        lineNorm.includes('saldo disponible al') ||
        lineNorm.includes('saldo a fecha') ||
        lineNorm.includes('saldo actual')
      ) {
        // Buscar el importe en los items de esta línea
        for (let i = line.items.length - 1; i >= 0; i--) {
          const val = parseAmountNumber(line.items[i].str);
          if (val !== null && Math.abs(val) < 100000000) {
            detectedStatementBalance = val;
            break;
          }
        }
        // Buscar posible fecha en la misma línea
        for (const item of line.items) {
          const d = parseDateString(item.str);
          if (d) {
            detectedStatementBalanceDate = d;
            break;
          }
        }
        if (detectedStatementBalance !== undefined) break;
      }
    }
  }

  // 3. Detectar cabecera de la tabla de movimientos
  // Trade Republic: Fecha | Tipo | Descripción | Entrada | Salida | Saldo
  // Otros bancos: Fecha | Concepto | Cargo | Abono | Saldo  O  Fecha | Concepto | Importe | Saldo
  let headerLineIndex = -1;
  let isTradeRepublic = norm(fullDocText).includes('trade republic');
  let hasSeparateInOut = false;
  let inflowColX: number | null = null;
  let outflowColX: number | null = null;
  let saldoColX: number | null = null;

  for (let i = 0; i < allLines.length; i++) {
    const textNorm = norm(allLines[i].fullText);
    const hasDateKw = textNorm.includes('fecha') || textNorm.includes('date') || textNorm.includes('datum');
    const hasTypeOrDesc = textNorm.includes('tipo') || textNorm.includes('concepto') || textNorm.includes('descripcion') || textNorm.includes('description');
    const hasAmountKw = textNorm.includes('importe') || textNorm.includes('entrada') || textNorm.includes('salida') || textNorm.includes('cargo') || textNorm.includes('abono') || textNorm.includes('saldo');

    if (hasDateKw && (hasTypeOrDesc || hasAmountKw)) {
      headerLineIndex = i;
      const headerLine = allLines[i];
      for (const item of headerLine.items) {
        const itemNorm = norm(item.str);
        if (itemNorm.includes('entrada') || itemNorm.includes('abono') || itemNorm.includes('inflow') || itemNorm.includes('eingang')) {
          inflowColX = item.x;
          hasSeparateInOut = true;
        } else if (itemNorm.includes('salida') || itemNorm.includes('cargo') || itemNorm.includes('outflow') || itemNorm.includes('ausgang')) {
          outflowColX = item.x;
          hasSeparateInOut = true;
        } else if (itemNorm.includes('saldo') || itemNorm.includes('balance') || itemNorm.includes('kontostand')) {
          saldoColX = item.x;
        }
      }
      if (
        (textNorm.includes('entrada') && textNorm.includes('salida')) ||
        (textNorm.includes('cargo') && textNorm.includes('abono')) ||
        (textNorm.includes('inflow') && textNorm.includes('outflow'))
      ) {
        hasSeparateInOut = true;
      }
      break;
    }
  }

  // Columnas base simuladas para la vista previa y mapping
  const headers = hasSeparateInOut
    ? ['Fecha', 'Tipo', 'Descripción', 'Entradas (+)', 'Salidas (-)', 'Saldo']
    : ['Fecha', 'Concepto', 'Importe', 'Saldo'];

  const suggestedMapping: StatementColumnMapping = hasSeparateInOut
    ? {
        dateCol: 'Fecha',
        titleCol: 'Descripción',
        incomeCol: 'Entradas (+)',
        expenseCol: 'Salidas (-)',
        balanceCol: 'Saldo'
      }
    : {
        dateCol: 'Fecha',
        titleCol: 'Concepto',
        amountCol: 'Importe',
        balanceCol: 'Saldo'
      };

  // 4. Extraer filas de transacciones agrupando bloques multilínea
  const rows: ParsedStatementRow[] = [];
  const rawPreviewRows: any[][] = [];
  const startLine = headerLineIndex >= 0 ? headerLineIndex + 1 : 0;

  let i = startLine;
  while (i < allLines.length) {
    const line = allLines[i];
    const lineNorm = norm(line.fullText);

    // Omitir líneas de metadatos o resúmenes de página y notas legales al pie
    if (
      lineNorm.includes('trade republic bank') ||
      lineNorm.includes('sucursal en espana') ||
      lineNorm.includes('creado en ') ||
      lineNorm.includes('pagina ') ||
      lineNorm.includes('directores generales') ||
      lineNorm.includes('domicilio social') ||
      lineNorm.includes('nif-iva') ||
      lineNorm.includes('nif:') ||
      lineNorm.includes('registrada en') ||
      lineNorm.includes('saldo inicial') ||
      lineNorm.includes('saldo final') ||
      lineNorm.includes('total cargos') ||
      lineNorm.includes('total abonos') ||
      lineNorm.includes('iban:') ||
      lineNorm.includes('resumen del balance') ||
      lineNorm.includes('notas sobre el extracto') ||
      lineNorm.includes('cuentas colectivas') ||
      lineNorm.includes('cuenta fiduciaria') ||
      lineNorm.includes('cuentas fiduciarias') ||
      lineNorm.includes('fondo de garantia') ||
      lineNorm.includes('garantia de depositos') ||
      lineNorm.includes('citibank') ||
      lineNorm.includes('deutsche bank') ||
      lineNorm.includes('j.p. morgan') ||
      lineNorm.includes('jp morgan') ||
      lineNorm.includes('solaris') ||
      (lineNorm.includes('fecha') && (lineNorm.includes('tipo') || lineNorm.includes('descripcion') || lineNorm.includes('balance')))
    ) {
      if (
        lineNorm.includes('notas sobre el extracto') ||
        lineNorm.includes('cuentas colectivas') ||
        lineNorm.includes('fondo de garantia')
      ) {
        // Las notas explicativas de Trade Republic marcan el final de la tabla de movimientos
        break;
      }
      i++;
      continue;
    }

    // Comprobar si la línea i inicia una transacción con fecha
    const dateInfo = extractDateFromPdfLine(line, i + 1 < allLines.length ? allLines[i + 1] : undefined);
    if (!dateInfo) {
      i++;
      continue;
    }

    const parsedDate = dateInfo.date;
    const hasYearOnNextLine = dateInfo.hasYearOnNextLine;

    // Acumular todas las líneas que forman parte de esta misma transacción
    // (en extractos como Trade Republic, un movimiento puede ocupar 2 o 3 líneas físicas)
    const blockLines: PdfLine[] = [line];
    let nextIdx = i + 1;

    // Si el año de la fecha está en la siguiente línea, agregarla de inmediato al bloque
    if (hasYearOnNextLine && nextIdx < allLines.length) {
      blockLines.push(allLines[nextIdx]);
      nextIdx++;
    }

    while (nextIdx < allLines.length) {
      const candLine = allLines[nextIdx];
      const candNorm = norm(candLine.fullText);

      // Si encontramos separadores de sección o página, termina el bloque
      if (
        candNorm.includes('trade republic bank') ||
        candNorm.includes('sucursal en espana') ||
        candNorm.includes('creado en ') ||
        candNorm.includes('pagina ') ||
        candNorm.includes('saldo final') ||
        candNorm.includes('saldo inicial') ||
        candNorm.includes('resumen del balance') ||
        candNorm.includes('cuentas colectivas') ||
        candNorm.includes('cuenta fiduciaria') ||
        candNorm.includes('cuentas fiduciarias') ||
        candNorm.includes('notas sobre el extracto') ||
        candNorm.includes('fondo de garantia') ||
        candNorm.includes('garantia de depositos') ||
        candNorm.includes('citibank') ||
        (candNorm.includes('fecha') && (candNorm.includes('tipo') || candNorm.includes('descripcion') || candNorm.includes('balance')))
      ) {
        break;
      }

      // Comprobar si candLine es el inicio de una NUEVA transacción
      const nextCand = nextIdx + 1 < allLines.length ? allLines[nextIdx + 1] : undefined;
      const isNewTx = extractDateFromPdfLine(candLine, nextCand) !== null;
      if (isNewTx) {
        break;
      }

      blockLines.push(candLine);
      nextIdx++;

      // Máximo 4 líneas por movimiento para evitar desbordes accidentales
      if (blockLines.length >= 4) break;
    }

    const currentBlockIndex = i;
    i = nextIdx;

    // Recopilar todos los ítems de texto de las líneas del bloque
    const allBlockItems: PdfTextItem[] = [];
    for (const bLine of blockLines) {
      allBlockItems.push(...bLine.items);
    }

    const dateYear = parsedDate.slice(0, 4);

    // Identificar si el bloque de ítems contiene importes monetarios con divisa (€, EUR, $)
    const blockHasCurrency = allBlockItems.some(item => /[€$]|EUR\b/i.test(item.str));

    // Identificar cantidades o números que pertenecen a la descripción (ej: "quantity: 185", "ISIN ...")
    // y extraer los candidatos numéricos de importe y saldo
    const numericItems: Array<{ val: number; str: string; x: number; originalItem: PdfTextItem }> = [];

    for (let k = 0; k < allBlockItems.length; k++) {
      const it = allBlockItems[k];
      const sTrim = it.str.trim();

      // Excluir año de 4 dígitos (ej: 2025, 2026, 2024)
      if (/^\d{4}$/.test(sTrim)) continue;

      // Excluir si es parte de la fecha inicial (ej: "28", "mar")
      if (k === 0 && parseDateString(sTrim) !== null) continue;

      const hasCurrency = sTrim.includes('€') || sTrim.includes('EUR') || sTrim.includes('eur') || sTrim.includes('$');

      // Si el bloque contiene importes con divisa (€), y este número NO tiene divisa ni decimales (ej: "185", "2475", "545"):
      // Es una cantidad de títulos/acciones o ID numérico, NUNCA un importe monetario
      if (blockHasCurrency && !hasCurrency && !sTrim.includes(',') && !sTrim.includes('.')) {
        continue;
      }

      // Excluir cantidades asociadas a "quantity:", "cantidad:", etc.
      // IMPORTANTE: Un importe con símbolo de divisa (€, EUR, $) NUNCA es una cantidad de títulos
      if (!hasCurrency) {
        let isQuantity = false;
        if (/quantity|cantidad|titulos|shares|stk\b/i.test(sTrim)) {
          isQuantity = true;
        } else {
          for (let p = Math.max(0, k - 3); p < k; p++) {
            const pStr = norm(allBlockItems[p].str);
            if (pStr.includes('quantity') || pStr.includes('cantidad') || pStr.includes('stk') || pStr.includes('titulos') || pStr.includes('shares')) {
              isQuantity = true;
              break;
            }
          }
        }
        if (isQuantity) continue;
      }

      const num = parseAmountNumber(sTrim);
      if (num !== null) {
        // En extractos con divisas (Trade Republic, bancos españoles), los importes suelen llevar '€'
        // o situarse a la derecha (x > 300) o tener decimales (con coma o punto)
        const hasCurrencyOrDecimals = sTrim.includes('€') || sTrim.includes('EUR') || sTrim.includes(',') || sTrim.includes('.');
        const isRightColumn = it.x > 300;

        if (hasCurrencyOrDecimals || isRightColumn) {
          numericItems.push({ val: num, str: sTrim, x: it.x, originalItem: it });
        }
      }
    }

    if (numericItems.length === 0) continue;

    let transactionAmount = 0;
    let transactionType: 'income' | 'expense' = 'expense';
    let balanceAfter: number | undefined;

    // Detectar texto de descripción: todos los ítems que no son la fecha ni los números de importe/saldo
    const numericItemSet = new Set(numericItems.map(n => n.originalItem));
    const textTokens: string[] = [];

    for (const it of allBlockItems) {
      const s = it.str.trim();
      if (!s) continue;
      if (s === dateYear) continue;
      if (numericItemSet.has(it)) continue;

      // Si el texto contiene la fecha pero también texto descriptivo (ej: "01 oct 2026 Interés Interest payment"):
      // NO descartar todo el token; extraer la fecha y conservar la descripción
      let cleanText = s;
      if (parseDateString(cleanText) !== null) {
        cleanText = cleanText
          .replace(/\b\d{1,2}[-/\s][a-z]{3,10}[-/\s]\d{2,4}\b/gi, '')
          .replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g, '')
          .replace(/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, '')
          .trim();
        if (!cleanText) continue;
      }
      textTokens.push(cleanText);
    }

    const titleText = textTokens.join(' ').trim() || 'Movimiento bancario';

    // Reglas semánticas por Tipo de operación bancaria (Trade Republic / Bancos habituales)
    // Combinamos el título extraído y todo el texto del bloque para máxima fiabilidad
    const rawBlockText = allBlockItems.map(b => b.str).join(' ');
    const titleNorm = norm(`${titleText} ${rawBlockText}`);

    // Omitir absolutamente si es una nota legal, fiduciaria o de cuentas colectivas
    if (
      titleNorm.includes('cuentas colectivas') ||
      titleNorm.includes('cuenta fiduciaria') ||
      titleNorm.includes('cuentas fiduciarias') ||
      titleNorm.includes('notas sobre el extracto') ||
      titleNorm.includes('fondo de garantia') ||
      titleNorm.includes('garantia de depositos') ||
      titleNorm.includes('citibank') ||
      titleNorm.includes('deutsche bank') ||
      titleNorm.includes('j.p. morgan') ||
      titleNorm.includes('jp morgan') ||
      titleNorm.includes('solaris') ||
      titleNorm.includes('resumen del balance')
    ) {
      continue;
    }

    const isExplicitIncome =
      titleNorm.includes('venta') || // Venta de acciones / ETF siempre es un ingreso de efectivo
      titleNorm.includes('sell') ||
      titleNorm.includes('verkauf') ||
      titleNorm.includes('rentabilidad') ||
      titleNorm.includes('dividend') ||
      titleNorm.includes('dividendo') ||
      titleNorm.includes('interes') ||
      titleNorm.includes('interest') ||
      titleNorm.includes('zinsen') ||
      titleNorm.includes('saveback') ||
      titleNorm.includes('abono') ||
      titleNorm.includes('ingreso') ||
      titleNorm.includes('deposito') ||
      titleNorm.includes('deposit') ||
      titleNorm.includes('rendimiento') ||
      titleNorm.includes('cashback') ||
      titleNorm.includes('recompensa') ||
      titleNorm.includes('premio') ||
      titleNorm.includes('distribucion') ||
      titleNorm.includes('einlage') ||
      titleNorm.includes('gutschrift') ||
      titleNorm.includes('pay-in') ||
      titleNorm.includes('pay in') ||
      titleNorm.includes('bonificacion') ||
      titleNorm.includes('bonificación') ||
      titleNorm.includes('abono intereses') ||
      titleNorm.includes('abono de intereses') ||
      titleNorm.includes('transferencia recibida') ||
      titleNorm.includes('transferencia de ') ||
      titleNorm.includes('traspaso entrante') ||
      titleNorm.includes('traspaso desde') ||
      titleNorm.includes('bizum recibido');

    const isIncomingContext =
      titleNorm.includes('a tu favor') ||
      titleNorm.includes('a mi favor') ||
      titleNorm.includes('recibid') ||
      titleNorm.includes('ingreso') ||
      titleNorm.includes('abono') ||
      titleNorm.includes('interes') ||
      titleNorm.includes('sanchez') ||
      titleNorm.includes('andres');

    const isExplicitExpense =
      titleNorm.includes('compra') || // Compra de acciones / ETF saca efectivo
      titleNorm.includes('buy') ||
      titleNorm.includes('kauf') ||
      titleNorm.includes('orden de compra') ||
      titleNorm.includes('cargo') ||
      titleNorm.includes('retirada') ||
      titleNorm.includes('withdrawal') ||
      titleNorm.includes('auszahlung') ||
      titleNorm.includes('pago') ||
      titleNorm.includes('payment') ||
      titleNorm.includes('tarjeta') ||
      titleNorm.includes('card') ||
      titleNorm.includes('round up') ||
      titleNorm.includes('roundup') ||
      titleNorm.includes('comision') ||
      titleNorm.includes('fee') ||
      titleNorm.includes('gebühr') ||
      titleNorm.includes('custodia') ||
      titleNorm.includes('custody') ||
      titleNorm.includes('impuesto') ||
      titleNorm.includes('tax') ||
      titleNorm.includes('retencion') ||
      titleNorm.includes('steuer') ||
      titleNorm.includes('transferencia enviada') ||
      titleNorm.includes('transferencia emitida') ||
      titleNorm.includes('transferencia realizada') ||
      titleNorm.includes('transferencia ordenada') ||
      (!isIncomingContext && (titleNorm.includes('a favor de') || titleNorm.includes('a favor'))) ||
      titleNorm.includes('transferencia a ') ||
      titleNorm.includes('transf. a') ||
      titleNorm.includes('transferencia inmediata a') ||
      titleNorm.includes('transf. inmediata') ||
      titleNorm.includes('traspaso hacia') ||
      titleNorm.includes('traspaso a ') ||
      titleNorm.includes('traspaso enviado') ||
      titleNorm.includes('traspaso emitido') ||
      titleNorm.includes('envio bizum') ||
      titleNorm.includes('bizum enviado');

    if (numericItems.length >= 2) {
      // Habitualmente: Penúltimo = Importe de operación, Último = Saldo posterior
      const amountCandidate = numericItems[numericItems.length - 2];
      const balanceCandidate = numericItems[numericItems.length - 1];

      transactionAmount = Math.abs(amountCandidate.val);
      balanceAfter = balanceCandidate.val;

      const amtTrim = amountCandidate.str.trim();
      const hasExplicitPlus = amtTrim.startsWith('+') || (amtTrim.includes('+') && !amtTrim.includes('-'));
      const hasExplicitMinus = amtTrim.startsWith('-') || amountCandidate.val < 0;

      // 1. Prioridad a signo explícito en el importe del extracto (+ / -) salvo retenciones fiscales
      if (titleNorm.includes('retencion')) {
        transactionType = 'expense';
      } else if (hasExplicitPlus && !hasExplicitMinus) {
        transactionType = 'income';
      } else if (hasExplicitMinus && !hasExplicitPlus) {
        transactionType = 'expense';
      } else if (isExplicitIncome && !isExplicitExpense) {
        transactionType = 'income';
      } else if (isExplicitExpense && !isExplicitIncome) {
        transactionType = 'expense';
      } else {
        // 2. Probar por posición de columna X (si detectamos Entrada / Salida en cabecera)
        let resolvedByColumn = false;
        if (inflowColX !== null && outflowColX !== null) {
          const distIn = Math.abs(amountCandidate.x - inflowColX);
          const distOut = Math.abs(amountCandidate.x - outflowColX);
          if (distIn < distOut) {
            transactionType = 'income';
            resolvedByColumn = true;
          } else if (distOut < distIn) {
            transactionType = 'expense';
            resolvedByColumn = true;
          }
        }

        if (!resolvedByColumn) {
          transactionType = 'expense';
        }
      }
    } else {
      // Solo 1 número en la línea: es el importe
      const singleNum = numericItems[0];
      transactionAmount = Math.abs(singleNum.val);

      if (isExplicitIncome && !isExplicitExpense) {
        transactionType = 'income';
      } else if (isExplicitExpense && !isExplicitIncome) {
        transactionType = 'expense';
      } else if (singleNum.val < 0 || singleNum.str.includes('-')) {
        transactionType = 'expense';
      } else if (singleNum.str.includes('+')) {
        transactionType = 'income';
      } else {
        let resolvedByColumn = false;
        if (inflowColX !== null && outflowColX !== null) {
          const distIn = Math.abs(singleNum.x - inflowColX);
          const distOut = Math.abs(singleNum.x - outflowColX);
          if (distIn < distOut && distIn < 80) {
            transactionType = 'income';
            resolvedByColumn = true;
          } else if (distOut < distIn && distOut < 80) {
            transactionType = 'expense';
            resolvedByColumn = true;
          }
        }

        if (!resolvedByColumn) {
          transactionType = singleNum.val >= 0 ? 'income' : 'expense';
        }
      }
    }

    if (transactionAmount === 0 || Math.abs(transactionAmount) > 10000000) continue;

    const suggestedCategory = guessCategory(
      titleText,
      transactionType === 'income' ? transactionAmount : -transactionAmount,
      categories,
      existingAccounts,
      existingTransactions
    );

    const isDuplicate = existingTransactions.some(tx => {
      const sameDate = tx.date === parsedDate;
      const sameAmount = Math.abs(tx.amount - transactionAmount) < 0.01;
      const sameType = tx.type === transactionType;
      if (!sameDate || !sameAmount || !sameType) return false;

      const t1 = tx.title.toLowerCase().trim();
      const t2 = titleText.toLowerCase().trim();

      // Coincidencia exacta o parcial del concepto
      if (t1 === t2 || t1.includes(t2) || t2.includes(t1)) return true;

      // O si comparten palabras clave identificativas (ej: ISIN, ticker, nombre de empresa)
      const words1 = t1.split(/\s+/).filter(w => w.length > 3);
      const words2 = t2.split(/\s+/).filter(w => w.length > 3);
      const sharedWords = words1.filter(w => words2.includes(w));
      if (sharedWords.length > 0) return true;

      // Si coincide la misma cuenta bancaria con la misma fecha, importe y tipo
      if (suggestedAccountId && tx.accountId === suggestedAccountId) return true;

      return false;
    });

    const rowId = `pdf-row-${currentBlockIndex}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const newRow: ParsedStatementRow = {
      id: rowId,
      originalIndex: currentBlockIndex,
      date: parsedDate,
      title: titleText,
      amount: transactionAmount,
      type: transactionType,
      suggestedCategoryId: suggestedCategory,
      rawRow: {
        Fecha: parsedDate,
        Concepto: titleText,
        Importe: transactionAmount,
        Saldo: balanceAfter !== undefined ? balanceAfter : ''
      },
      selected: !isDuplicate,
      isDuplicate,
      balanceAfter
    };

    rows.push(newRow);

    if (rawPreviewRows.length < 5) {
      rawPreviewRows.push([
        parsedDate,
        titleText,
        transactionType === 'income' ? `+${transactionAmount}` : `-${transactionAmount}`,
        balanceAfter !== undefined ? `${balanceAfter}` : ''
      ]);
    }
  }

  // Verificación matemática de signo basada en el saldo continuo (balanceAfter)
  // Comprobar la dirección temporal del extracto (cronológico antiguo->nuevo vs nuevo->antiguo)
  if (rows.length >= 2) {
    let oldestFirstMatches = 0;
    let newestFirstMatches = 0;

    for (let k = 1; k < rows.length; k++) {
      const prev = rows[k - 1];
      const curr = rows[k];
      if (prev.balanceAfter !== undefined && curr.balanceAfter !== undefined) {
        if (Math.abs(Math.abs(curr.balanceAfter - prev.balanceAfter) - curr.amount) <= 0.02) {
          oldestFirstMatches++;
        }
        if (Math.abs(Math.abs(prev.balanceAfter - curr.balanceAfter) - prev.amount) <= 0.02) {
          newestFirstMatches++;
        }
      }
    }

    const firstDate = rows[0].date;
    const lastDate = rows[rows.length - 1].date;
    const isOldestFirst =
      firstDate < lastDate
        ? true
        : firstDate > lastDate
          ? false
          : oldestFirstMatches >= newestFirstMatches;

    for (let k = 1; k < rows.length; k++) {
      const prev = rows[k - 1];
      const curr = rows[k];
      if (prev.balanceAfter !== undefined && curr.balanceAfter !== undefined) {
        if (isOldestFirst) {
          // Antiguo -> Nuevo: curr es posterior a prev, por lo que curr - prev corresponde a curr
          const diff = Math.round((curr.balanceAfter - prev.balanceAfter) * 100) / 100;
          if (Math.abs(Math.abs(diff) - curr.amount) <= 0.02) {
            if (diff > 0.01) {
              curr.type = 'income';
              curr.suggestedCategoryId = guessCategory(curr.title, curr.amount, categories, existingAccounts, existingTransactions);
            } else if (diff < -0.01) {
              curr.type = 'expense';
              curr.suggestedCategoryId = guessCategory(curr.title, -curr.amount, categories, existingAccounts, existingTransactions);
            }
          }
        } else {
          // Nuevo -> Antiguo: prev es posterior a curr, por lo que prev - curr corresponde a prev (no a curr)
          const diff = Math.round((prev.balanceAfter - curr.balanceAfter) * 100) / 100;
          if (Math.abs(Math.abs(diff) - prev.amount) <= 0.02) {
            if (diff > 0.01) {
              prev.type = 'income';
              prev.suggestedCategoryId = guessCategory(prev.title, prev.amount, categories, existingAccounts, existingTransactions);
            } else if (diff < -0.01) {
              prev.type = 'expense';
              prev.suggestedCategoryId = guessCategory(prev.title, -prev.amount, categories, existingAccounts, existingTransactions);
            }
          }
        }
      }
    }
  }

  // Si no se encontró el saldo en cabecera ni en RESUMEN DEL BALANCE,
  // o si el movimiento con fecha más reciente tiene un saldo explícito, usarlo
  const sortedByDateDesc = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const latestRowWithBal = sortedByDateDesc.find(r => r.balanceAfter !== undefined);

  if (latestRowWithBal && latestRowWithBal.balanceAfter !== undefined) {
    // Si la fecha detectada previamente era de emisión (año distinto o mucho más tardía que los movimientos)
    if (
      detectedStatementBalanceDate &&
      sortedByDateDesc.length > 0 &&
      detectedStatementBalanceDate > sortedByDateDesc[0].date
    ) {
      detectedStatementBalance = latestRowWithBal.balanceAfter;
      detectedStatementBalanceDate = latestRowWithBal.date;
    } else if (detectedStatementBalance === undefined) {
      detectedStatementBalance = latestRowWithBal.balanceAfter;
      detectedStatementBalanceDate = latestRowWithBal.date;
    }
  }

  // Si aún así la fecha del saldo excede la fecha máxima de las transacciones del periodo, acotarla
  if (
    detectedStatementBalanceDate &&
    sortedByDateDesc.length > 0 &&
    detectedStatementBalanceDate > sortedByDateDesc[0].date
  ) {
    detectedStatementBalanceDate = sortedByDateDesc[0].date;
  }

  // Ordenar cronológicamente descendente para mostrar al usuario (más recientes primero)
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.originalIndex - a.originalIndex);

  let netMovementDelta = 0;
  for (const r of rows) {
    if (r.type === 'income') netMovementDelta += r.amount;
    else netMovementDelta -= r.amount;
  }

  return {
    fileName,
    sheetName: 'Extracto PDF',
    headers,
    suggestedMapping,
    rows,
    totalDetected: rows.length,
    suggestedAccountId,
    rawPreviewRows,
    rawData: rawPreviewRows,
    headerRowIndex: 0,
    detectedStatementBalance,
    detectedStatementBalanceDate: detectedStatementBalanceDate || (rows.length > 0 ? rows[0].date : undefined),
    netMovementDelta: Math.round(netMovementDelta * 100) / 100,
    latestTransactionDate: rows.length > 0 ? rows[0].date : undefined
  };
}
