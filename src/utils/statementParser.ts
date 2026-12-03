import * as XLSX from 'xlsx';
import { Transaction, BankAccount, TransactionCategory } from '../types';
import { normalizeConceptForMatching } from './reconciliation';

export interface ParsedStatementRow {
  id: string;
  originalIndex: number;
  date: string; // YYYY-MM-DD
  title: string;
  amount: number; // positive number
  type: 'expense' | 'income';
  suggestedCategoryId: string;
  note?: string;
  rawRow: Record<string, any>;
  selected: boolean;
  isDuplicate?: boolean;
  balanceAfter?: number;
}

export interface StatementColumnMapping {
  dateCol: string;
  titleCol: string;
  amountCol?: string;
  incomeCol?: string; // si vienen en columnas separadas (ingreso / cargo)
  expenseCol?: string;
  balanceCol?: string; // columna opcional de saldo o disponible en el extracto
}

export interface ParseResult {
  fileName: string;
  sheetName: string;
  headers: string[];
  suggestedMapping: StatementColumnMapping;
  rows: ParsedStatementRow[];
  totalDetected: number;
  suggestedAccountId?: string;
  rawPreviewRows: any[][];
  rawData: any[][];
  headerRowIndex: number;
  detectedStatementBalance?: number;
  detectedStatementBalanceDate?: string;
  netMovementDelta: number;
  latestTransactionDate?: string;
}

// Palabras clave para categorización inteligente automática en España
const CATEGORY_KEYWORDS: Record<string, string[]> = {
  'cat-alimentacion': [
    'mercadona', 'carrefour', 'lidl', 'dia', 'aldi', 'alcampo', 'eroski', 
    'consum', 'hipercor', 'supercor', 'bonarea', 'masymas', 'ahorramas', 
    'supermercado', 'fruteria', 'carniceria', 'panaderia'
  ],
  'cat-hogar': [
    'ferreteria', 'san jose', 'ferreteria san jose', 'leroy', 'leroy merlin', 'bricomart', 
    'bricodepot', 'bauhaus', 'zara home', 'muebles', 'decoracion', 'conforama', 'bricolaje'
  ],
  'cat-comunidad': [
    'parque chapin', 'res. parque chapin', 'chapin ii', 'chapin', 'fase 1', 'fase 2', 'fase ii',
    'comunidad', 'cuota comunidad', 'comunidad propietarios', 'administracion fincas', 'admon fincas'
  ],
  'cat-seguros': [
    'occident', 'gco s.a.u', 'gco s.a.u.', 'catalana occidente', 'la fe', 'la fe compania',
    'compania de seguros', 'la fe compania de seguros', 'mapfre', 'allianz', 'axa', 'mutua',
    'mutua madrilena', 'linea directa', 'santa lucia', 'santalucia', 'pelayo', 'generali',
    'zurich', 'segurcaixa', 'asisa', 'sanitas', 'adeslas', 'dkv', 'poliza', 'seguro'
  ],
  'cat-efectivo': [
    'ret. efectivo', 'retirada efectivo', 'debito con tarj. en cajero', 'debito con tarj en cajero',
    'cajero. aut', 'cajero aut', 'cajero autom', 'extraccion efectivo', 'cajero', 'cajero automatico',
    'reintegro cajero', 'dispensador'
  ],
  'cat-suministros': [
    'visalia', 'visalia-domestica', 'domestica energia', 'aquajerez', 'aguas del puerto',
    'recursos energet', 'es gest. recursos energet', 'endesa', 'iberdrola', 'naturgy', 'repsol luz',
    'totalenergies', 'curenergia', 'vodafone', 'movistar', 'orange', 'pepephone', 'o2', 'digi',
    'jazztel', 'yoigo', 'agua', 'canal de isabel', 'aqualia', 'agas', 'butano', 'luz', 'gas', 'recibo electrico'
  ],
  'cat-transporte': [
    'repsol', 'cepsa', 'bp', 'galp', 'petronor', 'shell', 'plenoil', 'ballenoil',
    'renfe', 'metro', 'emt', 'autobus', 'tussam', 'uber', 'cabify', 'bolt',
    'peaje', 'ap-7', 'ap-6', 'autopista', 'aparcamiento', 'parking', 'itv', 'taller'
  ],
  'cat-ocio': [
    '100 montaditos', 'montaditos', 'dona pepa', 'doña pepa', 'cafeteria venezzia', 'venezzia',
    'restaurante', 'bar', 'cafeteria', 'cerveceria', 'pizzeria', 'mcdonald', 'burger king',
    'kfc', 'starbucks', 'cine', 'cinesa', 'yelmo', 'teatro', 'concierto', 'ticketmaster',
    'entradas', 'netflix', 'spotify', 'hbo', 'disney', 'amazon prime', 'playstation', 'steam',
    'glovo', 'just eat', 'ubereats', 'tapas'
  ],
  'cat-salud': [
    'farmacia', 'optica', 'dentista', 'clinica', 'sanitas', 'adeslas', 'asisa',
    'mapfre salud', 'hospital', 'psicologo', 'fisioterapia', 'analisis'
  ],
  'cat-nomina': [
    'nomina', 'sueldo', 'haberes', 'transferencia nomina', 'pension', 'prestacion',
    'sepe', 'seguridad social prestacion', 'liquidacion alquiler', 'alquiler', 'arrendamiento', 'renta alquiler'
  ],
  'cat-rendimientos': [
    'liquidacion cuenta', 'liquidacion de cuenta', 'liquidacion intereses', 'liquidacion contrato',
    'liquidacion ahorro', 'liquidacion', 'abono intereses', 'abono de intereses', 'intereses acreedores',
    'interes cuenta', 'intereses cuenta', 'rendimiento cuenta', 'retribucion cuenta', 'retribucion mensual',
    'bonificacion', 'bonificacion recibos', 'bonif. recibos', 'abono recibos',
    'dividendo', 'interes', 'intereses', 'retribucion', 'cupon', 'rendimiento',
    'intereses deposito', 'interes deposito', 'rendimiento deposito', 'liquidacion deposito',
    'broker', 'degiro', 'trade republic', 'myinvestor', 'saveback', 'efectivo al', 'inversion', 'plusvalia'
  ],
  'cat-transferencias-gasto': [
    'transferencia realizada', 'transf. realizada', 'transferencia emitida', 'transferencia enviada',
    'transferencia ordenada', 'traspaso', 'traspaso interno', 'traspaso entre', 'traspaso a favor',
    'transferencia a favor', 'transferencia propia', 'transferencia interna', 'entre mis cuentas',
    'imposicion plazo', 'constitucion deposito', 'apertura deposito', 'imposicion deposito'
  ],
  'cat-traspaso-ingreso': [
    'traspaso recibido', 'traspaso desde', 'traspaso entrante', 'traspaso interno',
    'transferencia propia', 'transferencia interna',
    'vencimiento deposito', 'vencimiento imposicion', 'vencimiento plazo',
    'vto. deposito', 'vto deposito', 'vto. imposicion', 'vto imposicion',
    'cancelacion deposito', 'cancelacion imposicion', 'cancelacion plazo',
    'devolucion principal', 'devolucion deposito', 'principal deposito', 'abono vencimiento'
  ],
  'cat-otros-ingresos': [
    'bizum recibido', 'devolucion', 'abono', 'ingreso', 'reembolso',
    'aeat', 'agencia tributaria', 'devolucion irpf', 'devolucion renta', 'hacienda', 'hacienda publica', 'tributaria'
  ],
  'cat-otros-gastos': [
    'operar', 'compra acciones', 'compra etf', 'orden de compra', 'comision', 'custodia',
    'mantenimiento cuenta', 'comision mantenimiento', 'comision administracion', 'cuota tarjeta'
  ]
};

