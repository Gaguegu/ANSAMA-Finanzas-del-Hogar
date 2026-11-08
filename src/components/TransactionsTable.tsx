import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Search, 
  Trash2, 
  Pencil,
  Lock,
  Sparkles, 
  RotateCcw, 
  Plus, 
  FileSpreadsheet,
  ArrowRightLeft,
  ArrowDownLeft,
  ArrowUpRight,
  AlertTriangle,
  CheckSquare,
  Square,
  CheckCircle2,
  X,
  Calendar,
  CalendarRange,
  Download,
  ChevronDown,
  FileText,
  Check,
  Tag,
  Building2,
  Coins,
  Filter,
  Printer
} from 'lucide-react';
import { Transaction, BankAccount, TransactionCategory, BankId, MonthClosure } from '../types';
import { formatCurrency, formatDate, formatMonthName, isMonthLocked } from '../utils/storage';
import { exportTransactionsToSpreadsheet, exportTransactionsToPdf } from '../utils/exportTransactions';
import { normalizeConceptForMatching, areTransactionsSimilar } from '../utils/reconciliation';

export type PeriodFilterMode = 'all' | 'single' | 'range' | 'multi' | 'custom-dates';

export interface PeriodFilterState {
  mode: PeriodFilterMode;
  singleValue: string; // 'all' | 'year-2025' | '2025-02'
  rangeStart: string;  // '2025-02'
  rangeEnd: string;    // '2025-03'
  selectedMonths: string[]; // e.g. ['2025-02', '2025-03']
  startDate: string;   // 'YYYY-MM-DD'
  endDate: string;     // 'YYYY-MM-DD'
}

export type AmountFilterOperator = 'all' | 'range' | 'greater' | 'less' | 'exact';

export interface AmountFilterState {
  operator: AmountFilterOperator;
  min?: number;
  max?: number;
  exact?: number;
}

interface TransactionsTableProps {
  transactions: Transaction[];
  accounts: BankAccount[];
  categories: TransactionCategory[];
  onDeleteTransaction: (id: string) => void;
  onOpenNewTransactionModal: () => void;
  onOpenImportModal?: () => void;
  onMoveTransactions?: (transactionIds: string[], targetAccountId: string, adjustBalances: boolean) => void;
  onBatchDeleteTransactions?: (transactionIds: string[], revertBalances: boolean) => void;
  onUpdateTransactionCategory?: (transactionId: string, newCategoryId: string, applyToSimilar?: boolean) => void;
  onBatchUpdateCategory?: (transactionIds: string[], newCategoryId: string) => void;
  onAutoReconcile?: () => { stats: { transfersMatched: number; patternsLearned: number; totalUpdated: number }; details: string[] };
  monthlyClosures?: MonthClosure[];
  onEditTransaction?: (transaction: Transaction) => void;
}