// Intenta adivinar la categoría a partir del texto
export function guessCategory(
  text: string, 
  amount: number, 
  categories: TransactionCategory[],
  accounts: BankAccount[] = [],
  existingTransactions: Transaction[] = []
): string {
  const normText = String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  // A. APRENDIZAJE INTELIGENTE: Si el usuario ya categorizó este concepto en otros meses/movimientos
  if (existingTransactions && existingTransactions.length > 0) {
    const cleanPattern = normalizeConceptForMatching(text);
    if (cleanPattern && cleanPattern.length >= 3) {
      const isIncome = amount >= 0;
      const matchedTx = existingTransactions.find((tx) => {
        if (isIncome ? tx.type !== 'income' : tx.type !== 'expense') return false;
        if (!tx.categoryId || tx.categoryId === 'cat-otros-gastos' || tx.categoryId === 'cat-otros-ingresos') return false;
        const otherPattern = normalizeConceptForMatching(tx.title);
        return otherPattern === cleanPattern;
      });
      if (matchedTx && matchedTx.categoryId) {
        return matchedTx.categoryId;
      }
    }
  }

  // B. TRASPASOS CON OTRAS CUENTAS REGISTRADAS EN LA APLICACIÓN
  if (accounts && accounts.length > 0) {
    const isTransferConcept = 
      normText.includes('transferencia') ||
      normText.includes('transf') ||
      normText.includes('traspaso') ||
      normText.includes('abono') ||
      normText.includes('cargo') ||
      normText.includes('envio') ||
      normText.includes('orden');

    if (isTransferConcept) {
      for (const acc of accounts) {
        const bankNameLower = (acc.bankName || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const accNameLower = (acc.accountName || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        const lastDigits = acc.iban ? acc.iban.replace(/\s+/g, '').slice(-4) : '';

        if (
          (bankNameLower && bankNameLower.length >= 3 && normText.includes(bankNameLower)) ||
          (accNameLower && accNameLower.length >= 4 && normText.includes(accNameLower)) ||
          (lastDigits && lastDigits.length >= 4 && normText.includes(lastDigits)) ||
          normText.includes('a mi nombre') ||
          normText.includes('entre mis cuentas') ||
          normText.includes('transferencia propia') ||
          normText.includes('traspaso propio') ||
          normText.includes('traspaso entre cuentas')
        ) {
          if (amount >= 0) {
            const inCat = categories.find((c) => c.id === 'cat-traspaso-ingreso' || c.name.toLowerCase().includes('traspaso entre'));
            if (inCat) return inCat.id;
          } else {
            const outCat = categories.find((c) => c.id === 'cat-transferencias-gasto' || c.name.toLowerCase().includes('traspaso entre'));
            if (outCat) return outCat.id;
          }
        }
      }
    }
  }
  
  // 0. Retenciones fiscales (Hacienda, IRPF sobre intereses/rendimientos): SIEMPRE gasto
  if (
    normText.includes('retencion') ||
    normText.includes('retencion hacienda') ||
    normText.includes('retencion irpf') ||
    normText.includes('retencion fiscal')
  ) {
    const taxCat = categories.find(c => c.id === 'cat-impuestos' || c.id === 'cat-otros-gastos');
    if (taxCat) return taxCat.id;
  }

  // 0.1 Vencimientos y cancelaciones de depósitos a plazo fijo (Devolución de principal = Traspaso entrante)
  if (
    normText.includes('vencimiento') ||
    normText.includes('vto. deposito') ||
    normText.includes('vto deposito') ||
    normText.includes('vto. imposicion') ||
    normText.includes('vto imposicion') ||
    normText.includes('cancelacion deposito') ||
    normText.includes('cancelacion imposicion') ||
    normText.includes('cancelacion plazo') ||
    normText.includes('devolucion principal') ||
    normText.includes('devolucion deposito') ||
    normText.includes('principal deposito') ||
    normText.includes('abono vencimiento')
  ) {
    if (!normText.includes('interes') && !normText.includes('liquidacion')) {
      const traspasoIn = categories.find(c => c.id === 'cat-traspaso-ingreso' || c.id === 'cat-transferencias-gasto');
      if (traspasoIn) return traspasoIn.id;
    }
  }

  // 1. Rendimientos bancarios e intereses (Liquidación de cuentas, bonificaciones, intereses de ahorro, dividendos, etc.)
  if (
    normText.includes('liquidacion') ||
    normText.includes('interes') ||
    normText.includes('dividendo') ||
    normText.includes('bonificacion') ||
    normText.includes('bonif. recibos') ||
    normText.includes('abono recibos') ||
    normText.includes('saveback') ||
    normText.includes('cupon') ||
    normText.includes('rendimiento') ||
    normText.includes('retribucion') ||
    normText.includes('abono intereses') ||
    normText.includes('intereses acreedores')
  ) {
    const renCat = categories.find(c => c.id === 'cat-rendimientos' || c.name.toLowerCase().includes('interes') || c.name.toLowerCase().includes('rendimiento'));
    if (renCat) return renCat.id;
  }

  // 2. Retiradas de efectivo en cajero (NUNCA vivienda ni hipoteca)
  if (
    normText.includes('ret. efectivo') ||
    normText.includes('retirada efectivo') ||
    normText.includes('debito con tarj. en cajero') ||
    normText.includes('debito con tarj en cajero') ||
    normText.includes('cajero. aut') ||
    normText.includes('cajero aut') ||
    normText.includes('cajero autom') ||
    normText.includes('extraccion efectivo') ||
    normText.includes('reintegro cajero')
  ) {
    const efCat = categories.find(c => c.id === 'cat-efectivo' || c.name.toLowerCase().includes('cajero') || c.name.toLowerCase().includes('efectivo'));
    if (efCat) return efCat.id;
  }

  // 3. Seguros y Pólizas (Occident, La Fe, Mapfre, etc.)
  if (
    normText.includes('occident') ||
    normText.includes('gco s.a.u') ||
    normText.includes('catalana occidente') ||
    normText.includes('la fe compania') ||
    normText.includes('la fe seguro') ||
    (normText.includes('compania de seguros') && !normText.includes('hipoteca'))
  ) {
    const segCat = categories.find(c => c.id === 'cat-seguros' || c.name.toLowerCase().includes('seguro'));
    if (segCat) return segCat.id;
  }

  // 4. Comunidad de Propietarios (Parque Chapín, Residencial Chapín, etc.)
  if (
    normText.includes('parque chapin') ||
    normText.includes('chapin ii') ||
    normText.includes('chapin') ||
    normText.includes('comunidad propietarios') ||
    normText.includes('cuota comunidad')
  ) {
    const comCat = categories.find(c => c.id === 'cat-comunidad' || c.name.toLowerCase().includes('comunidad'));
    if (comCat) return comCat.id;
  }

  // 5. Suministros específicos de energía y agua (Visalia, Aquajerez, Aguas del Puerto, Recursos Energéticos)
  if (
    normText.includes('visalia') ||
    normText.includes('aquajerez') ||
    normText.includes('aguas del puerto') ||
    normText.includes('recursos energet')
  ) {
    const sumCat = categories.find(c => c.id === 'cat-suministros' || c.name.toLowerCase().includes('suministro') || c.name.toLowerCase().includes('luz'));
    if (sumCat) return sumCat.id;
  }

  // 6. Restaurantes, Cafeterías y Tapas (100 Montaditos, Doña Pepa, Venezzia, etc.)
  if (
    normText.includes('100 montaditos') ||
    normText.includes('montaditos') ||
    normText.includes('dona pepa') ||
    normText.includes('venezzia')
  ) {
    const ocioCat = categories.find(c => c.id === 'cat-ocio' || c.name.toLowerCase().includes('restaurante') || c.name.toLowerCase().includes('ocio'));
    if (ocioCat) return ocioCat.id;
  }

  // 7. Ferretería, Bricolaje y Mantenimiento del Hogar
  if (
    normText.includes('ferreteria') ||
    normText.includes('bricomart') ||
    normText.includes('leroy')
  ) {
    const hogCat = categories.find(c => c.id === 'cat-hogar' || c.name.toLowerCase().includes('ferreteria') || c.name.toLowerCase().includes('bricolaje'));
    if (hogCat) return hogCat.id;
    const aliCat = categories.find(c => c.id === 'cat-alimentacion');
    if (aliCat) return aliCat.id;
  }

  // 7.5. Devolución de Hacienda / AEAT / IRPF -> Otros Ingresos (ingreso extraordinario público)
  if (
    amount > 0 &&
    (normText.includes('aeat') ||
     normText.includes('hacienda') ||
     normText.includes('tributaria') ||
     normText.includes('devolucion irpf') ||
     normText.includes('devolucion renta') ||
     normText.includes('devolucion tributaria'))
  ) {
    const otrosIngCat = categories.find(c => c.id === 'cat-otros-ingresos' || c.name.toLowerCase().includes('otros ingresos'));
    if (otrosIngCat) return otrosIngCat.id;
  }

  // 8. Traspasos entre cuentas propias y transferencias (NO son nóminas, alquileres, hipotecas ni Hacienda)
  if (
    normText.includes('traspaso') ||
    normText.includes('transferencia realizada') ||
    normText.includes('transf. realizada') ||
    normText.includes('transferencia emitida') ||
    normText.includes('transferencia enviada') ||
    normText.includes('transferencia propia') ||
    normText.includes('transferencia interna') ||
    normText.includes('entre mis cuentas') ||
    normText.includes('imposicion') ||
    normText.includes('constitucion') ||
    (normText.includes('transferencia') &&
      !normText.includes('nomina') &&
      !normText.includes('sueldo') &&
      !normText.includes('alquiler') &&
      !normText.includes('arrendamiento') &&
      !normText.includes('aeat') &&
      !normText.includes('hacienda') &&
      !normText.includes('tributaria'))
  ) {
    if (amount >= 0) {
      // Ingreso: Traspaso entre Cuentas o Bizum & Transferencias
      const traspInCat = categories.find(c => c.id === 'cat-traspaso-ingreso' || c.name.toLowerCase().includes('traspaso entre'));
      if (traspInCat) return traspInCat.id;
      const inCat = categories.find(c => c.id === 'cat-bizum-ingreso' || (c.type === 'income' && c.name.toLowerCase().includes('transferencia')));
      if (inCat) return inCat.id;
      const otherIn = categories.find(c => c.id === 'cat-otros-ingresos');
      if (otherIn) return otherIn.id;
    } else {
      // Salida: Traspaso entre Cuentas (NUNCA VIVIENDA / HIPOTECA)
      const outCat = categories.find(c => c.id === 'cat-transferencias-gasto' || (c.type === 'expense' && (c.name.toLowerCase().includes('traspaso') || c.name.toLowerCase().includes('transferencia'))));
      if (outCat) return outCat.id;
      const otherExp = categories.find(c => c.id === 'cat-otros-gastos');
      if (otherExp) return otherExp.id;
    }
  }

  // 9. Operaciones de broker / inversión
  if (normText.includes('operar') || normText.includes('acciones') || normText.includes('etf') || normText.includes('bolsa') || normText.includes('inversion')) {
    if (amount < 0) {
      const expCat = categories.find(c => c.id === 'cat-otros-gastos') || categories.find(c => c.type === 'expense');
      if (expCat) return expCat.id;
    } else {
      const renCat = categories.find(c => c.id === 'cat-rendimientos') || categories.find(c => c.type === 'income');
      if (renCat) return renCat.id;
    }
  }

  // 10. Nóminas, sueldos e ingresos regulares de alquiler (liquidación alquiler)
  if (amount > 0) {
    if (
      (normText.includes('nomina') ||
       normText.includes('sueldo') ||
       normText.includes('haberes') ||
       normText.includes('pension') ||
       normText.includes('sepe') ||
       normText.includes('alquiler') ||
       normText.includes('arrendamiento')) &&
      !normText.includes('traspaso propio') &&
      (!normText.includes('liquidacion') || normText.includes('liquidacion alquiler'))
    ) {
      const nomCat = categories.find(c => c.id === 'cat-nomina' || c.name.toLowerCase().includes('nomina'));
      if (nomCat) return nomCat.id;
    }
  }

  // 11. Hipoteca REAL (únicamente hipotecas o préstamo hipotecario; NUNCA transferencias genéricas ni recibos de fincas)
  if (amount < 0) {
    if (
      (normText.includes('hipoteca') || normText.includes('prestamo hipotecario') || normText.includes('alquiler') || normText.includes('ibi')) &&
      !normText.includes('traspaso') &&
      !normText.includes('transferencia')
    ) {
      const vivCat = categories.find(c => c.id === 'cat-vivienda' || c.name.toLowerCase().includes('hipoteca'));
      if (vivCat) return vivCat.id;
    }
  }

  // 12. Comisiones bancarias -> Otros Gastos
  if (normText.includes('comision') || normText.includes('comisiones') || normText.includes('mantenimiento') || normText.includes('cuota tarjeta')) {
    const comCat = categories.find(c => c.id === 'cat-otros-gastos') || categories.find(c => c.type === 'expense');
    if (comCat) return comCat.id;
  }

  // 13. Búsqueda por diccionario de palabras clave
  for (const [catId, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    for (const kw of keywords) {
      const normKw = kw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (normText.includes(normKw)) {
        const matched = categories.find(c => c.id === catId || c.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(normKw));
        if (matched) return matched.id;
        const byId = categories.find(c => c.id === catId);
        if (byId) return byId.id;
      }
    }
  }

  // 14. Por defecto SEGURO (NUNCA asignar a Nómina ni a Vivienda/Hipoteca por descarte)
  if (amount >= 0) {
    const defaultIncome = categories.find(c => c.id === 'cat-otros-ingresos') || categories.find(c => c.type === 'income' && c.id !== 'cat-nomina');
    return defaultIncome ? defaultIncome.id : (categories.find(c => c.type === 'income')?.id || 'cat-otros-ingresos');
  } else {
    const defaultExpense = categories.find(c => c.id === 'cat-otros-gastos') || categories.find(c => c.type === 'expense' && c.id !== 'cat-vivienda');
    return defaultExpense ? defaultExpense.id : (categories.find(c => c.type === 'expense')?.id || 'cat-otros-gastos');
  }
}

// Normaliza fechas en formato DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD o fechas seriales de Excel
export function parseDateString(val: any): string | null {
  if (val === undefined || val === null || val === '') return null;

  // Si viene como objeto Date nativo de JS (generado por XLSX con cellDates: true)
  if (val instanceof Date) {
    if (!isNaN(val.getTime())) {
      // Usar fecha del calendario local del objeto Date.
      // Cuando SheetJS o el navegador instancian new Date(year, month, day), lo hacen a las 00:00 locales.
      // Si se llamara a getUTCDate(), en husos horarios al este de Greenwich (como España UTC+1/UTC+2)
      // la hora 00:00 local retrocede a las 22:00 o 23:00 UTC del DÍA ANTERIOR, restando un día erróneamente.
      // getFullYear(), getMonth() y getDate() preservan exactamente el día contable original del extracto.
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, '0');
      const d = String(val.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return null;
  }

  // Si viene como número serial de Excel (ej: 46286 para 2026-09-21)
  if (typeof val === 'number') {
    if (val > 20000 && val < 90000) {
      const utcDate = new Date(Math.round((val - 25569) * 86400 * 1000));
      const y = utcDate.getUTCFullYear();
      const m = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
      const d = String(utcDate.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  let str = String(val).trim();
  if (!str) return null;

  // Un número aislado de cualquier longitud (por ejemplo "2026", "2025", "185", "2475") NUNCA es una fecha completa
  if (/^\d+$/.test(str)) {
    return null;
  }

  // 1. Formato DD/MM/YYYY o DD-MM-YYYY o DD.MM.YYYY (incluso si tiene hora como 21/09/2026 17:18:52)
  const dmyMatch = str.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (dmyMatch) {
    let year = dmyMatch[3];
    if (year.length === 2) year = '20' + year;
    const yNum = parseInt(year, 10);
    const month = parseInt(dmyMatch[2], 10);
    const day = parseInt(dmyMatch[1], 10);
    if (yNum >= 2025 && yNum <= 2030 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 2. Formato YYYY-MM-DD o YYYY/MM/DD
  const ymdMatch = str.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (ymdMatch) {
    const year = ymdMatch[1];
    const yNum = parseInt(year, 10);
    const month = parseInt(ymdMatch[2], 10);
    const day = parseInt(ymdMatch[3], 10);
    if (yNum >= 2025 && yNum <= 2030 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 3. Formato con mes en texto español, inglés o alemán (ej: 21-sep-2026, 19 mar 2026, 06 nov 2025, 01 abr 2026)
  const textMonthMap: Record<string, string> = {
    // Español
    ene: '01', feb: '02', mar: '03', abr: '04', may: '05', jun: '06',
    jul: '07', ago: '08', sep: '09', oct: '10', nov: '11', dic: '12',
    enero: '01', febrero: '02', marzo: '03', abril: '04', mayo: '05', junio: '06',
    julio: '07', agosto: '08', septiembre: '09', octubre: '10', noviembre: '11', diciembre: '12',
    // Inglés
    jan: '01', apr: '04', aug: '08', dec: '12',
    january: '01', march: '03', april: '04', june: '06',
    july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
    // Alemán
    mrz: '03', mai: '05', okt: '10', dez: '12'
  };

  const textMonthMatch = str.toLowerCase().match(/\b(\d{1,2})[-/\s]([a-z]{3,10})[-/\s](\d{2,4})\b/);
  if (textMonthMatch) {
    const day = parseInt(textMonthMatch[1], 10);
    const monthRaw = textMonthMatch[2].toLowerCase();
    const monthNum = textMonthMap[monthRaw] || textMonthMap[monthRaw.slice(0, 3)];
    let year = textMonthMatch[3];
    if (year.length === 2) year = '20' + year;
    const yNum = parseInt(year, 10);
    if (yNum >= 2025 && yNum <= 2030 && monthNum && day >= 1 && day <= 31) {
      return `${year}-${monthNum}-${String(day).padStart(2, '0')}`;
    }
  }

  // 4. Intentar con Date nativo SOLO si contiene un año de 4 dígitos (20XX) y separadores válidos
  // NUNCA admitir strings sin año explícito ni números solos
  if (/\b(20\d{2})\b/.test(str) && /[-/.\s]/.test(str)) {
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime()) && parsed.getFullYear() >= 2025 && parsed.getFullYear() <= 2030) {
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const d = String(parsed.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  return null;
}

// Normaliza números españoles: "1.234,56", "-50,20 €", "-42,50 EUR", "42,50-", "(42,50)"
export function parseAmountNumber(val: any): number | null {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number') {
    if (isNaN(val) || Math.abs(val) > 20000000) return null;
    return val;
  }

  let str = String(val).trim();
  if (str === '' || str === '-') return null;

  // Si contiene un IBAN o número de cuenta bancaria (ej. "ES17...", "DE...", "IBAN", etc.), NO es un importe
  if (/\b[A-Za-z]{2}\d{2}[A-Za-z0-9\s]{8,}\b/.test(str) || /\biban\b/i.test(str) || /\bcuenta\b/i.test(str) || /\bswift\b/i.test(str) || /\bbic\b/i.test(str)) {
    return null;
  }

  // Si contiene nombres de meses o patrones de fechas (ej: "21 sept 2026", "10/09/2026")
  const dateMonthPattern = /\b(ene|feb|mar|abr|may|jun|jul|ago|sep|sept|oct|nov|dic|jan|aug|oct|dec|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i;
  if (dateMonthPattern.test(str)) {
    return null;
  }

  // Si parece una fecha con separadores (ej: 21/09/2026 o 21-09-2026)
  if (/\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/.test(str)) {
    return null;
  }

  // Si tiene palabras de texto generales de más de 3 letras que no sean divisas reconocidas
  const cleanWords = str.replace(/[€$£]/g, '').trim().split(/\s+/);
  const hasGeneralWords = cleanWords.some(w => {
    const lettersOnly = w.replace(/[^a-zA-ZáéíóúñÁÉÍÓÚÑ]/g, '').toUpperCase();
    return lettersOnly.length >= 3 && !['EUR', 'USD', 'CHF', 'GBP', 'CAD', 'AUD'].includes(lettersOnly);
  });
  if (hasGeneralWords) {
    return null;
  }

  let isNegative = false;

  // Detectar formato negativo con paréntesis contable: (42,50)
  if (/^\(.*\)$/.test(str)) {
    isNegative = true;
    str = str.replace(/[()]/g, '');
  }

  // Detectar signos menos Unicode: − (U+2212), – (U+2013), — (U+2014)
  str = str.replace(/[\u2212\u2013\u2014]/g, '-');

  // Detectar signo menos al final: 42,50- o 42.50 -
  if (/[-]$/.test(str.trim())) {
    isNegative = true;
    str = str.replace(/[-]$/, '').trim();
  }

  if (str.includes('-')) {
    isNegative = true;
    str = str.replace(/-/g, '');
  }

  // Quitar símbolos de divisa (EUR, €, $, etc.), letras y espacios
  str = str.replace(/[€$£a-zA-Z\s]/g, '');
  if (str === '') return null;

  // Si tiene tanto punto como coma, ej: 1.250,50 o 1,250.50
  if (str.includes('.') && str.includes(',')) {
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      // Formato europeo: 1.250,50
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      // Formato anglosajón: 1,250.50
      str = str.replace(/,/g, '');
    }
  } else if (str.includes(',')) {
    // Solo coma: 1250,50
    str = str.replace(',', '.');
  }

  const num = parseFloat(str);
  if (isNaN(num)) return null;

  // Rechazar cantidades absurdas que no corresponden a movimientos reales (ej. 137 mil millones por un IBAN o referencia)
  if (Math.abs(num) > 10000000) return null;

  return isNegative ? -Math.abs(num) : num;
}

// Función pura para extraer movimientos con un mapeo de columnas específico
export function extractRowsWithMapping(
  rawData: any[][],
  headers: string[],
  headerRowIndex: number,
  mapping: StatementColumnMapping,
  categories: TransactionCategory[],
  existingTransactions: Transaction[] = [],
  existingAccounts: BankAccount[] = []
): ParsedStatementRow[] {
  const rows: ParsedStatementRow[] = [];
  const dateIdx = headers.indexOf(mapping.dateCol);
  const titleIdx = headers.indexOf(mapping.titleCol);
  const amountIdx = headers.indexOf(mapping.amountCol);
  const incomeIdx = mapping.incomeCol ? headers.indexOf(mapping.incomeCol) : -1;
  const expenseIdx = mapping.expenseCol ? headers.indexOf(mapping.expenseCol) : -1;
  const balanceIdx = mapping.balanceCol ? headers.indexOf(mapping.balanceCol) : -1;

  // Detectar si el archivo ya usa signos negativos explícitos en la columna de importe
  let hasExplicitNegativeAmounts = false;
  if (amountIdx >= 0) {
    for (let r = headerRowIndex + 1; r < rawData.length; r++) {
      const rowArr = rawData[r];
      if (!rowArr || rowArr.length === 0) continue;
      const v = parseAmountNumber(rowArr[amountIdx]);
      if (v !== null && v < 0) {
        hasExplicitNegativeAmounts = true;
        break;
      }
    }
  }

  for (let r = headerRowIndex + 1; r < rawData.length; r++) {
    const rawRowArray = rawData[r];
    if (!rawRowArray || rawRowArray.length === 0) continue;

    // Verificar si la fila está completamente vacía
    const hasAnyValue = rawRowArray.some(cell => cell !== undefined && cell !== null && String(cell).trim() !== '');
    if (!hasAnyValue) continue;

    // FILTRADO DE FILAS DE METADATOS / ENCABEZADOS / RESÚMENES:
    // En conversiones de PDF a Excel (como Trade Republic), cada página suele repetir encabezados y pies.
    const rowFullText = rawRowArray.map(c => String(c || '').toLowerCase()).join(' ');
    const isMetaRow = [
      'extracto', 'trade republic', 'titular', 'iban', 'periodo', 'período', 
      'página', 'pagina', 'page ', 'saldo inicial', 'saldo al inicio', 'saldo final', 
      'saldo al cierre', 'resumen de cuenta', 'total general', 'cuenta de efectivo'
    ].some(kw => rowFullText.includes(kw));
    if (isMetaRow) continue;

    // Extraer fecha
    const rawDateVal = dateIdx >= 0 ? rawRowArray[dateIdx] : null;
    const parsedDate = parseDateString(rawDateVal);
    if (!parsedDate) continue; // Si no hay fecha válida, probablemente sea un pie de página o saldo

    // Extraer concepto de forma inteligente
    let title = titleIdx >= 0 ? String(rawRowArray[titleIdx] || '').trim() : '';
    const isTitleDate = (title.length <= 15 && parseDateString(title) !== null) || /^\d{1,2}\s+[a-z]{3}\s*\d{2,4}$/i.test(title);

    // Buscar componentes de tipo y descripción en las columnas de la fila
    let foundType = '';
    let foundDesc = '';

    for (let c = 0; c < rawRowArray.length; c++) {
      if (c === dateIdx || c === amountIdx || c === incomeIdx || c === expenseIdx || c === balanceIdx) continue;
      const hNorm = headers[c] ? headers[c].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim() : '';
      const cellVal = String(rawRowArray[c] || '').trim();
      if (!cellVal) continue;
      if ((cellVal.length <= 15 && parseDateString(cellVal) !== null) || /^\d{1,2}\s+[a-z]{3}\s*\d{2,4}$/i.test(cellVal) || parseAmountNumber(cellVal) !== null) {
        continue;
      }

      if (hNorm.includes('tipo') || hNorm.includes('transacc') || hNorm.includes('operacion')) {
        foundType = cellVal;
      } else if (
        hNorm.includes('descrip') || 
        hNorm.includes('concepto') || 
        hNorm.includes('detalle') ||
        hNorm.includes('observac') ||
        hNorm.includes('mas datos') ||
        hNorm.includes('movimiento') ||
        hNorm.includes('beneficiario') ||
        hNorm.includes('ordenante') ||
        hNorm.includes('informacion')
      ) {
        if (!foundDesc) {
          foundDesc = cellVal;
        } else if (foundDesc.toLowerCase() !== cellVal.toLowerCase() && !foundDesc.toLowerCase().includes(cellVal.toLowerCase())) {
          foundDesc = `${foundDesc} - ${cellVal}`;
        }
      } else if (!foundDesc && cellVal.length > 2) {
        foundDesc = cellVal;
      } else if (foundDesc && cellVal.length > 2 && !foundDesc.toLowerCase().includes(cellVal.toLowerCase())) {
        foundDesc = `${foundDesc} - ${cellVal}`;
      }
    }

    if (foundType && foundDesc && foundType.toLowerCase() !== foundDesc.toLowerCase()) {
      title = `${foundType} - ${foundDesc}`;
    } else if (foundDesc) {
      if (title && title.toLowerCase() !== foundDesc.toLowerCase() && !title.toLowerCase().includes(foundDesc.toLowerCase())) {
        title = `${title} - ${foundDesc}`;
      } else {
        title = foundDesc;
      }
    } else if (foundType) {
      title = foundType;
    } else if (isTitleDate || !title) {
      // Buscar cualquier celda de texto que no sea fecha ni número
      let fallbackText = '';
      for (let c = 0; c < rawRowArray.length; c++) {
        if (c === dateIdx) continue;
        const cellVal = String(rawRowArray[c] || '').trim();
        if (cellVal && parseDateString(cellVal) === null && parseAmountNumber(cellVal) === null && !/^\d{1,2}\s+[a-z]{3}\s*\d{2,4}$/i.test(cellVal)) {
          fallbackText = cellVal;
          break;
        }
      }
      title = fallbackText || 'Movimiento bancario';
    }

    // Solo usar fallback genérico si el título está vacío o si la celda es EXCLUSIVAMENTE una fecha sin texto
    if (!title || (title.length <= 15 && parseDateString(title) !== null) || /^\d{1,2}\s+[a-z]{3}\s*\d{2,4}$/i.test(title)) {
      title = 'Movimiento bancario';
    }

    // Extraer importe
    let signedAmount: number | null = null;

    if (incomeIdx >= 0 && expenseIdx >= 0) {
      const incVal = parseAmountNumber(rawRowArray[incomeIdx]);
      const expVal = parseAmountNumber(rawRowArray[expenseIdx]);

      if (incVal !== null && incVal !== 0) {
        signedAmount = Math.abs(incVal);
      } else if (expVal !== null && expVal !== 0) {
        signedAmount = -Math.abs(expVal);
      }
    } else if (amountIdx >= 0) {
      signedAmount = parseAmountNumber(rawRowArray[amountIdx]);
    } else if (incomeIdx >= 0) {
      signedAmount = parseAmountNumber(rawRowArray[incomeIdx]);
    } else if (expenseIdx >= 0) {
      const expVal = parseAmountNumber(rawRowArray[expenseIdx]);
      signedAmount = expVal !== null ? -Math.abs(expVal) : null;
    }

    if (signedAmount === null && amountIdx >= 0) {
      signedAmount = parseAmountNumber(rawRowArray[amountIdx]);
    }

    // Si la columna seleccionada no tenía número, buscar en columnas adyacentes que sí tengan importe
    // CRÍTICO: NUNCA buscar en fecha, concepto ni en la columna de saldo/disponible
    if (signedAmount === null) {
      for (let c = 0; c < rawRowArray.length; c++) {
        if (c === dateIdx || c === titleIdx || c === balanceIdx) continue;
        const hName = headers[c] ? headers[c].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') : '';
        if (
          hName.includes('saldo') ||
          hName.includes('balance') ||
          hName.includes('disponible') ||
          hName.includes('fecha') ||
          hName.includes('date')
        ) {
          continue;
        }

        const testNum = parseAmountNumber(rawRowArray[c]);
        if (testNum !== null) {
          signedAmount = testNum;
          break;
        }
      }
    }

    if (signedAmount === null || Math.abs(signedAmount) > 10000000) continue;

    let type: 'income' | 'expense' = signedAmount >= 0 ? 'income' : 'expense';

    // Regla semántica bancaria: SOLO si la columna de importes viene sin signos negativos (valores absolutos)
    // y tampoco hay columnas separadas de Entrada/Salida, inferimos gastos por el concepto
    if (signedAmount > 0 && !hasExplicitNegativeAmounts && !(incomeIdx >= 0 && expenseIdx >= 0)) {
      const lowerTitle = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const isIncomingFavor =
        lowerTitle.includes('a tu favor') ||
        lowerTitle.includes('a mi favor') ||
        lowerTitle.includes('recibid') ||
        lowerTitle.includes('ingreso') ||
        lowerTitle.includes('abono') ||
        lowerTitle.includes('interes') ||
        lowerTitle.includes('sanchez') ||
        lowerTitle.includes('andres');

      const isExplicitExpense =
        lowerTitle.startsWith('operar') ||
        lowerTitle.includes('compra') ||
        lowerTitle.includes('cargo') ||
        lowerTitle.includes('comision') ||
        lowerTitle.includes('retirada') ||
        lowerTitle.includes('pago con tarjeta') ||
        lowerTitle.includes('tarjeta') ||
        lowerTitle.includes('suscripcion') ||
        lowerTitle.includes('transferencia realizada') ||
        lowerTitle.includes('transf. realizada') ||
        lowerTitle.includes('transferencia emitida') ||
        lowerTitle.includes('transferencia enviada') ||
        lowerTitle.includes('transferencia ordenada') ||
        (!isIncomingFavor && (lowerTitle.includes('a favor de') || lowerTitle.includes('a favor'))) ||
        lowerTitle.includes('transferencia a ') ||
        lowerTitle.includes('transf. a') ||
        lowerTitle.includes('transferencia inmediata a') ||
        lowerTitle.includes('transf. inmediata') ||
        lowerTitle.includes('traspaso a ') ||
        lowerTitle.includes('traspaso hacia') ||
        lowerTitle.includes('traspaso enviado') ||
        lowerTitle.includes('traspaso emitido') ||
        lowerTitle.includes('envio bizum') ||
        lowerTitle.includes('bizum enviado') ||
        lowerTitle.includes('bizum emitido') ||
        lowerTitle.includes('pago bizum') ||
        lowerTitle.includes('ret. efectivo') ||
        lowerTitle.includes('cajero') ||
        lowerTitle.includes('adeudo') ||
        lowerTitle.includes('recibo') ||
        lowerTitle.includes('cuota');

      if (
        isExplicitExpense && 
        !lowerTitle.includes('venta') && 
        !lowerTitle.includes('interes') && 
        !lowerTitle.includes('dividendo') &&
        !lowerTitle.includes('bonificacion') &&
        !lowerTitle.includes('bonif.') &&
        !lowerTitle.includes('abono') &&
        !lowerTitle.includes('devolucion') &&
        !lowerTitle.includes('anulacion')
      ) {
        type = 'expense';
      }
    } else if (signedAmount < 0 && !(incomeIdx >= 0 && expenseIdx >= 0)) {
      // Si la columna traía signo negativo por error pero el concepto es indiscutiblemente un abono / ingreso
      const lowerTitle = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const isExplicitIncome =
        lowerTitle.includes('dividendo') ||
        lowerTitle.includes('dividend') ||
        lowerTitle.includes('bonificacion') ||
        lowerTitle.includes('saveback') ||
        lowerTitle.includes('interes') ||
        lowerTitle.includes('rendimiento') ||
        lowerTitle.includes('rentabilidad') ||
        lowerTitle.includes('abono de nomina') ||
        lowerTitle.includes('abono nomina') ||
        lowerTitle.includes('transferencia de ') ||
        lowerTitle.includes('transferencia recibida') ||
        lowerTitle.includes('traspaso desde') ||
        lowerTitle.includes('traspaso entrante') ||
        lowerTitle.includes('bizum recibido');

      if (
        isExplicitIncome && 
        !lowerTitle.includes('cargo') && 
        !lowerTitle.includes('comision') && 
        !lowerTitle.includes('retencion') &&
        !lowerTitle.includes('adeudo')
      ) {
        type = 'income';
      }
    }

    // Regla de máxima prioridad para retenciones e intereses:
    const finalLowerTitle = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (finalLowerTitle.includes('retencion') || finalLowerTitle.includes('retencion hacienda') || finalLowerTitle.includes('retencion irpf')) {
      type = 'expense';
    } else if (finalLowerTitle.includes('bonificacion') || finalLowerTitle.includes('abono de intereses') || finalLowerTitle.includes('abono intereses')) {
      type = 'income';
    }

    const absAmount = Math.abs(signedAmount);
    const suggestedCategory = guessCategory(
      title, 
      type === 'income' ? absAmount : -absAmount, 
      categories, 
      existingAccounts, 
      existingTransactions
    );

    // Extraer saldo posterior si existe columna de saldo/disponible
    let balanceAfter: number | undefined;
    if (balanceIdx >= 0) {
      const bVal = parseAmountNumber(rawRowArray[balanceIdx]);
      if (bVal !== null) {
        balanceAfter = bVal;
      }
    }

    // Detección inteligente de duplicado
    const isDuplicate = existingTransactions.some((tx) => {
      const sameDate = tx.date === parsedDate;
      const sameAmount = Math.abs(tx.amount - absAmount) < 0.01;
      const sameType = tx.type === type;
      if (!sameDate || !sameAmount || !sameType) return false;

      const t1 = tx.title.toLowerCase().trim();
      const t2 = title.toLowerCase().trim();
      if (t1 === t2 || t1.includes(t2) || t2.includes(t1)) return true;

      const words1 = t1.split(/\s+/).filter(w => w.length > 3);
      const words2 = t2.split(/\s+/).filter(w => w.length > 3);
      const sharedWords = words1.filter(w => words2.includes(w));
      return sharedWords.length > 0;
    });

    const rawRow: Record<string, any> = {};
    headers.forEach((h, idx) => {
      rawRow[h] = rawRowArray[idx] !== undefined ? rawRowArray[idx] : '';
    });

    rows.push({
      id: `row-${r}-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      originalIndex: r,
      date: parsedDate,
      title,
      amount: absAmount,
      type,
      suggestedCategoryId: suggestedCategory,
      rawRow,
      selected: !isDuplicate,
      isDuplicate,
      balanceAfter
    });
  }

  // Determinar dirección cronológica del extracto original y verificar signo con saldo continuo si existe
  let isOriginalOldestFirst = false;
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

    const firstRowDate = rows[0].date;
    const lastRowDate = rows[rows.length - 1].date;
    if (firstRowDate < lastRowDate) {
      isOriginalOldestFirst = true;
    } else if (firstRowDate > lastRowDate) {
      isOriginalOldestFirst = false;
    } else {
      isOriginalOldestFirst = oldestFirstMatches > newestFirstMatches;
    }

    // Verificación matemática exacta contra balanceAfter
    for (let k = 1; k < rows.length; k++) {
      const prev = rows[k - 1];
      const curr = rows[k];
      if (prev.balanceAfter !== undefined && curr.balanceAfter !== undefined) {
        if (isOriginalOldestFirst) {
          const diff = Math.round((curr.balanceAfter - prev.balanceAfter) * 100) / 100;
          if (Math.abs(Math.abs(diff) - curr.amount) <= 0.02) {
            if (diff > 0.01 && curr.type !== 'income') {
              curr.type = 'income';
              curr.suggestedCategoryId = guessCategory(curr.title, curr.amount, categories, existingAccounts, existingTransactions);
            } else if (diff < -0.01 && curr.type !== 'expense') {
              curr.type = 'expense';
              curr.suggestedCategoryId = guessCategory(curr.title, -curr.amount, categories, existingAccounts, existingTransactions);
            }
          }
        } else {
          const diff = Math.round((prev.balanceAfter - curr.balanceAfter) * 100) / 100;
          if (Math.abs(Math.abs(diff) - prev.amount) <= 0.02) {
            if (diff > 0.01 && prev.type !== 'income') {
              prev.type = 'income';
              prev.suggestedCategoryId = guessCategory(prev.title, prev.amount, categories, existingAccounts, existingTransactions);
            } else if (diff < -0.01 && prev.type !== 'expense') {
              prev.type = 'expense';
              prev.suggestedCategoryId = guessCategory(prev.title, -prev.amount, categories, existingAccounts, existingTransactions);
            }
          }
        }
      }
    }
  }

  // Ordenar cronológicamente descendente (más recientes primero)
  // En caso de movimientos en el mismo día, respetamos el orden intra-día original
  rows.sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    if (cmp !== 0) return cmp;
    return isOriginalOldestFirst
      ? b.originalIndex - a.originalIndex
      : a.originalIndex - b.originalIndex;
  });
  return rows;
}

// Extrae de forma limpia filas y celdas de un archivo HTML (muy habitual en bancos como Openbank, Santander, Sabadell que descargan tablas HTML con extensión falsa .xls)
export function extractHtmlTableData(html: string): any[][] {
  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, 'text/html');
      const tables = doc.querySelectorAll('table');
      let bestTableData: any[][] = [];

      tables.forEach((table) => {
        const rows: any[][] = [];
        const trList = table.querySelectorAll('tr');
        trList.forEach((tr) => {
          const rowCells: any[] = [];
          const cells = tr.querySelectorAll('th, td');
          cells.forEach((cell) => {
            rowCells.push(cell.textContent?.trim() || '');
          });
          if (rowCells.some(c => c !== '')) {
            rows.push(rowCells);
          }
        });
        if (rows.length > bestTableData.length) {
          bestTableData = rows;
        }
      });

      if (bestTableData.length > 0) {
        return bestTableData;
      }
    } catch (e) {
      console.warn('Error en DOMParser de tabla HTML:', e);
    }
  }

  // Fallback si no está disponible DOMParser (o en entorno de servidor / tests)
  const rows: any[][] = [];
  const trMatches = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  for (const tr of trMatches) {
    const cells: any[] = [];
    const cellMatches = tr.match(/<(?:td|th)[\s\S]*?<\/(?:td|th)>/gi) || [];
    for (const c of cellMatches) {
      const text = c.replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').trim();
      cells.push(text);
    }
    if (cells.length > 0 && cells.some(c => c !== '')) {
      rows.push(cells);
    }
  }
  return rows;
}

// Analiza el contenido de un archivo (Buffer / ArrayBuffer)
export function parseStatementFile(
  fileData: ArrayBuffer,
  fileName: string,
  categories: TransactionCategory[],
  existingAccounts: BankAccount[] = [],
  existingTransactions: Transaction[] = []
): ParseResult {
  // Detectar si el contenido es HTML (muy habitual en extractos de Openbank, Santander, etc. con extensión falsa .xls)
  let isHtml = false;
  let textSample = '';
  try {
    const sample = new Uint8Array(fileData.slice(0, 4096));
    textSample = new TextDecoder('utf-8', { fatal: false }).decode(sample);
    if (/<html|<table|<body|<!doctype|<tr|<thead|<th/i.test(textSample)) {
      isHtml = true;
    }
  } catch (e) {
    // binary
  }

  const sheets: Array<{ name: string; data: any[][] }> = [];

  // 1. Si es HTML, extraerlo de forma pura con el motor HTML del navegador (eliminando estilos inline que rompen SheetJS)
  if (isHtml) {
    try {
      const fullHtml = new TextDecoder('utf-8', { fatal: false }).decode(fileData);
      const htmlRows = extractHtmlTableData(fullHtml);
      if (htmlRows.length > 0) {
        sheets.push({ name: 'Extracto Bancario', data: htmlRows });
      }
    } catch (e) {
      console.warn('Fallback a XLSX para HTML:', e);
    }
  }

  // 2. Si no era HTML o no extrajo filas, usar XLSX.read estándar
  if (sheets.length === 0) {
    let isTextCsv = false;
    if (textSample.includes(';') || (textSample.includes(',') && !textSample.includes('PK\x03\x04'))) {
      isTextCsv = true;
    }
    const workbook = XLSX.read(fileData, { type: 'array', cellDates: true, raw: isTextCsv });
    
    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      throw new Error('El archivo no contiene hojas de cálculo válidas.');
    }

    for (const sName of workbook.SheetNames) {
      const s = workbook.Sheets[sName];
      if (!s) continue;
      const data: any[][] = XLSX.utils.sheet_to_json(s, { header: 1, defval: '' });
      if (data && data.length > 0) {
        sheets.push({ name: sName, data });
      }
    }
  }

  if (sheets.length === 0) {
    throw new Error('La hoja de cálculo está vacía o no tiene datos reconocibles.');
  }

  // Función de normalización sin acentos y en minúsculas
  const norm = (s: any): string => 
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  // Palabras clave bancarias
  const dateKeywords = ['fecha', 'f.oper', 'f. oper', 'f.valor', 'f. valor', 'date', 'operacion', 'valoracion'];
  const titleKeywords = ['concepto', 'descripcion', 'detalle', 'tipo', 'transaccion', 'beneficiario', 'observacion', 'datos', 'asunto', 'movimiento', 'referencia'];
  const amountKeywords = ['importe', 'cargo', 'abono', 'monto', 'cantidad', 'saldo', 'haber', 'debe'];
  const metaExcludeKeywords = ['extracto', 'titular', 'periodo', 'iban', 'nº de cuenta', 'nro cuenta', 'cuenta:'];

  // 2. Evaluar qué hoja contiene la mejor cabecera de extracto bancario
  let bestSheetIdx = 0;
  let bestCandidate: { r: number; score: number; headers: string[] } | null = null;
  const candidateRows: Array<{ r: number; score: number; headers: string[] }> = [];

  for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
    const sheetData = sheets[sIdx].data;
    for (let r = 0; r < Math.min(sheetData.length, 35); r++) {
      const row = sheetData[r];
      if (!row || row.length === 0) continue;
      const nonEmpties = row.filter(c => String(c || '').trim() !== '');
      if (nonEmpties.length < 2) continue;

      const rowNormalized: string[] = row.map(norm);
      let score = 0;
      const hasDate = rowNormalized.some((c: string) => dateKeywords.some(kw => c.includes(kw)));
      const hasTitle = rowNormalized.some((c: string) => titleKeywords.some(kw => c.includes(kw)));
      const hasAmount = rowNormalized.some((c: string) => amountKeywords.some(kw => c.includes(kw)));
      const isMetadata = rowNormalized.some((c: string) => metaExcludeKeywords.some(kw => c.includes(kw)));

      if (hasDate) score += 3;
      if (hasTitle) score += 3;
      if (hasAmount) score += 3;
      if (rowNormalized.some((c: string) => c.includes('divisa') || c.includes('disponible') || c.includes('movimiento'))) score += 1;
      if (isMetadata && nonEmpties.length < 4) score -= 4;

      if (score >= 4 || (hasDate && (hasTitle || hasAmount))) {
        const hdrs = row.map((cell, idx) => {
          let cleaned = String(cell || '').trim();
          cleaned = cleaned
            .replace(/<[^>]+>/g, '')
            .replace(/style\s*=\s*"[^"]*"/gi, '')
            .replace(/vertical-align:[^;"]+/gi, '')
            .replace(/["><]/g, '')
            .trim();
          return cleaned !== '' ? cleaned : `Columna_${idx + 1}`;
        });
        const cand = { r, score, headers: hdrs };
        candidateRows.push(cand);
        if (!bestCandidate || score > bestCandidate.score) {
          bestCandidate = cand;
          bestSheetIdx = sIdx;
        }
      }
    }
  }

  // Si no se encontró por palabras clave, elegir la hoja con mayor volumen de filas
  if (!bestCandidate) {
    let maxRows = 0;
    for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
      if (sheets[sIdx].data.length > maxRows) {
        maxRows = sheets[sIdx].data.length;
        bestSheetIdx = sIdx;
      }
    }
  }

  let selectedSheetName = sheets[bestSheetIdx].name;
  let rawData: any[][] = [...sheets[bestSheetIdx].data];
  let headerRowIndex = bestCandidate ? bestCandidate.r : -1;
  let headers: string[] = bestCandidate ? bestCandidate.headers : [];

  // Si no se encontró por palabras clave, buscar la primera fila con 3 o más columnas con texto
  if (headerRowIndex === -1) {
    for (let r = 0; r < Math.min(rawData.length, 10); r++) {
      const nonEmpties = rawData[r].filter(c => String(c || '').trim() !== '');
      if (nonEmpties.length >= 3) {
        headerRowIndex = r;
        headers = rawData[r].map((c, idx) => {
          let cleaned = String(c || '').trim()
            .replace(/<[^>]+>/g, '')
            .replace(/style\s*=\s*"[^"]*"/gi, '')
            .replace(/vertical-align:[^;"]+/gi, '')
            .replace(/["><]/g, '')
            .trim();
          return cleaned || `Columna_${idx + 1}`;
        });
        break;
      }
    }
  }

  if (headerRowIndex === -1) {
    headerRowIndex = 0;
    headers = (rawData[0] || []).map((c, idx) => {
      let cleaned = String(c || '').trim()
        .replace(/<[^>]+>/g, '')
        .replace(/style\s*=\s*"[^"]*"/gi, '')
        .replace(/vertical-align:[^;"]+/gi, '')
        .replace(/["><]/g, '')
        .trim();
      return cleaned || `Columna_${idx + 1}`;
    });
  }

  // 3. COMBINACIÓN AUTOMÁTICA DE MÚLTIPLES HOJAS (Especial para PDFs convertidos a Excel en varias páginas)
  // Cuando una herramienta (como iLovePDF o Acrobat) convierte un extracto bancario PDF de varias páginas,
  // suele generar una hoja por página. Si detectamos varias hojas con filas de datos, las unimos todas
  // para que no se pierda ningún movimiento de las páginas siguientes.
  let combinedSheetsCount = 1;
  if (sheets.length > 1) {
    for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
      if (sIdx === bestSheetIdx) continue;
      const otherSheet = sheets[sIdx];
      const otherData = otherSheet.data;
      if (!otherData || otherData.length === 0) continue;

      // Buscar si tiene fila de cabecera propia (inspeccionar hasta 25 filas)
      let otherHeaderIdx = -1;
      let otherHeaders: string[] = [];
      for (let r = 0; r < Math.min(otherData.length, 25); r++) {
        const row = otherData[r];
        if (!row || row.length === 0) continue;
        const rowNorm = row.map(norm);
        if (rowNorm.some(c => dateKeywords.some(kw => c.includes(kw))) && 
            rowNorm.some(c => amountKeywords.some(kw => c.includes(kw)))) {
          otherHeaderIdx = r;
          otherHeaders = row.map(c => String(c || '').trim());
          break;
        }
      }

      // Si tiene cabecera propia y coincide con los nombres de la cabecera principal, alinear columnas
      const startRow = otherHeaderIdx >= 0 ? otherHeaderIdx + 1 : 0;
      let addedFromThisSheet = 0;

      for (let r = startRow; r < otherData.length; r++) {
        const row = otherData[r];
        if (!row || row.length === 0) continue;
        const nonEmpties = row.filter(c => String(c || '').trim() !== '');
        if (nonEmpties.length < 2) continue;

        // Omitir filas que sean metadatos de página, números de cuenta, o encabezados repetidos
        const rowText = row.map(c => String(c || '').toLowerCase()).join(' ');
        if (
          rowText.includes('iban') || 
          rowText.includes('titular') || 
          rowText.includes('trade republic') || 
          rowText.includes('página') || 
          rowText.includes('pagina') || 
          rowText.includes('page ') ||
          rowText.includes('extracto') ||
          rowText.includes('saldo inicial') || 
          rowText.includes('saldo final') ||
          rowText.includes('total general')
        ) {
          continue;
        }

        if (otherHeaderIdx >= 0 && otherHeaders.length > 0) {
          // Alinear columnas según coincidencia de nombre con headers principales
          const alignedRow: any[] = new Array(headers.length).fill('');
          headers.forEach((h, hIdx) => {
            const matchIdx = otherHeaders.findIndex(oh => norm(oh) === norm(h));
            if (matchIdx >= 0 && matchIdx < row.length) {
              alignedRow[hIdx] = row[matchIdx];
            } else if (hIdx < row.length) {
              alignedRow[hIdx] = row[hIdx];
            }
          });
          rawData.push(alignedRow);
        } else {
          // Usar la fila tal cual si tiene estructura uniforme
          rawData.push(row);
        }
        addedFromThisSheet++;
      }

      if (addedFromThisSheet > 0) {
        combinedSheetsCount++;
      }
    }

    if (combinedSheetsCount > 1) {
      selectedSheetName = `Todas las hojas (${combinedSheetsCount} páginas combinadas)`;
    }
  }

  // Detectar columnas sugeridas
  let dateCol = '';
  let titleCol = '';
  let amountCol = '';
  let incomeCol = '';
  let expenseCol = '';

  const lowerHeaders = headers.map(h => norm(h));

  // Función auxiliar para saber si una columna contiene principalmente fechas en lugar de conceptos
  const isColumnMostlyDates = (colIdx: number): boolean => {
    let dateHits = 0;
    let validCells = 0;
    for (let r = headerRowIndex + 1; r < Math.min(rawData.length, headerRowIndex + 15); r++) {
      if (!rawData[r] || rawData[r].length <= colIdx) continue;
      const val = rawData[r][colIdx];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        validCells++;
        const sVal = String(val).trim();
        // Una celda de fecha bancaria es corta (ej: "30/09/2026", "2026-09-30").
        // Si tiene más de 25 caracteres, es una descripción o narrativa de compra, NUNCA una columna de fecha
        if (sVal.length <= 25 && (parseDateString(val) !== null || /^\d{1,2}\s+[a-z]{3}\s*\d{2,4}$/i.test(sVal))) {
          dateHits++;
        }
      }
    }
    return validCells > 0 && (dateHits / validCells) >= 0.5;
  };

  // 1. FECHA: Priorizar 'f. oper', 'f.oper', 'fecha operacion', 'fecha contable', 'fecha' (NUNCA FECHA VALOR)
  for (let i = 0; i < lowerHeaders.length; i++) {
    const h = lowerHeaders[i];
    if (h.includes('f.oper') || h.includes('f. oper') || h.includes('fecha oper') || h.includes('fecha conta') || h === 'fecha') {
      dateCol = headers[i];
      break;
    }
  }
  if (!dateCol) {
    // Si no se encontró operación explícita, buscar fechas evitando 'fecha valor'
    for (let i = 0; i < lowerHeaders.length; i++) {
      const h = lowerHeaders[i];
      if (h.includes('valor') || h.includes('value')) continue;
      if (dateKeywords.some(kw => h.includes(kw))) {
        dateCol = headers[i];
        break;
      }
    }
  }
  if (!dateCol) {
    for (let i = 0; i < lowerHeaders.length; i++) {
      if (dateKeywords.some(kw => lowerHeaders[i].includes(kw))) {
        dateCol = headers[i];
        break;
      }
    }
  }

  // 2. CONCEPTO:
  // IMPORTANTE: Una columna que contenga fechas (como fecha valor, fecha contable) NUNCA debe ser elegida como concepto
  for (let i = 0; i < lowerHeaders.length; i++) {
    const h = lowerHeaders[i];
    if (headers[i] === dateCol) continue;
    if (h.includes('fecha') || h.includes('date') || isColumnMostlyDates(i)) continue;

    if (h.includes('descrip') || h.includes('concepto') || h.includes('detalle')) {
      titleCol = headers[i];
      break;
    }
  }

  if (!titleCol) {
    for (let i = 0; i < lowerHeaders.length; i++) {
      const h = lowerHeaders[i];
      if (headers[i] === dateCol) continue;
      if (h.includes('fecha') || h.includes('date') || isColumnMostlyDates(i)) continue;

      if (h.includes('tipo') || h.includes('transacc') || h.includes('operacion') || h.includes('asunto')) {
        titleCol = headers[i];
        break;
      }
    }
  }

  if (!titleCol) {
    for (let i = 0; i < lowerHeaders.length; i++) {
      if (headers[i] === dateCol) continue;
      if (lowerHeaders[i].includes('fecha') || lowerHeaders[i].includes('date') || isColumnMostlyDates(i)) continue;

      if (titleKeywords.some(kw => lowerHeaders[i].includes(kw))) {
        titleCol = headers[i];
        break;
      }
    }
  }

  // Si aún no se encontró, buscar la columna con el texto más rico (no fecha ni número ni saldo)
  if (!titleCol) {
    let bestTextCol = '';
    let maxAvgLength = 0;
    for (let i = 0; i < headers.length; i++) {
      if (headers[i] === dateCol) continue;
      if (isColumnMostlyDates(i)) continue;
      const h = lowerHeaders[i];
      if (h.includes('saldo') || h.includes('importe') || h.includes('monto') || h.includes('cantidad') || h.includes('divisa')) continue;

      let textLenSum = 0;
      let textCount = 0;
      for (let r = headerRowIndex + 1; r < Math.min(rawData.length, headerRowIndex + 12); r++) {
        if (!rawData[r] || rawData[r].length <= i) continue;
        const s = String(rawData[r][i] || '').trim();
        if (s && parseDateString(s) === null && parseAmountNumber(s) === null && !/^\d{1,2}\s+[a-z]{3}\s*\d{2,4}$/i.test(s)) {
          textCount++;
          textLenSum += s.length;
        }
      }
      if (textCount > 0 && (textLenSum / textCount) > maxAvgLength) {
        maxAvgLength = textLenSum / textCount;
        bestTextCol = headers[i];
      }
    }
    if (bestTextCol) {
      titleCol = bestTextCol;
    }
  }

  // 3. COLUMNA DE SALDO O DISPONIBLE (muy común en BBVA 'Disponible', Santander 'Saldo', CaixaBank 'Saldo', Trade Republic 'Saldo')
  // CRÍTICO: Detectar la columna de Saldo ANTES de las columnas de importes. 'Saldo' jamás debe ser seleccionado como importe.
  let balanceCol: string | undefined;
  const balanceKeywords = ['saldo', 'balance', 'disponible', 'kontostand', 'saldo final', 'saldo cierre', 'saldo resultante', 'saldo contable'];
  for (let i = 0; i < lowerHeaders.length; i++) {
    const h = lowerHeaders[i];
    if (headers[i] === dateCol || headers[i] === titleCol) continue;
    if (balanceKeywords.some(kw => h.includes(kw))) {
      balanceCol = headers[i];
      break;
    }
  }

  // 4. COLUMNAS SEPARADAS DE INGRESO / GASTO (Entradas / Salidas / Abonos / Cargos)
  const incomeKeywords = [
    'entrada', 'entradas', 'inflow', 'inflows', 'abono', 'abonos', 'ingreso', 'ingresos',
    'haber', 'credit', 'credito', 'deposito', 'depositos', 'eingang', 'dinero entrada'
  ];
  const expenseKeywords = [
    'salida', 'salidas', 'outflow', 'outflows', 'cargo', 'cargos', 'gasto', 'gastos',
    'debe', 'debit', 'debito', 'retirada', 'retiradas', 'pago', 'pagos', 'ausgang', 'dinero salida'
  ];

  for (let i = 0; i < lowerHeaders.length; i++) {
    const h = lowerHeaders[i];
    if (headers[i] === dateCol || headers[i] === titleCol || headers[i] === balanceCol) continue;
    if (incomeKeywords.some(kw => h.includes(kw))) {
      incomeCol = headers[i];
    }
    if (expenseKeywords.some(kw => h.includes(kw))) {
      expenseCol = headers[i];
    }
  }

  // 5. IMPORTE ÚNICO:
  // Si no se encontraron ambas columnas de ingreso y gasto, buscar la columna de importe único
  if (!incomeCol || !expenseCol) {
    // A. Palabras clave prioritarias (importe, monto, cantidad, cuantia, amount)
    const primaryAmountKeywords = ['importe', 'monto', 'cantidad', 'cuantia', 'amount'];
    for (let i = 0; i < lowerHeaders.length; i++) {
      const h = lowerHeaders[i];
      if (headers[i] === dateCol || headers[i] === titleCol || headers[i] === balanceCol) continue;
      if (h.includes('fecha') || h.includes('date') || isColumnMostlyDates(i)) continue;
      if (primaryAmountKeywords.some(kw => h.includes(kw))) {
        amountCol = headers[i];
        break;
      }
    }

    // B. Palabras secundarias (transaccion, valor, total, etc.) - NUNCA si es una fecha como "fecha valor"
    if (!amountCol) {
      const secondaryAmountKeywords = ['transaccion', 'valor', 'preis', 'total'];
      for (let i = 0; i < lowerHeaders.length; i++) {
        const h = lowerHeaders[i];
        if (headers[i] === dateCol || headers[i] === titleCol || headers[i] === balanceCol) continue;
        if (h.includes('fecha') || h.includes('date') || isColumnMostlyDates(i)) continue;
        if (secondaryAmountKeywords.some(kw => h.includes(kw))) {
          amountCol = headers[i];
          break;
        }
      }
    }

    // Si aún no se encontró, probar qué columna en las filas siguientes contiene números reales
    // CRÍTICO: Excluir explícitamente cualquier columna que tenga que ver con saldo, balance o fecha
    if (!amountCol) {
      for (let i = 0; i < headers.length; i++) {
        if (headers[i] === dateCol || headers[i] === titleCol || headers[i] === balanceCol) continue;
        const h = lowerHeaders[i];
        if (balanceKeywords.some(kw => h.includes(kw)) || h.includes('fecha') || h.includes('date') || isColumnMostlyDates(i)) continue;

        let numericCount = 0;
        let testRows = 0;
        for (let r = headerRowIndex + 1; r < Math.min(rawData.length, headerRowIndex + 8); r++) {
          if (!rawData[r] || rawData[r].length <= i) continue;
          testRows++;
          if (parseAmountNumber(rawData[r][i]) !== null) {
            numericCount++;
          }
        }
        if (testRows > 0 && numericCount / testRows >= 0.25) {
          amountCol = headers[i];
          break;
        }
      }
    }

    // Fallback secundario a palabras como 'movimiento' (pero NUNCA 'saldo')
    if (!amountCol) {
      for (let i = 0; i < lowerHeaders.length; i++) {
        const h = lowerHeaders[i];
        if (headers[i] === dateCol || headers[i] === titleCol || headers[i] === balanceCol) continue;
        if (balanceKeywords.some(kw => h.includes(kw))) continue;
        if (h.includes('movimiento') || h.includes('total') || h.includes('precio')) {
          amountCol = headers[i];
          break;
        }
      }
    }
  }

  // Fallbacks de columnas por índice si fuera necesario garantizando que titleCol no sea una fecha ni saldo
  if (!dateCol && headers.length > 0) dateCol = headers[0];
  if (!titleCol) {
    const nonDateCols = headers.filter((h, idx) => h !== dateCol && h !== balanceCol && !isColumnMostlyDates(idx));
    titleCol = nonDateCols.length > 0 ? nonDateCols[0] : (headers.length > 1 ? headers[1] : headers[0]);
  }
  if (!amountCol && (!incomeCol || !expenseCol) && headers.length > 2) {
    const available = headers.filter(h => h !== dateCol && h !== titleCol && h !== balanceCol);
    if (available.length > 0) {
      amountCol = available[0];
    }
  }

  const suggestedMapping: StatementColumnMapping = {
    dateCol: dateCol || headers[0] || 'Columna_1',
    titleCol: titleCol || headers[1] || 'Columna_2',
    amountCol: amountCol || (!incomeCol && !expenseCol ? headers[Math.min(2, headers.length - 1)] : ''),
    incomeCol: incomeCol || undefined,
    expenseCol: expenseCol || undefined,
    balanceCol: balanceCol || undefined
  };

  // Deducir cuenta bancaria mediante puntuación ponderada (Nombre de archivo > Metadatos de cabecera > IBAN)
  // IMPORTANTE: Nunca buscar coincidencias en los conceptos de los movimientos (porque las transferencias suelen mencionar otros bancos)
  let suggestedAccountId: string | undefined;
  
  const cleanFileName = fileName.toLowerCase().replace(/[^a-z0-9áéíóúüñ]/g, ' ');
  const headerMetaRows = rawData.slice(0, Math.max(headerRowIndex, 3));
  const headerMetaText = headerMetaRows.map(r => (r || []).join(' ')).join(' ').toLowerCase();
  const normalizedMetaText = headerMetaText.replace(/[\s\-_.]+/g, '');

  const bankKeywordsMap: Record<string, string[]> = {
    bbva: ['bbva', 'banco bilbao', 'últimos movimientos'],
    santander: ['santander', 'banco santander'],
    caixabank: ['caixa', 'caixabank', 'la caixa', 'imagin', 'bankia'],
    ing: ['ing', 'ing direct', 'cuenta nomina ing', 'cuenta naranja'],
    sabadell: ['sabadell', 'banco sabadell'],
    bankinter: ['bankinter', 'coinc'],
    unicaja: ['unicaja', 'liberbank'],
    abanca: ['abanca'],
    openbank: ['openbank', 'openbanck', 'banco openbank', '0073', 'cuenta open', 'nomina open', 'open'],
    myinvestor: ['myinvestor', 'andbank'],
    traderepublic: ['trade republic', 'traderepublic'],
    degiro: ['degiro', 'flatex'],
    renta4: ['renta 4', 'renta4']
  };

  let bestAccount: BankAccount | null = null;
  let highestScore = 0;

  for (const acc of existingAccounts) {
    let score = 0;
    const bName = (acc.bankName || '').trim().toLowerCase();
    const accName = (acc.accountName || (acc as any).name || '').trim().toLowerCase();
    const rawIban = acc.iban ? acc.iban.toLowerCase().replace(/[\s\-_.]+/g, '') : '';
    const lastDigits = (acc.accountNumberMasked || acc.iban || '').replace(/\D/g, '').slice(-4);

    // 1. Coincidencia de nombre de banco en el nombre del archivo (MÁXIMA PRIORIDAD)
    // Ej: "extracto Imagin.xls" con banco "Imagin" -> 400 puntos
    if (bName.length >= 3 && cleanFileName.includes(bName)) {
      score += 400;
    }

    // 2. Coincidencia de nombre de cuenta en el nombre del archivo
    if (accName.length >= 4 && cleanFileName.includes(accName)) {
      score += 200;
    }

    // 3. IBAN completo o últimos 10 dígitos en la cabecera/metadatos iniciales del extracto
    if (rawIban.length >= 10 && normalizedMetaText.includes(rawIban)) {
      score += 350;
    } else if (rawIban.length >= 8 && normalizedMetaText.includes(rawIban.slice(-10))) {
      score += 250;
    }

    // 4. Nombre de banco exacto en las primeras filas de metadatos (donde el banco estampa su cabecera)
    if (bName.length >= 3 && headerMetaText.includes(bName)) {
      score += 150;
    }

    // 5. Palabras clave específicas del banco en nombre de archivo o cabecera
    const bId = acc.bankId.toLowerCase();
    const keywords = bankKeywordsMap[bId] || [bName, bId];
    for (const kw of keywords) {
      if (kw.length >= 3) {
        if (cleanFileName.includes(kw)) score += 120;
        else if (headerMetaText.includes(kw)) score += 60;
      }
    }

    // 6. Últimos dígitos en la cabecera (sólo si no es un número genérico)
    if (lastDigits.length >= 4 && headerMetaText.includes(lastDigits)) {
      score += 40;
    }

    if (score > highestScore) {
      highestScore = score;
      bestAccount = acc;
    }
  }

  if (bestAccount && highestScore >= 50) {
    suggestedAccountId = bestAccount.id;
  }

  // Extraer movimientos usando la función pura
  let rows = extractRowsWithMapping(
    rawData,
    headers,
    headerRowIndex,
    suggestedMapping,
    categories,
    existingTransactions,
    existingAccounts
  );

  // Si con la primera fila candidata salieron 0 movimientos y hay más candidatas, probar la siguiente
  if (rows.length === 0 && candidateRows.length > 1) {
    for (let c = 1; c < candidateRows.length; c++) {
      const nextCandidate = candidateRows[c];
      const nextHeaders = nextCandidate.headers;
      const nextDateCol = nextHeaders.find(h => norm(h).includes('fecha') || norm(h).includes('f.oper')) || nextHeaders[0];
      const nextTitleCol = nextHeaders.find(h => norm(h).includes('concepto') || norm(h).includes('descrip')) || nextHeaders[1];
      const nextAmountCol = nextHeaders.find(h => norm(h).includes('importe') || norm(h).includes('monto') || norm(h).includes('cantidad')) || nextHeaders[2];

      const nextMapping: StatementColumnMapping = {
        dateCol: nextDateCol,
        titleCol: nextTitleCol,
        amountCol: nextAmountCol
      };

      const testRows = extractRowsWithMapping(
        rawData,
        nextHeaders,
        nextCandidate.r,
        nextMapping,
        categories,
        existingTransactions,
        existingAccounts
      );

      if (testRows.length > 0) {
        headerRowIndex = nextCandidate.r;
        headers = nextHeaders;
        suggestedMapping.dateCol = nextDateCol;
        suggestedMapping.titleCol = nextTitleCol;
        suggestedMapping.amountCol = nextAmountCol;
        rows = testRows;
        break;
      }
    }
  }

  // Muestra de primeras 5 filas para vista previa / configuración manual
  const rawPreviewRows = rawData.slice(headerRowIndex + 1, headerRowIndex + 6);

  // Calcular delta neto de movimientos y detectar saldo final si existe
  let netMovementDelta = 0;
  let detectedStatementBalance: number | undefined;
  let detectedStatementBalanceDate: string | undefined;
  let latestTransactionDate: string | undefined;

  for (const row of rows) {
    if (row.type === 'income') {
      netMovementDelta += row.amount;
    } else {
      netMovementDelta -= row.amount;
    }
  }

  // 1. Escanear metadatos de cabecera (filas 0 hasta headerRowIndex) para extraer:
  // a) Saldo oficial descargado (ej: "Saldo: 5.101,33 EUR" o celda "Saldo:" seguida de "5.101,33 EUR")
  // b) Fecha de descarga del extracto (ej: "Fecha de descarga: 02/10/2026 10:36h")
  let headerMetaBalance: number | undefined;
  let headerMetaBalanceDate: string | undefined;

  for (let r = 0; r < headerRowIndex; r++) {
    const row = rawData[r];
    if (!row) continue;

    // Buscar fecha de descarga / emisión
    for (let c = 0; c < row.length; c++) {
      const cell = String(row[c] || '').trim();
      const cellLower = norm(cell);
      if (
        cellLower.includes('fecha de descarga') ||
        cellLower.includes('descargado') ||
        cellLower.includes('fecha emision') ||
        cellLower.includes('fecha extracto') ||
        cellLower.includes('fecha informe')
      ) {
        const d = parseDateString(cell);
        if (d) {
          headerMetaBalanceDate = d;
        } else if (c + 1 < row.length) {
          const dNext = parseDateString(row[c + 1]);
          if (dNext) headerMetaBalanceDate = dNext;
        }
      }
    }

    // Buscar saldo explícito en la cabecera (ej: ";Saldo:;;5.101,33 EUR")
    for (let c = 0; c < row.length; c++) {
      const cell = String(row[c] || '').trim();
      const cellLower = norm(cell);
      if (
        cellLower === 'saldo:' ||
        cellLower === 'saldo' ||
        cellLower.startsWith('saldo:') ||
        cellLower.includes('saldo actual') ||
        cellLower.includes('saldo disponible') ||
        cellLower.includes('saldo contable') ||
        cellLower.includes('saldo final')
      ) {
        // Mirar si el importe está en la misma celda (ej: "Saldo: 5.101,33 EUR")
        const sameCellText = cell.replace(/^saldo\s*:?/i, '').trim();
        const sameCellNum = parseAmountNumber(sameCellText);
        if (sameCellNum !== null) {
          headerMetaBalance = sameCellNum;
          break;
        }

        // O en las siguientes celdas no vacías de la misma fila
        for (let c2 = c + 1; c2 < row.length; c2++) {
          const num = parseAmountNumber(row[c2]);
          if (num !== null) {
            headerMetaBalance = num;
            break;
          }
        }
        if (headerMetaBalance !== undefined) break;
      }
    }
  }

  // Priorizar el saldo explícito oficial de la cabecera si existe
  if (headerMetaBalance !== undefined) {
    detectedStatementBalance = headerMetaBalance;
    detectedStatementBalanceDate = headerMetaBalanceDate || latestTransactionDate;
  } else if (rows.length > 0) {
    // Si no había en la cabecera, usar el saldo posterior de la transacción más reciente
    for (const r of rows) {
      if (r.balanceAfter !== undefined) {
        detectedStatementBalance = r.balanceAfter;
        detectedStatementBalanceDate = r.date;
        break;
      }
    }
  }

  // Fallback si aún no se detectó
  if (detectedStatementBalance === undefined) {
    for (let r = 0; r < Math.min(rawData.length, 30); r++) {
      const row = rawData[r];
      if (!row) continue;
      for (let c = 0; c < row.length; c++) {
        const cellStr = norm(row[c]);
        if (
          cellStr.includes('saldo final') ||
          cellStr.includes('saldo al cierre') ||
          cellStr.includes('saldo de cierre') ||
          cellStr.includes('saldo actual') ||
          cellStr.includes('saldo en cuenta') ||
          cellStr === 'saldo:' ||
          cellStr === 'saldo'
        ) {
          for (let c2 = c + 1; c2 < row.length; c2++) {
            const num = parseAmountNumber(row[c2]);
            if (num !== null && Math.abs(num) < 10000000) {
              detectedStatementBalance = num;
              detectedStatementBalanceDate = latestTransactionDate;
              break;
            }
          }
          if (detectedStatementBalance !== undefined) break;
        }
      }
      if (detectedStatementBalance !== undefined) break;
    }
  }

  return {
    fileName,
    sheetName: selectedSheetName,
    headers,
    suggestedMapping,
    rows,
    totalDetected: rows.length,
    suggestedAccountId,
    rawPreviewRows,
    rawData,
    headerRowIndex,
    detectedStatementBalance,
    detectedStatementBalanceDate,
    netMovementDelta: Math.round(netMovementDelta * 100) / 100,
    latestTransactionDate
  };
}