export const TransactionsTable: React.FC<TransactionsTableProps> = ({
  transactions,
  accounts,
  categories,
  onDeleteTransaction,
  onOpenNewTransactionModal,
  onOpenImportModal,
  onMoveTransactions,
  onBatchDeleteTransactions,
  onUpdateTransactionCategory,
  onBatchUpdateCategory,
  onAutoReconcile,
  monthlyClosures = [],
  onEditTransaction
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  
  // Estado flexible del filtro de Periodo (Rango, Multiselección, Mes o Año Único)
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterState>({
    mode: 'all',
    singleValue: 'all',
    rangeStart: '2025-02',
    rangeEnd: '2025-03',
    selectedMonths: [],
    startDate: '',
    endDate: ''
  });
  const [isPeriodMenuOpen, setIsPeriodMenuOpen] = useState(false);
  const [periodActiveTab, setPeriodActiveTab] = useState<'range' | 'multi' | 'single' | 'dates'>('range');
  const [tempRangeStart, setTempRangeStart] = useState('2025-02');
  const [tempRangeEnd, setTempRangeEnd] = useState('2025-03');
  const [tempSelectedMonths, setTempSelectedMonths] = useState<string[]>([]);
  const [tempStartDate, setTempStartDate] = useState('');
  const [tempEndDate, setTempEndDate] = useState('');
  const periodMenuRef = useRef<HTMLDivElement>(null);

  const [filterAccount, setFilterAccount] = useState<string>('all');
  const [filterType, setFilterType] = useState<'all' | 'expense' | 'income'>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');

  // Estado del Filtro por Importe
  const [amountFilter, setAmountFilter] = useState<AmountFilterState>({ operator: 'all' });
  const [isAmountMenuOpen, setIsAmountMenuOpen] = useState(false);
  const [tempAmountOperator, setTempAmountOperator] = useState<AmountFilterOperator>('range');
  const [tempAmountMin, setTempAmountMin] = useState<string>('');
  const [tempAmountMax, setTempAmountMax] = useState<string>('');
  const [tempAmountExact, setTempAmountExact] = useState<string>('');
  const amountMenuRef = useRef<HTMLDivElement>(null);

  // Selección múltiple para traslados o borrado por lotes
  const [selectedTxIds, setSelectedTxIds] = useState<Set<string>>(new Set());
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
  const [targetAccountIdForMove, setTargetAccountIdForMove] = useState<string>('');
  const [adjustBalancesOnMove, setAdjustBalancesOnMove] = useState(true);

  // Estado de descarga / exportación de movimientos
  const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState(false);
  const [downloadToast, setDownloadToast] = useState<string | null>(null);
  const downloadMenuRef = useRef<HTMLDivElement>(null);

  // Estados para auto-reconciliación y propagación de categorías
  const [reconcileFeedback, setReconcileFeedback] = useState<{ title: string; count: number; details: string[] } | null>(null);
  const [propagateModalData, setPropagateModalData] = useState<{ 
    tx: Transaction; 
    newCatId: string; 
    similarCount: number;
    filteredMatchingIds?: string[];
  } | null>(null);
  const [isBatchCategoryModalOpen, setIsBatchCategoryModalOpen] = useState(false);
  const [batchTargetCategoryId, setBatchTargetCategoryId] = useState('');

  // Cerrar menús al hacer clic fuera
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(event.target as Node)) {
        setIsDownloadMenuOpen(false);
      }
      if (periodMenuRef.current && !periodMenuRef.current.contains(event.target as Node)) {
        setIsPeriodMenuOpen(false);
      }
      if (amountMenuRef.current && !amountMenuRef.current.contains(event.target as Node)) {
        setIsAmountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const accountMap = useMemo(() => {
    const map = new Map<string, BankAccount>();
    accounts.forEach((a) => map.set(a.id, a));
    transactions.forEach((tx) => {
      if (!map.has(tx.accountId)) {
        const lower = tx.accountId.toLowerCase();
        let bId: BankId = 'other';
        let bName = 'Otras Entidades';
        let color = '#64748b';
        if (lower.includes('bankinter')) {
          bId = 'bankinter';
          bName = 'Bankinter';
          color = '#FF6000';
        } else if (lower.includes('trade') || lower.includes('tr')) {
          bId = 'traderepublic';
          bName = 'Trade Republic';
          color = '#111827';
        } else if (lower.includes('openbank')) {
          bId = 'openbank';
          bName = 'Openbank';
          color = '#FD5300';
        } else if (lower.includes('bbva')) {
          bId = 'bbva';
          bName = 'BBVA';
          color = '#004481';
        } else if (lower.includes('santander')) {
          bId = 'santander';
          bName = 'Santander';
          color = '#EC0000';
        } else if (lower.includes('ing')) {
          bId = 'ing';
          bName = 'ING Direct';
          color = '#FF6200';
        }
        map.set(tx.accountId, {
          id: tx.accountId,
          bankId: bId,
          bankName: bName,
          accountName: `${bName} (${tx.accountId.replace('acc-', '')})`,
          accountNumberMasked: '•• ' + tx.accountId.slice(-4),
          iban: '',
          type: 'checking',
          balance: 0,
          balanceDate: '',
          currency: 'EUR',
          lastSynced: '',
          color,
          textColor: '#ffffff',
          bgLight: '#f8fafc',
          borderColor: color
        });
      }
    });
    return map;
  }, [accounts, transactions]);

  // Estructura organizada de Cuentas agrupadas por Entidad Bancaria
  const accountsByBank = useMemo(() => {
    const txCountByAcc = new Map<string, number>();
    transactions.forEach((tx) => {
      txCountByAcc.set(tx.accountId, (txCountByAcc.get(tx.accountId) || 0) + 1);
    });

    const groups = new Map<string, { bankId: string; bankName: string; totalTxCount: number; accounts: Array<{ account: BankAccount; txCount: number }> }>();

    // 1. Cuentas explícitamente registradas en el estado
    accounts.forEach((acc) => {
      const bId = acc.bankId || 'other';
      if (!groups.has(bId)) {
        groups.set(bId, {
          bankId: bId,
          bankName: acc.bankName || 'Otras Entidades',
          totalTxCount: 0,
          accounts: []
        });
      }
      const g = groups.get(bId)!;
      const count = txCountByAcc.get(acc.id) || 0;
      g.accounts.push({ account: acc, txCount: count });
      g.totalTxCount += count;
    });

    // 2. Cuentas detectadas en los movimientos que no estuvieran en la lista
    transactions.forEach((tx) => {
      if (!accountMap.has(tx.accountId)) {
        const lower = tx.accountId.toLowerCase();
        let bId: BankId = 'other';
        let bName = 'Otras Entidades';
        if (lower.includes('bankinter')) {
          bId = 'bankinter';
          bName = 'Bankinter';
        } else if (lower.includes('trade') || lower.includes('tr')) {
          bId = 'traderepublic';
          bName = 'Trade Republic';
        } else if (lower.includes('openbank')) {
          bId = 'openbank';
          bName = 'Openbank';
        } else if (lower.includes('bbva')) {
          bId = 'bbva';
          bName = 'BBVA';
        } else if (lower.includes('santander')) {
          bId = 'santander';
          bName = 'Santander';
        } else if (lower.includes('ing')) {
          bId = 'ing';
          bName = 'ING Direct';
        }

        if (!groups.has(bId)) {
          groups.set(bId, {
            bankId: bId,
            bankName: bName,
            totalTxCount: 0,
            accounts: []
          });
        }
        const g = groups.get(bId)!;
        if (!g.accounts.some(a => a.account.id === tx.accountId)) {
          const count = txCountByAcc.get(tx.accountId) || 0;
          g.accounts.push({
            account: {
              id: tx.accountId,
              bankId: bId,
              bankName: bName,
              accountName: `${bName} (${tx.accountId.replace('acc-', '')})`,
              accountNumberMasked: '•• ' + tx.accountId.slice(-4),
              iban: '',
              type: 'checking',
              balance: 0,
              balanceDate: '',
              currency: 'EUR',
              lastSynced: '',
              color: '#0E6A3B',
              textColor: '#ffffff',
              bgLight: '#f8fafc',
              borderColor: '#0E6A3B'
            },
            txCount: count
          });
          g.totalTxCount += count;
        }
      }
    });

    return Array.from(groups.values()).sort((a, b) => b.totalTxCount - a.totalTxCount);
  }, [accounts, transactions, accountMap]);

  // Etiqueta legible del filtro de cuenta o banco activo
  const activeAccountLabel = useMemo(() => {
    if (filterAccount === 'all') return 'Todas las Cuentas y Bancos';
    if (filterAccount.startsWith('bank:')) {
      const bId = filterAccount.replace('bank:', '');
      const g = accountsByBank.find((item) => item.bankId === bId || item.bankName.toLowerCase() === bId.toLowerCase());
      return g ? `Banco: ${g.bankName}` : `Banco: ${bId}`;
    }
    if (filterAccount.startsWith('acc:')) {
      const accId = filterAccount.replace('acc:', '');
      const acc = accountMap.get(accId);
      return acc ? `${acc.bankName} (${acc.accountName})` : 'Cuenta seleccionada';
    }
    const acc = accountMap.get(filterAccount);
    if (acc) return `${acc.bankName} (${acc.accountName})`;
    const g = accountsByBank.find((item) => item.bankId === filterAccount);
    if (g) return `Banco: ${g.bankName}`;
    return 'Cuenta seleccionada';
  }, [filterAccount, accountsByBank, accountMap]);

  // Lista ordenada de periodos disponibles (Años completos y Meses específicos con movimientos reales)
  // Estrictamente desde 2025 en adelante (2025, 2026, 2027, 2028, 2029, 2030)
  // Descartando cualquier año antiguo o erróneo (< 2025) y garantizando los años futuros (2026 en adelante)
  const availablePeriods = useMemo(() => {
    const monthSet = new Set<string>();
    const yearSet = new Set<string>();

    // Garantizar que los años del ciclo fiscal y los ejercicios futuros (hasta 2030) siempre estén disponibles
    for (let yr = 2025; yr <= 2030; yr++) {
      yearSet.add(String(yr));
    }

    transactions.forEach((tx) => {
      if (tx.date && tx.date.length >= 7) {
        const y = parseInt(tx.date.substring(0, 4), 10);
        // Descartar fechas antiguas o corruptas (< 2025)
        if (!isNaN(y) && y >= 2025 && y <= 2030) {
          monthSet.add(tx.date.substring(0, 7));
          yearSet.add(tx.date.substring(0, 4));
        }
      }
    });

    return {
      months: Array.from(monthSet).sort().reverse(),
      years: Array.from(yearSet).sort().reverse()
    };
  }, [transactions]);

  // Lista de meses seleccionables: estrictamente desde 2025 en adelante (2025 a 2030)
  // Incluye siempre los años futuros para poder operar el próximo año y descarta cualquier año antiguo (< 2025)
  const selectableMonthsList = useMemo(() => {
    const txCountByYear = new Map<number, number>();
    const txCountByMonth = new Map<string, number>();

    transactions.forEach((tx) => {
      if (tx.date && tx.date.length >= 7) {
        const y = parseInt(tx.date.substring(0, 4), 10);
        if (!isNaN(y) && y >= 2025 && y <= 2030) {
          txCountByYear.set(y, (txCountByYear.get(y) || 0) + 1);
          const ym = tx.date.substring(0, 7);
          txCountByMonth.set(ym, (txCountByMonth.get(ym) || 0) + 1);
        }
      }
    });

    // Años activos: estrictamente desde 2025 hasta 2030 (garantizados para operar en años futuros)
    const activeYears = new Set<number>();
    for (let yr = 2025; yr <= 2030; yr++) {
      activeYears.add(yr);
    }

    const sortedYears = Array.from(activeYears).sort((a, b) => b - a);
    const months: { value: string; label: string; year: number; monthNum: number; shortName: string; txCount: number }[] = [];
    const monthNamesShort = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

    sortedYears.forEach((y) => {
      for (let m = 12; m >= 1; m--) {
        const mStr = String(m).padStart(2, '0');
        const val = `${y}-${mStr}`;
        const count = txCountByMonth.get(val) || 0;
        months.push({
          value: val,
          label: count > 0 ? `${formatMonthName(val)} (${count})` : formatMonthName(val),
          year: y,
          monthNum: m,
          shortName: monthNamesShort[m - 1],
          txCount: count
        });
      }
    });

    return months;
  }, [transactions]);

  // Meses agrupados por año para multiselección rápida
  const monthsByYear = useMemo(() => {
    const map = new Map<number, typeof selectableMonthsList>();
    selectableMonthsList.forEach((m) => {
      if (!map.has(m.year)) {
        map.set(m.year, []);
      }
      map.get(m.year)!.push(m);
    });
    map.forEach((list) => {
      list.sort((a, b) => a.monthNum - b.monthNum);
    });
    return Array.from(map.entries()).sort((a, b) => b[0] - a[0]);
  }, [selectableMonthsList]);

  // Etiqueta legible del periodo actualmente seleccionado
  const periodLabel = useMemo(() => {
    if (periodFilter.mode === 'all') {
      return 'Todos los Meses y Años';
    }
    if (periodFilter.mode === 'single') {
      if (periodFilter.singleValue === 'all') return 'Todos los Meses y Años';
      if (periodFilter.singleValue.startsWith('year-')) {
        return `Año Completo ${periodFilter.singleValue.replace('year-', '')}`;
      }
      return formatMonthName(periodFilter.singleValue);
    }
    if (periodFilter.mode === 'range') {
      const minM = periodFilter.rangeStart < periodFilter.rangeEnd ? periodFilter.rangeStart : periodFilter.rangeEnd;
      const maxM = periodFilter.rangeStart > periodFilter.rangeEnd ? periodFilter.rangeStart : periodFilter.rangeEnd;
      if (minM === maxM) return formatMonthName(minM);
      return `${formatMonthName(minM)} a ${formatMonthName(maxM)}`;
    }
    if (periodFilter.mode === 'multi') {
      if (periodFilter.selectedMonths.length === 0) return 'Ningún mes seleccionado';
      if (periodFilter.selectedMonths.length === 1) {
        return formatMonthName(periodFilter.selectedMonths[0]);
      }
      if (periodFilter.selectedMonths.length === 2) {
        const sorted = [...periodFilter.selectedMonths].sort();
        return `${formatMonthName(sorted[0])} y ${formatMonthName(sorted[1])}`;
      }
      return `${periodFilter.selectedMonths.length} meses seleccionados`;
    }
    if (periodFilter.mode === 'custom-dates') {
      const s = periodFilter.startDate ? formatDate(periodFilter.startDate) : 'Inicio';
      const e = periodFilter.endDate ? formatDate(periodFilter.endDate) : 'Hoy';
      return `${s} al ${e}`;
    }
    return 'Todos los Meses y Años';
  }, [periodFilter]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, TransactionCategory>();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);

  // Filter transactions
  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      // Search query
      if (searchQuery.trim() !== '') {
        const query = searchQuery.toLowerCase();
        const matchesTitle = tx.title.toLowerCase().includes(query);
        const matchesNote = tx.note?.toLowerCase().includes(query);
        const matchesAmount = tx.amount.toString().includes(query);
        if (!matchesTitle && !matchesNote && !matchesAmount) return false;
      }

      // Filter by Period
      if (periodFilter.mode === 'single') {
        if (periodFilter.singleValue !== 'all') {
          if (periodFilter.singleValue.startsWith('year-')) {
            const y = periodFilter.singleValue.replace('year-', '');
            if (!tx.date.startsWith(y)) return false;
          } else {
            if (!tx.date.startsWith(periodFilter.singleValue)) return false;
          }
        }
      } else if (periodFilter.mode === 'range') {
        const minM = periodFilter.rangeStart < periodFilter.rangeEnd ? periodFilter.rangeStart : periodFilter.rangeEnd;
        const maxM = periodFilter.rangeStart > periodFilter.rangeEnd ? periodFilter.rangeStart : periodFilter.rangeEnd;
        const txMonth = tx.date.substring(0, 7);
        if (txMonth < minM || txMonth > maxM) return false;
      } else if (periodFilter.mode === 'multi') {
        if (periodFilter.selectedMonths.length > 0) {
          const txMonth = tx.date.substring(0, 7);
          if (!periodFilter.selectedMonths.includes(txMonth)) return false;
        }
      } else if (periodFilter.mode === 'custom-dates') {
        if (periodFilter.startDate && tx.date < periodFilter.startDate) return false;
        if (periodFilter.endDate && tx.date > periodFilter.endDate) return false;
      }

      // Filter by type
      if (filterType !== 'all' && tx.type !== filterType) return false;

      // Filter by account or bank
      if (filterAccount !== 'all') {
        const account = accountMap.get(tx.accountId);
        const txAccLower = (tx.accountId || '').toLowerCase();
        const accBankIdLower = (account?.bankId || '').toLowerCase();
        const accBankNameLower = (account?.bankName || '').toLowerCase();

        if (filterAccount.startsWith('bank:')) {
          const targetBank = filterAccount.replace('bank:', '').toLowerCase().trim();
          const matchesBank = 
            accBankIdLower === targetBank ||
            accBankNameLower === targetBank ||
            accBankNameLower.includes(targetBank) ||
            targetBank.includes(accBankNameLower) ||
            txAccLower === targetBank ||
            txAccLower.includes(targetBank);
          if (!matchesBank) return false;
        } else if (filterAccount.startsWith('acc:')) {
          const targetAccId = filterAccount.replace('acc:', '').trim();
          if (tx.accountId !== targetAccId) return false;
        } else {
          const target = filterAccount.toLowerCase().trim();
          const matches =
            tx.accountId === filterAccount ||
            txAccLower.includes(target) ||
            accBankIdLower === target ||
            accBankNameLower === target ||
            accBankNameLower.includes(target);
          if (!matches) return false;
        }
      }

      // Filter by category
      if (filterCategory !== 'all' && tx.categoryId !== filterCategory) return false;

      // Filter by amount
      if (amountFilter.operator !== 'all') {
        const val = tx.amount;
        if (amountFilter.operator === 'range') {
          if (amountFilter.min !== undefined && val < amountFilter.min) return false;
          if (amountFilter.max !== undefined && val > amountFilter.max) return false;
        } else if (amountFilter.operator === 'greater') {
          if (amountFilter.min !== undefined && val < amountFilter.min) return false;
        } else if (amountFilter.operator === 'less') {
          if (amountFilter.max !== undefined && val > amountFilter.max) return false;
        } else if (amountFilter.operator === 'exact') {
          if (amountFilter.exact !== undefined && Math.abs(val - amountFilter.exact) > 0.05) return false;
        }
      }

      return true;
    });
  }, [transactions, searchQuery, periodFilter, filterType, filterAccount, filterCategory, accountMap, amountFilter]);

  // Resumen contable de la selección filtrada
  const filteredStats = useMemo(() => {
    const inc = filteredTransactions
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + t.amount, 0);
    const exp = filteredTransactions
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + t.amount, 0);

    return {
      income: Math.round(inc * 100) / 100,
      expense: Math.round(exp * 100) / 100,
      net: Math.round((inc - exp) * 100) / 100,
      incomeCount: filteredTransactions.filter((t) => t.type === 'income').length,
      expenseCount: filteredTransactions.filter((t) => t.type === 'expense').length
    };
  }, [filteredTransactions]);

  const amountLabel = useMemo(() => {
    if (amountFilter.operator === 'all') return 'Importe: Todos';
    if (amountFilter.operator === 'range') {
      if (amountFilter.min !== undefined && amountFilter.max !== undefined) {
        return `${amountFilter.min}€ - ${amountFilter.max}€`;
      }
      if (amountFilter.min !== undefined) return `≥ ${amountFilter.min} €`;
      if (amountFilter.max !== undefined) return `≤ ${amountFilter.max} €`;
    }
    if (amountFilter.operator === 'greater') {
      return `> ${amountFilter.min} €`;
    }
    if (amountFilter.operator === 'less') {
      return `< ${amountFilter.max} €`;
    }
    if (amountFilter.operator === 'exact') {
      return `= ${amountFilter.exact} €`;
    }
    return 'Importe';
  }, [amountFilter]);

  const hasActiveFilters = 
    searchQuery !== '' || 
    periodFilter.mode !== 'all' || 
    filterAccount !== 'all' || 
    filterType !== 'all' || 
    filterCategory !== 'all' ||
    amountFilter.operator !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setPeriodFilter({
      mode: 'all',
      singleValue: 'all',
      rangeStart: '2025-02',
      rangeEnd: '2025-03',
      selectedMonths: [],
      startDate: '',
      endDate: ''
    });
    setFilterAccount('all');
    setFilterType('all');
    setFilterCategory('all');
    setAmountFilter({ operator: 'all' });
  };

  // Manejadores para abrir y aplicar periodos
  const handleOpenPeriodMenu = () => {
    setTempRangeStart(periodFilter.rangeStart || '2025-02');
    setTempRangeEnd(periodFilter.rangeEnd || '2025-03');
    setTempSelectedMonths(periodFilter.selectedMonths.length > 0 ? periodFilter.selectedMonths : ['2025-02', '2025-03']);
    setTempStartDate(periodFilter.startDate || '');
    setTempEndDate(periodFilter.endDate || '');
    if (periodFilter.mode === 'range') setPeriodActiveTab('range');
    else if (periodFilter.mode === 'multi') setPeriodActiveTab('multi');
    else if (periodFilter.mode === 'custom-dates') setPeriodActiveTab('dates');
    else setPeriodActiveTab('range');
    setIsPeriodMenuOpen(true);
  };

  const handleApplyRange = (start?: string, end?: string) => {
    const s = start || tempRangeStart;
    const e = end || tempRangeEnd;
    const minM = s < e ? s : e;
    const maxM = s > e ? s : e;
    setPeriodFilter({
      mode: 'range',
      singleValue: 'all',
      rangeStart: minM,
      rangeEnd: maxM,
      selectedMonths: [],
      startDate: '',
      endDate: ''
    });
    setIsPeriodMenuOpen(false);
  };

  const handleApplyMulti = (months?: string[]) => {
    const mList = months || tempSelectedMonths;
    if (mList.length === 0) {
      setPeriodFilter({
        mode: 'all',
        singleValue: 'all',
        rangeStart: '2025-02',
        rangeEnd: '2025-03',
        selectedMonths: [],
        startDate: '',
        endDate: ''
      });
    } else {
      setPeriodFilter({
        mode: 'multi',
        singleValue: 'all',
        rangeStart: '2025-02',
        rangeEnd: '2025-03',
        selectedMonths: [...mList].sort(),
        startDate: '',
        endDate: ''
      });
    }
    setIsPeriodMenuOpen(false);
  };

  const handleToggleMonthInMulti = (monthVal: string) => {
    setTempSelectedMonths((prev) => {
      if (prev.includes(monthVal)) {
        return prev.filter((m) => m !== monthVal);
      } else {
        return [...prev, monthVal];
      }
    });
  };

  const handleApplySingle = (val: string) => {
    if (val === 'all') {
      setPeriodFilter({
        mode: 'all',
        singleValue: 'all',
        rangeStart: '2025-02',
        rangeEnd: '2025-03',
        selectedMonths: [],
        startDate: '',
        endDate: ''
      });
    } else {
      setPeriodFilter({
        mode: 'single',
        singleValue: val,
        rangeStart: '2025-02',
        rangeEnd: '2025-03',
        selectedMonths: [],
        startDate: '',
        endDate: ''
      });
    }
    setIsPeriodMenuOpen(false);
  };

  const handleApplyCustomDates = () => {
    setPeriodFilter({
      mode: 'custom-dates',
      singleValue: 'all',
      rangeStart: '2025-02',
      rangeEnd: '2025-03',
      selectedMonths: [],
      startDate: tempStartDate,
      endDate: tempEndDate
    });
    setIsPeriodMenuOpen(false);
  };

  const handleResetPeriodToAll = () => {
    setPeriodFilter({
      mode: 'all',
      singleValue: 'all',
      rangeStart: '2025-02',
      rangeEnd: '2025-03',
      selectedMonths: [],
      startDate: '',
      endDate: ''
    });
    setIsPeriodMenuOpen(false);
  };

  // Manejadores para abrir y aplicar filtro de importe
  const handleOpenAmountMenu = () => {
    if (amountFilter.operator === 'range') {
      setTempAmountOperator('range');
      setTempAmountMin(amountFilter.min !== undefined ? amountFilter.min.toString() : '');
      setTempAmountMax(amountFilter.max !== undefined ? amountFilter.max.toString() : '');
    } else if (amountFilter.operator === 'greater') {
      setTempAmountOperator('greater');
      setTempAmountMin(amountFilter.min !== undefined ? amountFilter.min.toString() : '');
    } else if (amountFilter.operator === 'less') {
      setTempAmountOperator('less');
      setTempAmountMax(amountFilter.max !== undefined ? amountFilter.max.toString() : '');
    } else if (amountFilter.operator === 'exact') {
      setTempAmountOperator('exact');
      setTempAmountExact(amountFilter.exact !== undefined ? amountFilter.exact.toString() : '');
    } else {
      setTempAmountOperator('range');
      setTempAmountMin('');
      setTempAmountMax('');
    }
    setIsAmountMenuOpen(true);
  };

  const handleApplyCustomAmount = () => {
    if (tempAmountOperator === 'range') {
      const minNum = tempAmountMin.trim() !== '' ? parseFloat(tempAmountMin.replace(',', '.')) : undefined;
      const maxNum = tempAmountMax.trim() !== '' ? parseFloat(tempAmountMax.replace(',', '.')) : undefined;
      if (minNum === undefined && maxNum === undefined) {
        setAmountFilter({ operator: 'all' });
      } else {
        setAmountFilter({
          operator: 'range',
          min: minNum !== undefined && !isNaN(minNum) ? minNum : undefined,
          max: maxNum !== undefined && !isNaN(maxNum) ? maxNum : undefined
        });
      }
    } else if (tempAmountOperator === 'greater') {
      const minNum = tempAmountMin.trim() !== '' ? parseFloat(tempAmountMin.replace(',', '.')) : undefined;
      if (minNum === undefined || isNaN(minNum)) {
        setAmountFilter({ operator: 'all' });
      } else {
        setAmountFilter({ operator: 'greater', min: minNum });
      }
    } else if (tempAmountOperator === 'less') {
      const maxNum = tempAmountMax.trim() !== '' ? parseFloat(tempAmountMax.replace(',', '.')) : undefined;
      if (maxNum === undefined || isNaN(maxNum)) {
        setAmountFilter({ operator: 'all' });
      } else {
        setAmountFilter({ operator: 'less', max: maxNum });
      }
    } else if (tempAmountOperator === 'exact') {
      const exNum = tempAmountExact.trim() !== '' ? parseFloat(tempAmountExact.replace(',', '.')) : undefined;
      if (exNum === undefined || isNaN(exNum)) {
        setAmountFilter({ operator: 'all' });
      } else {
        setAmountFilter({ operator: 'exact', exact: exNum });
      }
    }
    setIsAmountMenuOpen(false);
  };

  const handleApplyPresetAmount = (preset: 'less50' | '50-200' | '200-600' | '600-1500' | 'more1500' | 'all') => {
    if (preset === 'all') {
      setAmountFilter({ operator: 'all' });
    } else if (preset === 'less50') {
      setAmountFilter({ operator: 'less', max: 50 });
    } else if (preset === '50-200') {
      setAmountFilter({ operator: 'range', min: 50, max: 200 });
    } else if (preset === '200-600') {
      setAmountFilter({ operator: 'range', min: 200, max: 600 });
    } else if (preset === '600-1500') {
      setAmountFilter({ operator: 'range', min: 600, max: 1500 });
    } else if (preset === 'more1500') {
      setAmountFilter({ operator: 'greater', min: 1500 });
    }
    setIsAmountMenuOpen(false);
  };

  // Manejadores de selección
  const toggleSelectTx = (id: string) => {
    setSelectedTxIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const isAllFilteredSelected = filteredTransactions.length > 0 && filteredTransactions.every((tx) => selectedTxIds.has(tx.id));

  const toggleSelectAllFiltered = () => {
    if (isAllFilteredSelected) {
      setSelectedTxIds((prev) => {
        const next = new Set(prev);
        filteredTransactions.forEach((tx) => next.delete(tx.id));
        return next;
      });
    } else {
      setSelectedTxIds((prev) => {
        const next = new Set(prev);
        filteredTransactions.forEach((tx) => next.add(tx.id));
        return next;
      });
    }
  };

  const handleOpenMoveModal = () => {
    if (selectedTxIds.size === 0) return;
    // Seleccionar por defecto la primera cuenta distinta
    const firstSelected = transactions.find((t) => selectedTxIds.has(t.id));
    const altAccount = accounts.find((a) => a.id !== firstSelected?.accountId);
    setTargetAccountIdForMove(altAccount ? altAccount.id : (accounts[0]?.id || ''));
    setIsMoveModalOpen(true);
  };

  const handleConfirmMove = () => {
    if (!onMoveTransactions || !targetAccountIdForMove || selectedTxIds.size === 0) return;
    const selectedList = transactions.filter((t) => selectedTxIds.has(t.id));
    const lockedCount = selectedList.filter((t) => isMonthLocked(t.date.substring(0, 7), monthlyClosures)).length;
    const movableIds = selectedList
      .filter((t) => !isMonthLocked(t.date.substring(0, 7), monthlyClosures))
      .map((t) => t.id);

    if (movableIds.length === 0) {
      alert('Todos los movimientos seleccionados pertenecen a meses blindados contablemente. No se pueden mover.');
      return;
    }

    if (lockedCount > 0) {
      alert(`Atención: ${lockedCount} movimiento(s) pertenecen a meses cerrados y blindados y permanecerán intactos. Se moverán únicamente los ${movableIds.length} movimiento(s) de meses abiertos.`);
    }

    onMoveTransactions(movableIds, targetAccountIdForMove, adjustBalancesOnMove);
    setSelectedTxIds(new Set());
    setIsMoveModalOpen(false);
  };

  const handleBatchDelete = () => {
    if (!onBatchDeleteTransactions || selectedTxIds.size === 0) return;
    const selectedList = transactions.filter((t) => selectedTxIds.has(t.id));
    const lockedCount = selectedList.filter((t) => isMonthLocked(t.date.substring(0, 7), monthlyClosures)).length;
    const deletableIds = selectedList
      .filter((t) => !isMonthLocked(t.date.substring(0, 7), monthlyClosures))
      .map((t) => t.id);

    if (deletableIds.length === 0) {
      alert('Todos los movimientos seleccionados pertenecen a meses cerrados y blindados contablemente. Están protegidos contra borrado.');
      return;
    }

    if (lockedCount > 0) {
      if (!confirm(`De los ${selectedList.length} movimientos seleccionados, ${lockedCount} pertenecen a periodos blindados y se mantendrán protegidos. ¿Deseas eliminar los ${deletableIds.length} movimientos de meses abiertos?`)) {
        return;
      }
    } else {
      if (!confirm(`¿Estás seguro de que deseas eliminar ${deletableIds.length} movimiento(s) seleccionados? Se restaurarán los saldos en las cuentas.`)) {
        return;
      }
    }

    onBatchDeleteTransactions(deletableIds, true);
    setSelectedTxIds(new Set());
  };

  // Cambio de categoría individual con detección de movimientos idénticos en otros meses
  const handleCategoryChange = (tx: Transaction, newCatId: string) => {
    if (!onUpdateTransactionCategory || tx.categoryId === newCatId) return;

    const similarTxs = transactions.filter(
      (t) => t.id !== tx.id && areTransactionsSimilar(tx, t)
    );

    // Movimientos que coinciden y que están actualmente en el filtro visible de la pantalla
    const filteredMatching = filteredTransactions.filter(
      (t) => t.id === tx.id || areTransactionsSimilar(tx, t)
    );
    const filteredMatchingIds = filteredMatching.map((t) => t.id);

    // Mostramos siempre la ventana de confirmación inteligente para que el usuario pueda decidir
    // si desea aplicarlo solo a este apunte, solo a los filtrados, o a todos los similares
    setPropagateModalData({
      tx,
      newCatId,
      similarCount: similarTxs.length,
      filteredMatchingIds: (filteredMatchingIds.length > 1 && filteredMatchingIds.length < similarTxs.length + 1) ? filteredMatchingIds : undefined
    });
  };

  const handleConfirmPropagate = (applyToSimilar: boolean) => {
    if (!propagateModalData || !onUpdateTransactionCategory) return;
    onUpdateTransactionCategory(propagateModalData.tx.id, propagateModalData.newCatId, applyToSimilar);
    setPropagateModalData(null);
  };

  // Asignar categoría por lotes a los seleccionados
  const handleApplyBatchCategory = () => {
    if (!onBatchUpdateCategory || !batchTargetCategoryId || selectedTxIds.size === 0) return;
    onBatchUpdateCategory(Array.from(selectedTxIds), batchTargetCategoryId);
    setIsBatchCategoryModalOpen(false);
    setBatchTargetCategoryId('');
    setSelectedTxIds(new Set());
  };

  // Ejecución de auto-reconciliación y corrección de traspasos
  const handleRunAutoReconcile = () => {
    if (!onAutoReconcile) return;
    const result = onAutoReconcile();
    if (result.stats.totalUpdated > 0) {
      setReconcileFeedback({
        title: `¡Reconciliación completada! Se han actualizado ${result.stats.totalUpdated} movimientos (${result.stats.transfersMatched} traspasos emparejados entre cuentas registradas y ${result.stats.patternsLearned} movimientos asignados por aprendizaje recurrente).`,
        count: result.stats.totalUpdated,
        details: result.details
      });
    } else {
      setReconcileFeedback({
        title: 'Todos los movimientos y traspasos entre tus cuentas registradas ya se encuentran perfectamente clasificados.',
        count: 0,
        details: []
      });
    }
  };

  // Descarga de movimientos en PDF, Excel o CSV
  const handleExportPdfFiltered = () => {
    const filterLabel = periodFilter.mode !== 'all' ? periodLabel : 'Todos los periodos';
    const bankOrAccLabel = filterAccount !== 'all' ? activeAccountLabel : undefined;
    const sanitizedPeriod = periodFilter.mode !== 'all' 
      ? `_${periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 30)}` 
      : '';

    const { filename, count } = exportTransactionsToPdf(
      filteredTransactions,
      accounts,
      categories,
      {
        filterLabel,
        bankLabel: bankOrAccLabel,
        customFilename: filterAccount !== 'all' ? `ANSAMA_${activeAccountLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}${sanitizedPeriod}` : `ANSAMA_Extracto${sanitizedPeriod}`
      }
    );

    setIsDownloadMenuOpen(false);
    setDownloadToast(`Generado extracto PDF con ${count} movimiento(s): ${filename}`);
    setTimeout(() => setDownloadToast(null), 5000);
  };

  const handleExportPdfAll = () => {
    const { filename, count } = exportTransactionsToPdf(
      transactions,
      accounts,
      categories,
      {
        filterLabel: 'Historico_Completo',
        customFilename: 'ANSAMA_Extracto_Completo'
      }
    );

    setIsDownloadMenuOpen(false);
    setDownloadToast(`Generado extracto PDF con todos los ${count} movimientos: ${filename}`);
    setTimeout(() => setDownloadToast(null), 5000);
  };

  const handleExportPdfSelected = () => {
    const selectedList = transactions.filter((t) => selectedTxIds.has(t.id));
    if (selectedList.length === 0) return;

    const { filename, count } = exportTransactionsToPdf(
      selectedList,
      accounts,
      categories,
      {
        filterLabel: 'Seleccionados',
        customFilename: 'ANSAMA_Extracto_Seleccionados'
      }
    );

    setDownloadToast(`Generado extracto PDF con ${count} movimiento(s) seleccionados: ${filename}`);
    setTimeout(() => setDownloadToast(null), 5000);
  };

  const handleExportFiltered = (format: 'xlsx' | 'csv') => {
    const filterLabel = periodFilter.mode !== 'all' ? periodLabel : 'Todos los periodos';
    const bankOrAccLabel = filterAccount !== 'all' ? activeAccountLabel : undefined;
    const sanitizedPeriod = periodFilter.mode !== 'all' 
      ? `_${periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 30)}` 
      : '';

    const { filename, count } = exportTransactionsToSpreadsheet(
      filteredTransactions,
      accounts,
      categories,
      format,
      {
        filterLabel,
        bankLabel: bankOrAccLabel,
        customFilename: filterAccount !== 'all' ? `ANSAMA_${activeAccountLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}${sanitizedPeriod}` : `ANSAMA_Movimientos${sanitizedPeriod}`
      }
    );

    setIsDownloadMenuOpen(false);
    setDownloadToast(`Descargados ${count} movimiento(s) en ${filename}`);
    setTimeout(() => setDownloadToast(null), 5000);
  };

  const handleExportAll = (format: 'xlsx' | 'csv') => {
    const { filename, count } = exportTransactionsToSpreadsheet(
      transactions,
      accounts,
      categories,
      format,
      {
        filterLabel: 'Historico_Completo',
        customFilename: 'ANSAMA_Historico_Completo'
      }
    );

    setIsDownloadMenuOpen(false);
    setDownloadToast(`Descargados ${count} movimientos en ${filename}`);
    setTimeout(() => setDownloadToast(null), 5000);
  };

  const handleExportSelected = (format: 'xlsx' | 'csv') => {
    const selectedList = transactions.filter((t) => selectedTxIds.has(t.id));
    if (selectedList.length === 0) return;

    const { filename, count } = exportTransactionsToSpreadsheet(
      selectedList,
      accounts,
      categories,
      format,
      {
        filterLabel: 'Seleccionados',
        customFilename: 'ANSAMA_Movimientos_Seleccionados'
      }
    );

    setDownloadToast(`Descargados ${count} movimiento(s) seleccionados en ${filename}`);
    setTimeout(() => setDownloadToast(null), 5000);
  };

  // Imprimir exclusivamente el historial filtrado de movimientos
  const handlePrintTransactions = () => {
    const originalTitle = document.title;
    const filterSuffix = periodLabel && periodLabel !== 'Todos los periodos' ? ` - ${periodLabel}` : '';
    document.title = `ANSAMA - Movimientos${filterSuffix}`;
    document.body.setAttribute('data-print-mode', 'transactions');
    const cleanup = () => {
      document.title = originalTitle;
      document.body.removeAttribute('data-print-mode');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 2000);
  };

  return (
    <div id="section-transactions" className="bg-white rounded-2xl border-2 border-emerald-600/35 shadow-sm ring-1 ring-emerald-950/5 p-5 sm:p-6 space-y-4">
      
      {/* Printable Header for Transactions (Visible ONLY on print) */}
      <div className="hidden print:block mb-4 pb-3 border-b-2 border-zinc-950 print-only">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[10px] font-black uppercase tracking-widest text-zinc-500">ANSAMA • Finanzas del Hogar</div>
            <h2 className="text-lg font-black text-zinc-950 uppercase mt-0.5">Extracto Consolidado de Movimientos</h2>
            <div className="text-xs text-zinc-700 mt-1">
              <span>Periodo: <strong>{periodLabel}</strong></span> • <span>Entidad: <strong>{activeAccountLabel}</strong></span>
              {filterType !== 'all' && <span> • Flujo: <strong>{filterType === 'expense' ? 'Solo Gastos' : 'Solo Ingresos'}</strong></span>}
            </div>
          </div>
          <div className="text-right text-xs text-zinc-600">
            <div>Fecha: <strong>{new Date().toLocaleDateString('es-ES')}</strong></div>
            <div className="font-bold text-zinc-900 mt-0.5">{filteredTransactions.length} movimientos</div>
          </div>
        </div>
        {/* Resumen impreso de totales */}
        <div className="grid grid-cols-3 gap-2 mt-3 pt-2 border-t border-zinc-200 text-center text-xs">
          <div className="p-1.5 border border-zinc-300 rounded bg-zinc-50">
            <div className="text-[9px] uppercase tracking-wider font-bold text-zinc-600">Total Ingresos</div>
            <div className="font-black text-[#0E6A3B]">+{formatCurrency(filteredStats.income)}</div>
          </div>
          <div className="p-1.5 border border-zinc-300 rounded bg-zinc-50">
            <div className="text-[9px] uppercase tracking-wider font-bold text-zinc-600">Total Gastos</div>
            <div className="font-black text-zinc-950">-{formatCurrency(filteredStats.expense)}</div>
          </div>
          <div className="p-1.5 border border-zinc-300 rounded bg-zinc-50">
            <div className="text-[9px] uppercase tracking-wider font-bold text-zinc-600">Saldo Neto</div>
            <div className={`font-black ${filteredStats.net >= 0 ? 'text-[#0E6A3B]' : 'text-rose-700'}`}>
              {filteredStats.net >= 0 ? '+' : ''}{formatCurrency(filteredStats.net)}
            </div>
          </div>
        </div>
      </div>

      {/* Title & Action Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-emerald-100/90 print:hidden screen-only no-print filter-controls">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base sm:text-lg font-black text-zinc-950">Historial Consolidado de Movimientos</h3>
            <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-[#0E6A3B] border border-emerald-200">
              {filteredTransactions.length} registros
            </span>
          </div>
          <p className="text-xs text-zinc-500 mt-0.5">
            Extracto de cuentas bancarias y operaciones registradas
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {onAutoReconcile && (
            <button
              id="btn-auto-reconcile"
              type="button"
              onClick={handleRunAutoReconcile}
              title="Aprende de los apuntes corregidos en BBVA y demás entidades, propaga las categorías a todos los meses y empareja las transferencias entre cuentas registradas como traspaso"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-all cursor-pointer shadow-2xs active:scale-95"
            >
              <Sparkles className="w-4 h-4 text-emerald-200" />
              <span>Auto-Corregir & Reconciliar</span>
            </button>
          )}

          {onOpenImportModal && (
            <button
              id="btn-import-statement"
              onClick={onOpenImportModal}
              title="Importar extracto en Excel (.xlsx) o CSV descargado de tu banco"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-emerald-950 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl transition-all cursor-pointer shadow-2xs active:scale-95"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#0E6A3B]" />
              Importar Extracto (Excel/CSV)
            </button>
          )}

          {/* Botón Descargar Movimientos con menú desplegable */}
          <div className="relative" ref={downloadMenuRef}>
            <button
              id="btn-download-transactions"
              type="button"
              onClick={() => setIsDownloadMenuOpen(!isDownloadMenuOpen)}
              title="Descargar y exportar movimientos en Excel (.xlsx) o CSV"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-emerald-950 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl transition-all cursor-pointer shadow-2xs active:scale-95"
            >
              <Download className="w-4 h-4 text-[#0E6A3B]" />
              <span>Descargar</span>
              <ChevronDown className={`w-3.5 h-3.5 text-zinc-500 transition-transform ${isDownloadMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            {isDownloadMenuOpen && (
              <div 
                className="absolute right-0 mt-2 w-80 bg-white rounded-2xl shadow-xl border-2 border-emerald-600/30 p-2 z-50 animate-in fade-in zoom-in-95 space-y-2"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-3 py-1.5 border-b border-zinc-100">
                  <span className="text-[11px] font-black text-zinc-900 uppercase tracking-wide block">
                    Descargar Movimientos
                  </span>
                  <span className="text-[10px] text-zinc-500 block">
                    {filteredTransactions.length} registros en pantalla · {transactions.length} en total
                  </span>
                </div>

                {/* Opción 1: Documento PDF (.pdf) */}
                <div className="space-y-1">
                  <div className="px-2 pt-1 text-[10px] font-extrabold text-rose-700 uppercase flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5" />
                    <span>Documento Oficial PDF (.pdf)</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportPdfFiltered}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-zinc-800 hover:bg-rose-50 hover:text-rose-950 transition-colors flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <span className="font-bold block">Descargar vista filtrada en PDF</span>
                      <span className="text-[10px] text-zinc-500">{filteredTransactions.length} movimiento(s) mostrados</span>
                    </div>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">.pdf</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportPdfAll}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-zinc-800 hover:bg-rose-50 hover:text-rose-950 transition-colors flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <span className="font-bold block">Descargar TODO el histórico en PDF</span>
                      <span className="text-[10px] text-zinc-500">Todos los {transactions.length} movimientos</span>
                    </div>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">.pdf</span>
                  </button>
                </div>

                {/* Opción 2: Excel (.xlsx) */}
                <div className="space-y-1 pt-1 border-t border-zinc-100">
                  <div className="px-2 pt-1 text-[10px] font-extrabold text-emerald-800 uppercase flex items-center gap-1">
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Formato Excel (.xlsx)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleExportFiltered('xlsx')}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-zinc-800 hover:bg-emerald-50 hover:text-emerald-950 transition-colors flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <span className="font-bold block">Descargar vista filtrada</span>
                      <span className="text-[10px] text-zinc-500">{filteredTransactions.length} movimiento(s) mostrados</span>
                    </div>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">.xlsx</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleExportAll('xlsx')}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-zinc-800 hover:bg-emerald-50 hover:text-emerald-950 transition-colors flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <span className="font-bold block">Descargar TODO el histórico</span>
                      <span className="text-[10px] text-zinc-500">Todos los {transactions.length} movimientos</span>
                    </div>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">.xlsx</span>
                  </button>
                </div>

                {/* Opción 3: CSV (.csv) */}
                <div className="space-y-1 pt-1 border-t border-zinc-100">
                  <div className="px-2 pt-1 text-[10px] font-extrabold text-blue-800 uppercase flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5" />
                    <span>Formato CSV universal (.csv)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleExportFiltered('csv')}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-zinc-800 hover:bg-blue-50 hover:text-blue-950 transition-colors flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <span className="font-bold block">Vista filtrada en CSV</span>
                      <span className="text-[10px] text-zinc-500">{filteredTransactions.length} movimiento(s)</span>
                    </div>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">.csv</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportAll('csv')}
                    className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-zinc-800 hover:bg-blue-50 hover:text-blue-950 transition-colors flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <span className="font-bold block">Todo el histórico en CSV</span>
                      <span className="text-[10px] text-zinc-500">{transactions.length} movimiento(s)</span>
                    </div>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">.csv</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Botón Imprimir Extracto */}
          <button
            id="btn-print-transactions"
            type="button"
            onClick={handlePrintTransactions}
            title="Imprimir extracto bancario en papel o guardar en PDF limpio y sin controles"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-zinc-800 bg-white hover:bg-zinc-100 border border-zinc-300 rounded-xl transition-all cursor-pointer shadow-2xs active:scale-95 print:hidden screen-only"
          >
            <Printer className="w-4 h-4 text-zinc-700" />
            <span>Imprimir</span>
          </button>

          <button
            id="btn-add-transaction-table"
            onClick={onOpenNewTransactionModal}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-[#0E6A3B] hover:bg-[#0a522d] rounded-xl transition-all cursor-pointer shadow-2xs active:scale-95 print:hidden screen-only"
          >
            <Plus className="w-3.5 h-3.5" />
            Añadir Movimiento
          </button>
        </div>
      </div>

      {/* Toast de confirmación de descarga */}
      {downloadToast && (
        <div className="p-3 bg-emerald-100 border border-emerald-300 text-emerald-950 rounded-xl text-xs font-bold flex items-center justify-between gap-2 animate-in fade-in shadow-xs print:hidden screen-only">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#0E6A3B] shrink-0" />
            <span>{downloadToast}</span>
          </div>
          <button 
            type="button" 
            onClick={() => setDownloadToast(null)}
            className="text-zinc-500 hover:text-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Notificación de resultados de Reconciliación */}
      {reconcileFeedback && (
        <div className="p-3.5 bg-emerald-50 border-2 border-emerald-500/40 text-emerald-950 rounded-xl text-xs flex flex-col gap-2 animate-in fade-in shadow-xs print:hidden screen-only">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <div>
                <p className="font-bold">{reconcileFeedback.title}</p>
                {reconcileFeedback.count > 0 && (
                  <p className="text-[11px] text-emerald-800 mt-0.5">
                    Se han aplicado las reglas de Traspaso entre Cuentas y el aprendizaje de apuntes recurrentes para todos los meses.
                  </p>
                )}
              </div>
            </div>
            <button 
              type="button" 
              onClick={() => setReconcileFeedback(null)}
              className="text-zinc-500 hover:text-zinc-800 cursor-pointer p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {reconcileFeedback.details.length > 0 && (
            <div className="mt-1 max-h-36 overflow-y-auto space-y-1 bg-white/90 p-2.5 rounded-lg border border-emerald-200 text-[11px] text-zinc-700">
              {reconcileFeedback.details.slice(0, 8).map((d, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                  <span className="truncate">{d}</span>
                </div>
              ))}
              {reconcileFeedback.details.length > 8 && (
                <p className="text-[10px] text-zinc-500 italic pt-1">
                  ... y {reconcileFeedback.details.length - 8} movimientos más corregidos.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Barra de acciones en lote si hay selección */}
      {selectedTxIds.size > 0 && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950 animate-in fade-in print:hidden screen-only">
          <div className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="w-4 h-4 text-[#0E6A3B]" />
            <span>{selectedTxIds.size} movimiento(s) seleccionados</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Descargar seleccionados en PDF, Excel o CSV */}
            <div className="inline-flex rounded-lg border border-emerald-300 bg-white p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={handleExportPdfSelected}
                className="px-2.5 py-1 text-xs font-bold text-rose-800 hover:bg-rose-50 rounded-md transition-all flex items-center gap-1 cursor-pointer"
                title="Descargar movimientos seleccionados en documento PDF (.pdf)"
              >
                <FileText className="w-3.5 h-3.5 text-rose-600" />
                <span>PDF ({selectedTxIds.size})</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportSelected('xlsx')}
                className="px-2.5 py-1 text-xs font-bold text-emerald-900 hover:bg-emerald-50 rounded-md transition-all flex items-center gap-1 cursor-pointer"
                title="Descargar movimientos seleccionados en Excel (.xlsx)"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#0E6A3B]" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportSelected('csv')}
                className="px-2 py-1 text-xs font-bold text-zinc-600 hover:bg-zinc-100 rounded-md transition-all cursor-pointer"
                title="Descargar movimientos seleccionados en CSV (.csv)"
              >
                <span>CSV</span>
              </button>
            </div>

            {onMoveTransactions && (
              <button
                type="button"
                onClick={handleOpenMoveModal}
                className="px-3 py-1.5 bg-[#0E6A3B] hover:bg-[#0a522d] text-white font-bold rounded-lg shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>Mover a otra cuenta...</span>
              </button>
            )}

            {onBatchUpdateCategory && (
              <button
                type="button"
                onClick={() => {
                  setBatchTargetCategoryId(categories[0]?.id || '');
                  setIsBatchCategoryModalOpen(true);
                }}
                className="px-3 py-1.5 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-950 font-bold rounded-lg shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                title="Cambiar la categoría de los movimientos seleccionados"
              >
                <Tag className="w-3.5 h-3.5 text-[#0E6A3B]" />
                <span>Asignar categoría...</span>
              </button>
            )}

            {onBatchDeleteTransactions && (
              <button
                type="button"
                onClick={handleBatchDelete}
                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-800 font-bold rounded-lg shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                <span>Eliminar lote</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelectedTxIds(new Set())}
              className="p-1.5 text-zinc-500 hover:text-zinc-800 rounded-lg cursor-pointer"
              title="Cancelar selección"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Selectores Rápidos de Banco y Flujo (Ingresos / Gastos) en Píldoras */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-1 print:hidden screen-only no-print filter-controls">
        {/* Selector Rápido de Banco / Entidad */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-black uppercase text-zinc-500 mr-1 flex items-center gap-1">
            <Building2 className="w-3.5 h-3.5 text-[#0E6A3B]" />
            <span>Banco:</span>
          </span>
          <button
            type="button"
            onClick={() => setFilterAccount('all')}
            className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              filterAccount === 'all'
                ? 'bg-[#0E6A3B] text-white shadow-2xs font-black'
                : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
            }`}
          >
            Todos ({transactions.length})
          </button>
          {accountsByBank.map((g) => {
            const isSelected = filterAccount === `bank:${g.bankId}` || filterAccount === g.bankId;
            return (
              <button
                key={`bank-pill-${g.bankId}`}
                type="button"
                onClick={() => setFilterAccount(isSelected ? 'all' : `bank:${g.bankId}`)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                  isSelected
                    ? 'bg-[#0E6A3B] text-white border-[#0E6A3B] shadow-2xs font-black'
                    : 'bg-white hover:bg-zinc-50 text-zinc-800 border-zinc-200'
                }`}
                title={`Filtrar movimientos exclusivamente de ${g.bankName}`}
              >
                <span>{g.bankName}</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                  isSelected ? 'bg-white/20 text-white' : 'bg-zinc-100 text-zinc-600'
                }`}>
                  {g.totalTxCount}
                </span>
              </button>
            );
          })}
          {filterAccount !== 'all' && (
            <button
              type="button"
              onClick={() => setFilterAccount('all')}
              className="text-xs font-bold text-red-600 hover:text-red-700 ml-1 cursor-pointer flex items-center gap-1 py-1 px-2 rounded-lg hover:bg-red-50 transition-colors"
            >
              <span>✕ Quitar banco</span>
            </button>
          )}
        </div>

        {/* Selector Rápido de Flujo: Todos, Solo Gastos, Solo Ingresos */}
        <div className="flex items-center gap-1.5 p-1 bg-zinc-100/90 border border-zinc-200/90 rounded-xl shadow-2xs self-start lg:self-auto shrink-0">
          <span className="text-[10px] font-black uppercase text-zinc-500 px-1.5">Flujo:</span>
          <button
            type="button"
            onClick={() => setFilterType('all')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              filterType === 'all'
                ? 'bg-white text-zinc-950 shadow-xs border border-zinc-200/80 font-black'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Todos
          </button>
          <button
            type="button"
            onClick={() => setFilterType('expense')}
            className={`flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              filterType === 'expense'
                ? 'bg-rose-600 text-white shadow-xs font-black ring-1 ring-rose-700'
                : 'text-rose-700 hover:bg-rose-50'
            }`}
            title="Filtrar y mostrar exclusivamente movimientos de Gasto"
          >
            <ArrowDownLeft className="w-3.5 h-3.5" />
            <span>Solo Gastos</span>
          </button>
          <button
            type="button"
            onClick={() => setFilterType('income')}
            className={`flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              filterType === 'income'
                ? 'bg-[#0E6A3B] text-white shadow-xs font-black ring-1 ring-emerald-700'
                : 'text-emerald-800 hover:bg-emerald-50'
            }`}
            title="Filtrar y mostrar exclusivamente movimientos de Ingreso"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>Solo Ingresos</span>
          </button>
        </div>
      </div>

      {/* Filter Controls Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5 print:hidden screen-only no-print filter-controls">
        
        {/* Search input */}
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar por concepto o notas..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-zinc-50 border border-zinc-200 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 transition-all text-zinc-900 placeholder:text-zinc-400 font-medium"
          />
        </div>

        {/* Month & Year Filter: Selector Flexible (Rango, Varios Meses, Mes/Año, Fechas) */}
        <div className="relative" ref={periodMenuRef}>
          <button
            type="button"
            onClick={() => {
              if (!isPeriodMenuOpen) handleOpenPeriodMenu();
              else setIsPeriodMenuOpen(false);
            }}
            className={`w-full px-3 py-2 text-xs rounded-xl border flex items-center justify-between gap-1.5 transition-all cursor-pointer font-bold shadow-2xs ${
              periodFilter.mode !== 'all'
                ? 'bg-emerald-100 border-emerald-400 text-emerald-950 ring-2 ring-emerald-500/20'
                : 'bg-emerald-50/70 border-emerald-300 text-zinc-900 hover:bg-emerald-100/60'
            }`}
            title="Elegir periodo: mes, año, rango de meses o varios meses a la vez"
          >
            <div className="flex items-center gap-1.5 truncate">
              <Calendar className="w-4 h-4 text-[#0E6A3B] shrink-0" />
              <span className="truncate">{periodLabel}</span>
            </div>
            <ChevronDown className={`w-3.5 h-3.5 text-zinc-500 shrink-0 transition-transform ${isPeriodMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {/* Menú Desplegable de Configuración de Periodo */}
          {isPeriodMenuOpen && (
            <div 
              className="absolute left-0 mt-2 w-[340px] sm:w-[480px] max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-2xl border-2 border-emerald-600/35 p-4 z-50 animate-in fade-in zoom-in-95 space-y-3.5"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Cabecera del popover */}
              <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
                <div className="flex items-center gap-1.5">
                  <CalendarRange className="w-4 h-4 text-[#0E6A3B]" />
                  <span className="text-xs font-black text-zinc-900 uppercase tracking-wide">
                    Elegir Periodo de Consulta
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPeriodMenuOpen(false)}
                  className="p-1 text-zinc-400 hover:text-zinc-700 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Pestañas de modo */}
              <div className="grid grid-cols-4 gap-1 p-1 bg-zinc-100 rounded-xl text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setPeriodActiveTab('range')}
                  className={`py-1.5 px-2 rounded-lg transition-all cursor-pointer text-center ${
                    periodActiveTab === 'range'
                      ? 'bg-white text-[#0E6A3B] shadow-2xs font-black'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  🎯 Rango
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodActiveTab('multi')}
                  className={`py-1.5 px-2 rounded-lg transition-all cursor-pointer text-center ${
                    periodActiveTab === 'multi'
                      ? 'bg-white text-[#0E6A3B] shadow-2xs font-black'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  ☑️ Varios
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodActiveTab('single')}
                  className={`py-1.5 px-2 rounded-lg transition-all cursor-pointer text-center ${
                    periodActiveTab === 'single'
                      ? 'bg-white text-[#0E6A3B] shadow-2xs font-black'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  📆 Mes/Año
                </button>
                <button
                  type="button"
                  onClick={() => setPeriodActiveTab('dates')}
                  className={`py-1.5 px-2 rounded-lg transition-all cursor-pointer text-center ${
                    periodActiveTab === 'dates'
                      ? 'bg-white text-[#0E6A3B] shadow-2xs font-black'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  📅 Fechas
                </button>
              </div>

              {/* Contenido Pestaña 1: Rango de Meses (Desde - Hasta) */}
              {periodActiveTab === 'range' && (
                <div className="space-y-3">
                  <p className="text-[11px] text-zinc-500">
                    Selecciona el mes de inicio y de fin (ejemplo: <span className="font-bold text-zinc-700">febrero y marzo del 2025</span>):
                  </p>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-extrabold uppercase text-zinc-500 mb-1">
                        Desde:
                      </label>
                      <select
                        value={tempRangeStart}
                        onChange={(e) => setTempRangeStart(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-bold rounded-xl border border-zinc-300 bg-zinc-50 text-zinc-900 focus:bg-white focus:border-emerald-600"
                      >
                        {selectableMonthsList.map((m) => (
                          <option key={`start-${m.value}`} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-extrabold uppercase text-zinc-500 mb-1">
                        Hasta:
                      </label>
                      <select
                        value={tempRangeEnd}
                        onChange={(e) => setTempRangeEnd(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-bold rounded-xl border border-zinc-300 bg-zinc-50 text-zinc-900 focus:bg-white focus:border-emerald-600"
                      >
                        {selectableMonthsList.map((m) => (
                          <option key={`end-${m.value}`} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Atajos rápidos frecuentes */}
                  <div>
                    <span className="block text-[10px] font-extrabold uppercase text-zinc-400 mb-1.5">
                      Atajos Rápidos:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleApplyRange('2026-01', '2026-12')}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-[#0E6A3B] text-white hover:bg-[#0a522d] cursor-pointer shadow-2xs"
                      >
                        🌟 Todo 2026
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRange('2025-01', '2025-12')}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-zinc-700 text-white hover:bg-zinc-800 cursor-pointer shadow-2xs"
                      >
                        🏛️ Todo 2025
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRange('2027-01', '2027-12')}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-100 text-[#0E6A3B] hover:bg-emerald-200 border border-emerald-300 cursor-pointer"
                      >
                        🔮 Próximo Año (2027)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRange('2025-02', '2025-03')}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-900 border border-emerald-200 hover:bg-emerald-100 cursor-pointer"
                      >
                        ⚡ Feb + Mar 2025
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRange('2026-01', '2026-03')}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-zinc-100 text-zinc-800 hover:bg-zinc-200 cursor-pointer"
                      >
                        Q1 2026 (Ene-Mar)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRange('2026-04', '2026-06')}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-zinc-100 text-zinc-800 hover:bg-zinc-200 cursor-pointer"
                      >
                        Q2 2026 (Abr-Jun)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRange('2026-07', '2026-09')}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-zinc-100 text-zinc-800 hover:bg-zinc-200 cursor-pointer"
                      >
                        Q3 2026 (Jul-Sep)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRange('2026-01', '2026-06')}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-zinc-100 text-zinc-800 hover:bg-zinc-200 cursor-pointer"
                      >
                        1º Semestre 2026
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRange('2026-07', '2026-12')}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-zinc-100 text-zinc-800 hover:bg-zinc-200 cursor-pointer"
                      >
                        2º Semestre 2026
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleApplyRange()}
                    className="w-full py-2 bg-[#0E6A3B] hover:bg-[#0a522d] text-white text-xs font-black rounded-xl transition-all cursor-pointer shadow-xs active:scale-98 flex items-center justify-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    <span>Aplicar Rango</span>
                  </button>
                </div>
              )}

              {/* Contenido Pestaña 2: Varios Meses a la vez (Multiselección) */}
              {periodActiveTab === 'multi' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-500">
                      Marca los meses que deseas combinar:
                    </span>
                    <span className="font-extrabold text-[#0E6A3B]">
                      {tempSelectedMonths.length} seleccionado(s)
                    </span>
                  </div>

                  <div className="max-h-52 overflow-y-auto space-y-2.5 pr-1 divide-y divide-zinc-100">
                    {monthsByYear.map(([year, months]) => (
                      <div key={`multi-year-${year}`} className="pt-2 first:pt-0">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[11px] font-black text-zinc-900">{year}</span>
                          <div className="flex gap-2 text-[10px]">
                            <button
                              type="button"
                              onClick={() => {
                                const yearMonthVals = months.map((m) => m.value);
                                setTempSelectedMonths((prev) => Array.from(new Set([...prev, ...yearMonthVals])));
                              }}
                              className="text-emerald-700 hover:underline font-bold cursor-pointer"
                            >
                              Marcar todo el año
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const yearMonthVals = new Set(months.map((m) => m.value));
                                setTempSelectedMonths((prev) => prev.filter((v) => !yearMonthVals.has(v)));
                              }}
                              className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
                            >
                              Limpiar
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                          {months.map((m) => {
                            const isSelected = tempSelectedMonths.includes(m.value);
                            return (
                              <button
                                key={`chip-${m.value}`}
                                type="button"
                                onClick={() => handleToggleMonthInMulti(m.value)}
                                className={`px-2 py-1.5 rounded-lg text-[10px] font-bold border transition-all cursor-pointer text-center ${
                                  isSelected
                                    ? 'bg-[#0E6A3B] border-[#0E6A3B] text-white shadow-2xs'
                                    : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                                }`}
                              >
                                {m.shortName}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleApplyMulti()}
                    className="w-full py-2 bg-[#0E6A3B] hover:bg-[#0a522d] text-white text-xs font-black rounded-xl transition-all cursor-pointer shadow-xs active:scale-98 flex items-center justify-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    <span>Aplicar Selección ({tempSelectedMonths.length} meses)</span>
                  </button>
                </div>
              )}

              {/* Contenido Pestaña 3: Mes o Año Único */}
              {periodActiveTab === 'single' && (
                <div className="space-y-2">
                  <p className="text-[11px] text-zinc-500">
                    Selecciona un único mes o un año completo:
                  </p>

                  <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
                    <button
                      type="button"
                      onClick={() => handleApplySingle('all')}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-between ${
                        periodFilter.mode === 'all'
                          ? 'bg-emerald-100 text-[#0E6A3B]'
                          : 'text-zinc-800 hover:bg-zinc-50'
                      }`}
                    >
                      <span>📅 Todos los Meses y Años</span>
                      {periodFilter.mode === 'all' && <Check className="w-3.5 h-3.5 text-[#0E6A3B]" />}
                    </button>

                    {availablePeriods.years.length > 0 && (
                      <div className="pt-1.5 pb-0.5">
                        <span className="text-[10px] font-black uppercase text-zinc-400 block px-3">
                          Años Completos
                        </span>
                      </div>
                    )}
                    {availablePeriods.years.map((y) => (
                      <button
                        key={`single-year-${y}`}
                        type="button"
                        onClick={() => handleApplySingle(`year-${y}`)}
                        className={`w-full text-left px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer flex items-center justify-between ${
                          periodFilter.mode === 'single' && periodFilter.singleValue === `year-${y}`
                            ? 'bg-emerald-100 text-[#0E6A3B] font-bold'
                            : 'text-zinc-700 hover:bg-zinc-50'
                        }`}
                      >
                        <span>Año Completo {y}</span>
                        {periodFilter.mode === 'single' && periodFilter.singleValue === `year-${y}` && (
                          <Check className="w-3.5 h-3.5 text-[#0E6A3B]" />
                        )}
                      </button>
                    ))}

                    <div className="pt-2 pb-0.5">
                      <span className="text-[10px] font-black uppercase text-zinc-400 block px-3">
                        Meses Específicos
                      </span>
                    </div>
                    {availablePeriods.months.map((m) => (
                      <button
                        key={`single-month-${m}`}
                        type="button"
                        onClick={() => handleApplySingle(m)}
                        className={`w-full text-left px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer flex items-center justify-between ${
                          periodFilter.mode === 'single' && periodFilter.singleValue === m
                            ? 'bg-emerald-100 text-[#0E6A3B] font-bold'
                            : 'text-zinc-700 hover:bg-zinc-50'
                        }`}
                      >
                        <span>{formatMonthName(m)}</span>
                        {periodFilter.mode === 'single' && periodFilter.singleValue === m && (
                          <Check className="w-3.5 h-3.5 text-[#0E6A3B]" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Contenido Pestaña 4: Por Fechas Exactas */}
              {periodActiveTab === 'dates' && (
                <div className="space-y-3">
                  <p className="text-[11px] text-zinc-500">
                    Introduce un rango de fechas exactas (día, mes y año):
                  </p>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-extrabold uppercase text-zinc-500 mb-1">
                        Desde:
                      </label>
                      <input
                        type="date"
                        min="2025-01-01"
                        max="2030-12-31"
                        value={tempStartDate}
                        onChange={(e) => setTempStartDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-bold rounded-xl border border-zinc-300 bg-zinc-50 text-zinc-900 focus:bg-white focus:border-emerald-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-extrabold uppercase text-zinc-500 mb-1">
                        Hasta:
                      </label>
                      <input
                        type="date"
                        min="2025-01-01"
                        max="2030-12-31"
                        value={tempEndDate}
                        onChange={(e) => setTempEndDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs font-bold rounded-xl border border-zinc-300 bg-zinc-50 text-zinc-900 focus:bg-white focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleApplyCustomDates}
                    className="w-full py-2 bg-[#0E6A3B] hover:bg-[#0a522d] text-white text-xs font-black rounded-xl transition-all cursor-pointer shadow-xs active:scale-98 flex items-center justify-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    <span>Aplicar Fechas</span>
                  </button>
                </div>
              )}

              {/* Pie con botón de restablecer */}
              {periodFilter.mode !== 'all' && (
                <div className="pt-2 border-t border-zinc-100 flex justify-between items-center text-xs">
                  <span className="text-[11px] text-zinc-500">
                    Filtro activo: <strong className="text-zinc-800">{periodLabel}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={handleResetPeriodToAll}
                    className="text-xs font-bold text-rose-600 hover:text-rose-800 cursor-pointer"
                  >
                    Quitar filtro
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bank & Account Filter */}
        <div>
          <select
            id="select-filter-account-bank"
            value={filterAccount}
            onChange={(e) => setFilterAccount(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-50 border border-zinc-200 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 transition-all text-zinc-800 font-semibold cursor-pointer"
            title="Filtrar por cuenta bancaria específica o por entidad completa"
          >
            <option value="all">Todas las Cuentas y Bancos ({transactions.length})</option>
            {accountsByBank.map((group) => (
              <optgroup key={group.bankId} label={`🏦 ${group.bankName} (${group.totalTxCount} movs)`}>
                <option value={`bank:${group.bankId}`}>
                  Todo {group.bankName} (Todas sus cuentas) ({group.totalTxCount})
                </option>
                {group.accounts.map(({ account, txCount }) => (
                  <option key={account.id} value={`acc:${account.id}`}>
                    &nbsp;&nbsp;💳 {account.accountName} {account.accountNumberMasked ? `(${account.accountNumberMasked})` : ''} ({txCount})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        {/* Type Filter */}
        <div>
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as 'all' | 'expense' | 'income')}
            className={`w-full px-3 py-2 text-xs rounded-xl border focus:outline-hidden focus:ring-2 focus:ring-emerald-500/30 transition-all font-semibold cursor-pointer shadow-2xs ${
              filterType === 'expense'
                ? 'bg-rose-50 border-rose-300 text-rose-950 font-black ring-2 ring-rose-400/20'
                : filterType === 'income'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-black ring-2 ring-emerald-500/20'
                : 'bg-zinc-50 border-zinc-200 text-zinc-800'
            }`}
          >
            <option value="all">Tipo: Todos los Flujos</option>
            <option value="expense">📉 Solo Gastos</option>
            <option value="income">📈 Solo Ingresos</option>
          </select>
        </div>

        {/* Category Filter */}
        <div>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-50 border border-zinc-200 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 transition-all text-zinc-800 font-semibold cursor-pointer"
          >
            <option value="all">Todas las Categorías</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.type === 'expense' ? 'Gasto' : 'Ingreso'})
              </option>
            ))}
          </select>
        </div>

        {/* Amount Filter Popover */}
        <div className="relative" ref={amountMenuRef}>
          <button
            type="button"
            onClick={() => {
              if (!isAmountMenuOpen) handleOpenAmountMenu();
              else setIsAmountMenuOpen(false);
            }}
            className={`w-full px-3 py-2 text-xs rounded-xl border flex items-center justify-between gap-1.5 transition-all cursor-pointer font-bold shadow-2xs ${
              amountFilter.operator !== 'all'
                ? 'bg-amber-100 border-amber-400 text-amber-950 ring-2 ring-amber-500/20'
                : 'bg-zinc-50 border-zinc-200 text-zinc-800 hover:bg-zinc-100'
            }`}
            title="Filtrar por rango de importe, mayor/menor que, o importe exacto"
          >
            <div className="flex items-center gap-1.5 truncate">
              <Coins className={`w-4 h-4 shrink-0 ${amountFilter.operator !== 'all' ? 'text-amber-700' : 'text-zinc-500'}`} />
              <span className="truncate">{amountLabel}</span>
            </div>
            <ChevronDown className={`w-3.5 h-3.5 text-zinc-500 shrink-0 transition-transform ${isAmountMenuOpen ? 'rotate-180' : ''}`} />
          </button>

          {/* Menú Desplegable de Configuración de Importe */}
          {isAmountMenuOpen && (
            <div 
              className="absolute right-0 sm:left-0 lg:right-auto mt-2 w-[320px] sm:w-[360px] max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-2xl border-2 border-amber-500/35 p-4 z-50 animate-in fade-in zoom-in-95 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Cabecera */}
              <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
                <div className="flex items-center gap-1.5">
                  <Coins className="w-4 h-4 text-amber-600" />
                  <span className="text-xs font-black text-zinc-900 uppercase tracking-wide">
                    Filtrar por Importe (€)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAmountMenuOpen(false)}
                  className="p-1 text-zinc-400 hover:text-zinc-700 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Botones de Selección Rápida */}
              <div>
                <label className="block text-[10px] font-black uppercase text-zinc-400 mb-1.5">
                  Rangos Frecuentes
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleApplyPresetAmount('less50')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer text-left ${
                      amountFilter.operator === 'less' && amountFilter.max === 50
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : 'bg-zinc-50 text-zinc-700 hover:bg-zinc-100 border border-zinc-200/80'
                    }`}
                  >
                    Hasta 50 €
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPresetAmount('50-200')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer text-left ${
                      amountFilter.operator === 'range' && amountFilter.min === 50 && amountFilter.max === 200
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : 'bg-zinc-50 text-zinc-700 hover:bg-zinc-100 border border-zinc-200/80'
                    }`}
                  >
                    50 € - 200 €
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPresetAmount('200-600')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer text-left ${
                      amountFilter.operator === 'range' && amountFilter.min === 200 && amountFilter.max === 600
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : 'bg-zinc-50 text-zinc-700 hover:bg-zinc-100 border border-zinc-200/80'
                    }`}
                  >
                    200 € - 600 € <span className="text-[10px] font-normal text-zinc-500">(alquiler)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPresetAmount('600-1500')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer text-left ${
                      amountFilter.operator === 'range' && amountFilter.min === 600 && amountFilter.max === 1500
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : 'bg-zinc-50 text-zinc-700 hover:bg-zinc-100 border border-zinc-200/80'
                    }`}
                  >
                    600 € - 1.500 €
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyPresetAmount('more1500')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer text-left col-span-2 ${
                      amountFilter.operator === 'greater' && amountFilter.min === 1500
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : 'bg-zinc-50 text-zinc-700 hover:bg-zinc-100 border border-zinc-200/80'
                    }`}
                  >
                    Más de 1.500 € <span className="text-[10px] font-normal text-zinc-500">(nóminas y sueldos)</span>
                  </button>
                </div>
              </div>

              {/* Personalizado */}
              <div className="pt-2 border-t border-zinc-100 space-y-2">
                <label className="block text-[10px] font-black uppercase text-zinc-400">
                  Importe Personalizado
                </label>

                {/* Tipo de condición */}
                <select
                  value={tempAmountOperator}
                  onChange={(e) => setTempAmountOperator(e.target.value as AmountFilterOperator)}
                  className="w-full px-2.5 py-1.5 text-xs font-bold rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-800"
                >
                  <option value="range">Entre Mínimo y Máximo</option>
                  <option value="greater">Mayor o igual que ( ≥ )</option>
                  <option value="less">Menor o igual que ( ≤ )</option>
                  <option value="exact">Importe exacto ( = )</option>
                </select>

                {tempAmountOperator === 'range' && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="block text-[10px] text-zinc-500 font-semibold mb-0.5">Desde:</span>
                      <div className="relative">
                        <input
                          type="number"
                          step="any"
                          placeholder="Min €"
                          value={tempAmountMin}
                          onChange={(e) => setTempAmountMin(e.target.value)}
                          className="w-full pl-2.5 pr-6 py-1.5 text-xs font-bold rounded-lg border border-zinc-300 bg-white"
                        />
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-400 font-bold">€</span>
                      </div>
                    </div>
                    <div>
                      <span className="block text-[10px] text-zinc-500 font-semibold mb-0.5">Hasta:</span>
                      <div className="relative">
                        <input
                          type="number"
                          step="any"
                          placeholder="Max €"
                          value={tempAmountMax}
                          onChange={(e) => setTempAmountMax(e.target.value)}
                          className="w-full pl-2.5 pr-6 py-1.5 text-xs font-bold rounded-lg border border-zinc-300 bg-white"
                        />
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-400 font-bold">€</span>
                      </div>
                    </div>
                  </div>
                )}

                {tempAmountOperator === 'greater' && (
                  <div>
                    <span className="block text-[10px] text-zinc-500 font-semibold mb-0.5">Importe Mínimo:</span>
                    <div className="relative">
                      <input
                        type="number"
                        step="any"
                        placeholder="Ej: 500"
                        value={tempAmountMin}
                        onChange={(e) => setTempAmountMin(e.target.value)}
                        className="w-full pl-2.5 pr-6 py-1.5 text-xs font-bold rounded-lg border border-zinc-300 bg-white"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-400 font-bold">€</span>
                    </div>
                  </div>
                )}

                {tempAmountOperator === 'less' && (
                  <div>
                    <span className="block text-[10px] text-zinc-500 font-semibold mb-0.5">Importe Máximo:</span>
                    <div className="relative">
                      <input
                        type="number"
                        step="any"
                        placeholder="Ej: 100"
                        value={tempAmountMax}
                        onChange={(e) => setTempAmountMax(e.target.value)}
                        className="w-full pl-2.5 pr-6 py-1.5 text-xs font-bold rounded-lg border border-zinc-300 bg-white"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-400 font-bold">€</span>
                    </div>
                  </div>
                )}

                {tempAmountOperator === 'exact' && (
                  <div>
                    <span className="block text-[10px] text-zinc-500 font-semibold mb-0.5">Importe Exacto:</span>
                    <div className="relative">
                      <input
                        type="number"
                        step="any"
                        placeholder="Ej: 499.55"
                        value={tempAmountExact}
                        onChange={(e) => setTempAmountExact(e.target.value)}
                        className="w-full pl-2.5 pr-6 py-1.5 text-xs font-bold rounded-lg border border-zinc-300 bg-white"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-400 font-bold">€</span>
                    </div>
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleApplyCustomAmount}
                    className="flex-1 py-1.5 bg-[#0E6A3B] hover:bg-[#0a522d] text-white text-xs font-black rounded-lg transition-all cursor-pointer shadow-xs active:scale-98 flex items-center justify-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Aplicar Filtro</span>
                  </button>
                  {amountFilter.operator !== 'all' && (
                    <button
                      type="button"
                      onClick={() => handleApplyPresetAmount('all')}
                      className="px-2.5 py-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-bold rounded-lg transition-all cursor-pointer"
                    >
                      Limpiar
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

      </div>

      {hasActiveFilters && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-emerald-50/90 border border-emerald-300 rounded-xl p-3 text-xs text-emerald-950 animate-in fade-in print:hidden screen-only no-print filter-controls">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-extrabold flex items-center gap-1.5 text-zinc-900">
              <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
              {filteredTransactions.length} movimiento(s)
            </span>
            {periodFilter.mode !== 'all' && (
              <>
                <span className="text-zinc-300">|</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 font-bold text-[11px] border border-emerald-200">
                  <Calendar className="w-3 h-3 text-[#0E6A3B]" />
                  <span>{periodLabel}</span>
                  <button
                    type="button"
                    onClick={handleResetPeriodToAll}
                    className="hover:text-rose-700 ml-0.5 cursor-pointer"
                    title="Quitar filtro de periodo"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              </>
            )}
            {filterAccount !== 'all' && (
              <>
                <span className="text-zinc-300">|</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-100 text-[#004481] font-bold text-[11px] border border-blue-200">
                  <Building2 className="w-3 h-3 text-[#004481]" />
                  <span>{activeAccountLabel}</span>
                  <button
                    type="button"
                    onClick={() => setFilterAccount('all')}
                    className="hover:text-rose-700 ml-0.5 cursor-pointer"
                    title="Quitar filtro de cuenta"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              </>
            )}
            {amountFilter.operator !== 'all' && (
              <>
                <span className="text-zinc-300">|</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-950 font-bold text-[11px] border border-amber-300">
                  <Coins className="w-3 h-3 text-amber-700" />
                  <span>Importe: {amountLabel}</span>
                  <button
                    type="button"
                    onClick={() => setAmountFilter({ operator: 'all' })}
                    className="hover:text-rose-700 ml-0.5 cursor-pointer"
                    title="Quitar filtro de importe"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              </>
            )}
            {filterType !== 'all' && (
              <>
                <span className="text-zinc-300">|</span>
                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold text-[11px] border ${
                  filterType === 'expense'
                    ? 'bg-rose-100 text-rose-950 border-rose-300 ring-1 ring-rose-400/30'
                    : 'bg-emerald-100 text-emerald-950 border-emerald-300 ring-1 ring-emerald-400/30'
                }`}>
                  {filterType === 'expense' ? (
                    <ArrowDownLeft className="w-3.5 h-3.5 text-rose-600" />
                  ) : (
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#0E6A3B]" />
                  )}
                  <span>{filterType === 'expense' ? 'Solo Gastos' : 'Solo Ingresos'}</span>
                  <button
                    type="button"
                    onClick={() => setFilterType('all')}
                    className="hover:text-rose-700 ml-0.5 cursor-pointer font-black"
                    title="Quitar filtro de flujo (mostrar todos)"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              </>
            )}
            <span className="text-zinc-300">|</span>
            <button
              type="button"
              onClick={() => setFilterType(filterType === 'income' ? 'all' : 'income')}
              className={`px-2 py-0.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                filterType === 'income'
                  ? 'bg-[#0E6A3B] text-white shadow-2xs font-black ring-1 ring-emerald-700'
                  : 'text-emerald-800 hover:bg-emerald-100/80'
              }`}
              title={filterType === 'income' ? 'Quitar filtro (mostrar todos los flujos)' : 'Filtrar y ver exclusivamente Ingresos'}
            >
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              <span>Ingresos: +{formatCurrency(filteredStats.income)} ({filteredStats.incomeCount})</span>
              {filterType === 'income' && <span className="text-[10px] ml-0.5 font-bold">✕</span>}
            </button>
            <span className="text-zinc-300">|</span>
            <button
              type="button"
              onClick={() => setFilterType(filterType === 'expense' ? 'all' : 'expense')}
              className={`px-2 py-0.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                filterType === 'expense'
                  ? 'bg-rose-600 text-white shadow-2xs font-black ring-1 ring-rose-700'
                  : 'text-rose-700 hover:bg-rose-100/80'
              }`}
              title={filterType === 'expense' ? 'Quitar filtro (mostrar todos los flujos)' : 'Filtrar y ver exclusivamente Gastos'}
            >
              <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Gastos: -{formatCurrency(filteredStats.expense)} ({filteredStats.expenseCount})</span>
              {filterType === 'expense' && <span className="text-[10px] ml-0.5 font-bold">✕</span>}
            </button>
            <span className="text-zinc-300">|</span>
            <button
              type="button"
              onClick={() => setFilterType('all')}
              className={`px-2 py-0.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                filterType === 'all'
                  ? (filteredStats.net >= 0 ? 'text-[#0E6A3B]' : 'text-rose-700')
                  : 'text-zinc-600 hover:bg-zinc-200'
              }`}
              title="Restablecer filtro a todos los flujos"
            >
              Neto: {filteredStats.net >= 0 ? `+${formatCurrency(filteredStats.net)}` : formatCurrency(filteredStats.net)}
            </button>
          </div>

          <button
            onClick={resetFilters}
            className="inline-flex items-center gap-1 font-bold text-[#0E6A3B] hover:text-emerald-950 cursor-pointer text-xs shrink-0 self-end sm:self-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restablecer filtros
          </button>
        </div>
      )}

      {/* Desktop Table View */}
      <div className="hidden md:block print:block overflow-x-auto print:overflow-visible">
        <table className="w-full text-left border-collapse print-table">
          <thead>
            <tr className="border-b border-zinc-200/80 text-[11px] font-bold text-zinc-500 uppercase tracking-wider bg-zinc-50/50">
              <th className="py-3 px-3 rounded-l-lg w-10 text-center action-column print:hidden">
                <button
                  type="button"
                  onClick={toggleSelectAllFiltered}
                  className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
                  title={isAllFilteredSelected ? 'Deseleccionar todos' : 'Seleccionar todos los visibles'}
                >
                  {isAllFilteredSelected ? (
                    <CheckSquare className="w-4 h-4 text-[#0E6A3B]" />
                  ) : (
                    <Square className="w-4 h-4" />
                  )}
                </button>
              </th>
              <th className="py-3 px-3">Fecha</th>
              <th className="py-3 px-3.5">Concepto & Detalle</th>
              <th className="py-3 px-3.5">Categoría</th>
              <th className="py-3 px-3.5">Cuenta / Entidad</th>
              <th className="py-3 px-3.5 text-right">Importe</th>
              <th className="py-3 px-3.5 text-center rounded-r-lg w-20 action-column print:hidden">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 text-xs">
            {filteredTransactions.length > 0 ? (
              filteredTransactions.map((tx) => {
                const account = accountMap.get(tx.accountId);
                const category = categoryMap.get(tx.categoryId);
                const isIncome = tx.type === 'income';
                const isSelected = selectedTxIds.has(tx.id);
                const txMonth = tx.date.substring(0, 7);
                const isTxLocked = isMonthLocked(txMonth, monthlyClosures);

                return (
                  <tr 
                    key={tx.id} 
                    className={`transition-colors group ${isSelected ? 'bg-emerald-50/60' : 'hover:bg-zinc-50/70'}`}
                  >
                    <td className="py-3.5 px-3 text-center action-column print:hidden">
                      <button
                        type="button"
                        onClick={() => toggleSelectTx(tx.id)}
                        className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-[#0E6A3B]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </td>

                    <td className="py-3.5 px-3 text-zinc-500 whitespace-nowrap font-medium font-feature-settings-tnum">
                      {formatDate(tx.date)}
                    </td>

                    <td className="py-3.5 px-3.5">
                      <div className="font-semibold text-zinc-950 flex items-center gap-2">
                        <span>{tx.title}</span>
                        {tx.isSimulated && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-[#004481] border border-blue-200 print:hidden" title="Sincronizado automáticamente por PSD2">
                            <Sparkles className="w-2.5 h-2.5 text-[#004481]" />
                            PSD2
                          </span>
                        )}
                      </div>
                      {tx.note && (
                        <div className="text-[11px] text-zinc-400 mt-0.5 truncate max-w-xs print:whitespace-normal print:max-w-none print:text-zinc-600 print:overflow-visible" title={tx.note}>
                          {tx.note}
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 px-3.5 whitespace-nowrap print:whitespace-normal">
                      {onUpdateTransactionCategory ? (
                        <div className="relative inline-block print:hidden">
                          <select
                            value={tx.categoryId}
                            onChange={(e) => handleCategoryChange(tx, e.target.value)}
                            className="appearance-none inline-flex items-center gap-1.5 pl-2.5 pr-6 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-all border border-zinc-200/80 hover:border-emerald-500 focus:outline-hidden focus:ring-2 focus:ring-emerald-500/40 shadow-2xs"
                            style={{
                              backgroundColor: category ? category.bgLight : '#f4f4f5',
                              color: category ? category.color : '#71717a'
                            }}
                            title="Haz clic para cambiar categoría (se ofrecerá aplicarla a los demás meses idénticos)"
                          >
                            <optgroup label={tx.type === 'expense' ? 'Categorías de Gastos' : 'Categorías de Ingresos'}>
                              {categories
                                .filter((c) => c.type === tx.type)
                                .map((c) => (
                                  <option key={c.id} value={c.id} style={{ color: '#09090b', backgroundColor: '#ffffff' }}>
                                    {c.name}
                                  </option>
                                ))}
                            </optgroup>
                            <optgroup label="Otras categorías">
                              {categories
                                .filter((c) => c.type !== tx.type)
                                .map((c) => (
                                  <option key={c.id} value={c.id} style={{ color: '#09090b', backgroundColor: '#ffffff' }}>
                                    {c.name} ({c.type === 'expense' ? 'Gasto' : 'Ingreso'})
                                  </option>
                                ))}
                            </optgroup>
                          </select>
                          <ChevronDown className="w-3 h-3 text-zinc-400 pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2" />
                        </div>
                      ) : category ? (
                        <span 
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold print:hidden"
                          style={{
                            backgroundColor: category.bgLight,
                            color: category.color
                          }}
                        >
                          <span 
                            className="w-1.5 h-1.5 rounded-full" 
                            style={{ backgroundColor: category.color }}
                          />
                          {category.name}
                        </span>
                      ) : (
                        <span className="text-zinc-400 print:hidden">General</span>
                      )}
                      {/* Texto limpio exclusivo para impresión */}
                      <span className="hidden print:inline-block font-semibold text-zinc-800 text-[10px]">
                        {category ? category.name : 'General'}
                      </span>
                    </td>

                    <td className="py-3.5 px-3.5 whitespace-nowrap print:whitespace-normal">
                      {account ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-zinc-700">
                          <span
                            className="w-2 h-2 rounded-full shrink-0 print:hidden"
                            style={{ backgroundColor: account.color }}
                          />
                          <span className="font-bold text-[11px] text-zinc-900">{account.bankName}</span>
                          <span className="text-zinc-400 text-[11px]">({account.accountName})</span>
                        </span>
                      ) : (
                        <span className="text-zinc-400">Cuenta general</span>
                      )}
                    </td>

                    <td className="py-3.5 px-3.5 text-right whitespace-nowrap font-bold">
                      <span className={`font-feature-settings-tnum text-sm ${isIncome ? 'text-[#0E6A3B]' : 'text-zinc-950'}`}>
                        {isIncome ? '+' : '-'}{formatCurrency(tx.amount)}
                      </span>
                    </td>

                    <td className="py-3.5 px-3.5 text-center whitespace-nowrap action-column print:hidden">
                      {isTxLocked ? (
                        <div className="flex items-center justify-center">
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 select-none shadow-2xs"
                            title={`Mes cerrado y blindado contablemente (${formatMonthName(txMonth)}). Este apunte está protegido contra modificación o borrado.`}
                          >
                            <Lock className="w-3 h-3 text-[#0E6A3B] shrink-0" />
                            <span>Blindado</span>
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-center gap-1">
                          {onEditTransaction && (
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              className="opacity-75 group-hover:opacity-100 transition-opacity p-1.5 text-zinc-500 hover:text-[#0E6A3B] rounded-lg hover:bg-emerald-50 cursor-pointer"
                              title="Editar apunte contable completo (importe, fecha, concepto, cuenta o categoría)"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {onMoveTransactions && accounts.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedTxIds(new Set([tx.id]));
                                const altAccount = accounts.find((a) => a.id !== tx.accountId);
                                setTargetAccountIdForMove(altAccount ? altAccount.id : accounts[0]?.id || '');
                                setIsMoveModalOpen(true);
                              }}
                              className="opacity-75 group-hover:opacity-100 transition-opacity p-1.5 text-zinc-500 hover:text-emerald-700 rounded-lg hover:bg-emerald-50 cursor-pointer"
                              title="Mover movimiento a otra cuenta bancaria"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`¿Eliminar el movimiento "${tx.title}" de ${formatCurrency(tx.amount)}?`)) {
                                onDeleteTransaction(tx.id);
                              }
                            }}
                            className="opacity-75 group-hover:opacity-100 transition-opacity p-1.5 text-zinc-500 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                            title="Eliminar movimiento"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={7} className="py-12 text-center text-zinc-400">
                  <p className="font-medium text-sm">No se encontraron movimientos con los filtros seleccionados</p>
                  <p className="text-xs text-zinc-400 mt-1">Prueba a restablecer los filtros de búsqueda</p>
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="hidden print:table-footer-group border-t-2 border-zinc-950 bg-zinc-50 font-bold text-xs">
            <tr>
              <td colSpan={2} className="py-2.5 px-3 text-zinc-900 font-black uppercase text-[10px]">
                Totales ({filteredTransactions.length} apuntes)
              </td>
              <td colSpan={2} className="py-2.5 px-3.5 text-zinc-700 text-xs">
                Ingresos: <strong className="text-[#0E6A3B]">+{formatCurrency(filteredStats.income)}</strong> • Gastos: <strong className="text-zinc-950">-{formatCurrency(filteredStats.expense)}</strong>
              </td>
              <td className="py-2.5 px-3.5 text-right font-black text-sm text-zinc-950">
                <span className={filteredStats.net >= 0 ? 'text-[#0E6A3B]' : 'text-rose-700'}>
                  {filteredStats.net >= 0 ? '+' : ''}{formatCurrency(filteredStats.net)}
                </span>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Mobile Touch Card View */}
      <div className="md:hidden print:hidden divide-y divide-zinc-100">
        {filteredTransactions.length > 0 ? (
          filteredTransactions.map((tx) => {
            const account = accountMap.get(tx.accountId);
            const category = categoryMap.get(tx.categoryId);
            const isIncome = tx.type === 'income';
            const isSelected = selectedTxIds.has(tx.id);
            const txMonth = tx.date.substring(0, 7);
            const isTxLocked = isMonthLocked(txMonth, monthlyClosures);

            return (
              <div 
                key={tx.id} 
                className={`py-3.5 flex items-start justify-between gap-3 ${isSelected ? 'bg-emerald-50/50 p-2 rounded-xl' : ''}`}
              >
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => toggleSelectTx(tx.id)}
                    className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
                  >
                    {isSelected ? (
                      <CheckSquare className="w-4 h-4 text-[#0E6A3B]" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                    <span className="text-xs text-zinc-400 font-medium font-feature-settings-tnum">
                      {formatDate(tx.date)}
                    </span>
                    {account && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-800 border border-zinc-200/60">
                        {account.bankName}
                      </span>
                    )}
                    {tx.isSimulated && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-[#004481] border border-blue-200">
                        PSD2
                      </span>
                    )}
                  </div>

                  <h4 className="font-bold text-zinc-900 text-sm truncate">
                    {tx.title}
                  </h4>

                  {onUpdateTransactionCategory ? (
                    <div className="mt-1 relative inline-block">
                      <select
                        value={tx.categoryId}
                        onChange={(e) => handleCategoryChange(tx, e.target.value)}
                        className="appearance-none inline-flex items-center gap-1 pl-2 pr-5 py-0.5 rounded-md text-[10px] font-bold cursor-pointer transition-all border border-zinc-200/80 shadow-2xs"
                        style={{
                          backgroundColor: category ? category.bgLight : '#f4f4f5',
                          color: category ? category.color : '#71717a'
                        }}
                      >
                        <optgroup label={tx.type === 'expense' ? 'Gastos' : 'Ingresos'}>
                          {categories
                            .filter((c) => c.type === tx.type)
                            .map((c) => (
                              <option key={c.id} value={c.id} style={{ color: '#09090b', backgroundColor: '#ffffff' }}>
                                {c.name}
                              </option>
                            ))}
                        </optgroup>
                        <optgroup label="Otras">
                          {categories
                            .filter((c) => c.type !== tx.type)
                            .map((c) => (
                              <option key={c.id} value={c.id} style={{ color: '#09090b', backgroundColor: '#ffffff' }}>
                                {c.name} ({c.type === 'expense' ? 'Gasto' : 'Ingreso'})
                              </option>
                            ))}
                        </optgroup>
                      </select>
                      <ChevronDown className="w-2.5 h-2.5 text-zinc-400 pointer-events-none absolute right-1 top-1/2 -translate-y-1/2" />
                    </div>
                  ) : category ? (
                    <div className="mt-1">
                      <span 
                        className="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold"
                        style={{
                          backgroundColor: category.bgLight,
                          color: category.color
                        }}
                      >
                        {category.name}
                      </span>
                    </div>
                  ) : null}

                  {tx.note && (
                    <p className="text-[11px] text-zinc-400 mt-1 truncate">
                      {tx.note}
                    </p>
                  )}
                </div>

                <div className="text-right flex flex-col items-end justify-between self-stretch">
                  <span className={`text-base font-extrabold font-feature-settings-tnum ${isIncome ? 'text-[#0E6A3B]' : 'text-zinc-950'}`}>
                    {isIncome ? '+' : '-'}{formatCurrency(tx.amount)}
                  </span>

                  <div className="flex items-center gap-1 mt-2">
                    {isTxLocked ? (
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200"
                        title={`Mes cerrado y blindado contablemente (${formatMonthName(txMonth)}). Este apunte está protegido contra modificación o borrado.`}
                      >
                        <Lock className="w-3 h-3 text-[#0E6A3B] shrink-0" />
                        <span>Blindado</span>
                      </span>
                    ) : (
                      <>
                        {onEditTransaction && (
                          <button
                            type="button"
                            onClick={() => onEditTransaction(tx)}
                            className="p-1.5 text-zinc-500 hover:text-[#0E6A3B] rounded-lg hover:bg-emerald-50 cursor-pointer"
                            title="Editar apunte contable completo"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {onMoveTransactions && accounts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTxIds(new Set([tx.id]));
                              const altAccount = accounts.find((a) => a.id !== tx.accountId);
                              setTargetAccountIdForMove(altAccount ? altAccount.id : accounts[0]?.id || '');
                              setIsMoveModalOpen(true);
                            }}
                            className="p-1.5 text-zinc-400 hover:text-emerald-700 rounded-lg hover:bg-emerald-50 cursor-pointer"
                            title="Mover a otra cuenta"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`¿Eliminar movimiento "${tx.title}" de ${formatCurrency(tx.amount)}?`)) {
                              onDeleteTransaction(tx.id);
                            }
                          }}
                          className="p-1.5 text-zinc-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                          title="Eliminar movimiento"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <div className="py-8 text-center text-zinc-400 text-xs font-medium">
            No hay movimientos que coincidan con la búsqueda.
          </div>
        )}
      </div>

      {/* Modal para mover movimientos a otra cuenta bancaria */}
      {isMoveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-zinc-200 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-[#0E6A3B] flex items-center justify-center">
                  <ArrowRightLeft className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-zinc-950">
                    Mover movimientos de cuenta
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {selectedTxIds.size} movimiento(s) seleccionados
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMoveModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-600 p-1 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">
                  Cuenta bancaria de destino:
                </label>
                <select
                  value={targetAccountIdForMove}
                  onChange={(e) => setTargetAccountIdForMove(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-bold text-zinc-900 bg-white border border-zinc-300 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 cursor-pointer"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.bankName} - {acc.accountName} ({formatCurrency(acc.balance)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="p-3 bg-zinc-50 border border-zinc-200 rounded-xl">
                <label className="flex items-start gap-2.5 cursor-pointer text-xs text-zinc-700">
                  <input
                    type="checkbox"
                    checked={adjustBalancesOnMove}
                    onChange={(e) => setAdjustBalancesOnMove(e.target.checked)}
                    className="mt-0.5 rounded text-[#0E6A3B] focus:ring-emerald-500"
                  />
                  <div>
                    <span className="font-bold text-zinc-900 block">
                      Ajustar saldos automáticamente
                    </span>
                    <span className="text-[11px] text-zinc-500 leading-snug block mt-0.5">
                      Resta los importes de la cuenta de origen y los suma en la cuenta de destino, actualizando la fecha de saldo al movimiento más reciente.
                    </span>
                  </div>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
              <button
                type="button"
                onClick={() => setIsMoveModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmMove}
                className="px-4 py-2 text-xs font-bold bg-[#0E6A3B] hover:bg-[#0a522d] text-white rounded-xl shadow-xs transition-all cursor-pointer"
              >
                Mover y Guardar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Propagación de Categoría a meses idénticos */}
      {propagateModalData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div 
            className="bg-white rounded-2xl border border-zinc-200 shadow-2xl max-w-md w-full overflow-hidden p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-[#0E6A3B] flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-zinc-950">
                  ¿Aplicar a todos los meses idénticos?
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Aprendizaje de movimientos recurrentes
                </p>
              </div>
            </div>

            <div className="p-3 bg-zinc-50 border border-zinc-200/80 rounded-xl text-xs space-y-2">
              <p className="text-zinc-700">
                Has asignado la categoría{' '}
                <span className="font-extrabold text-emerald-800">
                  «{categories.find((c) => c.id === propagateModalData.newCatId)?.name || 'Categoría'}»
                </span>{' '}
                al movimiento:
              </p>
              <div className="bg-white p-2.5 rounded-lg border border-zinc-200 font-semibold text-zinc-900 truncate">
                {propagateModalData.tx.title}
              </div>
              {propagateModalData.filteredMatchingIds && propagateModalData.filteredMatchingIds.length > 1 ? (
                <div className="p-2.5 bg-emerald-50/80 border border-emerald-200 rounded-xl space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                    <Filter className="w-3.5 h-3.5 text-[#0E6A3B]" />
                    <span>Tienes un filtro activo en pantalla</span>
                  </div>
                  <p className="text-[11px] text-emerald-800 leading-relaxed">
                    Hay <strong className="font-extrabold">{propagateModalData.filteredMatchingIds.length} apuntes coincidentes en tu filtro actual</strong> (y un total de {propagateModalData.similarCount + 1} en todo el histórico). Puedes elegir cambiar solo los que ves filtrados o todo el histórico.
                  </p>
                </div>
              ) : propagateModalData.similarCount > 0 ? (
                <p className="text-zinc-600 leading-relaxed">
                  Hemos detectado <strong className="text-zinc-900 font-bold">{propagateModalData.similarCount} movimiento(s) adicionales</strong> con este mismo concepto recurrente en los demás meses de tu histórico.
                </p>
              ) : (
                <p className="text-zinc-600 leading-relaxed">
                  ¿Deseas aplicar este cambio solo a este apunte concreto o también guardarlo como regla aprendida para futuros extractos bancarios?
                </p>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-end gap-2 pt-2 border-t border-zinc-100 flex-wrap">
              <button
                type="button"
                onClick={() => setPropagateModalData(null)}
                className="w-full sm:w-auto px-3 py-2 text-xs font-semibold text-zinc-500 hover:text-zinc-800 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => handleConfirmPropagate(false)}
                className="w-full sm:w-auto px-3 py-2 text-xs font-bold text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-xl transition-all cursor-pointer"
              >
                Solo a este apunte (1)
              </button>
              {propagateModalData.filteredMatchingIds && propagateModalData.filteredMatchingIds.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    if (onBatchUpdateCategory && propagateModalData.filteredMatchingIds) {
                      onBatchUpdateCategory(propagateModalData.filteredMatchingIds, propagateModalData.newCatId);
                    }
                    setPropagateModalData(null);
                  }}
                  className="w-full sm:w-auto px-3.5 py-2 text-xs font-bold text-emerald-950 bg-emerald-100 hover:bg-emerald-200 border border-emerald-300 rounded-xl shadow-xs transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Filter className="w-3.5 h-3.5 text-[#0E6A3B]" />
                  <span>Solo a los {propagateModalData.filteredMatchingIds.length} filtrados</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleConfirmPropagate(true)}
                className="w-full sm:w-auto px-4 py-2 text-xs font-bold text-white bg-[#0E6A3B] hover:bg-[#0a522d] rounded-xl shadow-xs transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {propagateModalData.similarCount > 0
                    ? `A todos los del histórico (${propagateModalData.similarCount + 1})`
                    : 'Guardar y recordar para el futuro'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Asignación de Categoría por Lotes */}
      {isBatchCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div 
            className="bg-white rounded-2xl border border-zinc-200 shadow-2xl max-w-md w-full overflow-hidden p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-[#0E6A3B] flex items-center justify-center shrink-0">
                  <Tag className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-zinc-950">
                    Asignar Categoría por Lote
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {selectedTxIds.size} movimiento(s) seleccionados
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBatchCategoryModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                  Selecciona la nueva categoría a asignar:
                </label>
                <select
                  value={batchTargetCategoryId}
                  onChange={(e) => setBatchTargetCategoryId(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs font-bold text-zinc-900 bg-white border border-zinc-300 rounded-xl focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-600 cursor-pointer"
                >
                  <optgroup label="Categorías de Gastos">
                    {categories
                      .filter((c) => c.type === 'expense')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Categorías de Ingresos">
                    {categories
                      .filter((c) => c.type === 'income')
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </optgroup>
                </select>
              </div>
              <p className="text-[11px] text-zinc-500">
                Esta acción actualizará la categoría de todos los movimientos marcados ({selectedTxIds.size}) a la vez.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
              <button
                type="button"
                onClick={() => setIsBatchCategoryModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleApplyBatchCategory}
                className="px-4 py-2 text-xs font-bold bg-[#0E6A3B] hover:bg-[#0a522d] text-white rounded-xl shadow-xs transition-all cursor-pointer"
              >
                Aplicar Categoría
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
