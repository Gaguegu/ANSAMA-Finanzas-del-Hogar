import React, { useState, useMemo } from 'react';
import { 
  Building2, 
  CreditCard, 
  PiggyBank, 
  Copy, 
  Check, 
  RefreshCw, 
  Plus, 
  ShieldCheck, 
  Edit2, 
  Wifi, 
  TrendingUp, 
  LineChart, 
  Landmark, 
  Trash2, 
  AlertTriangle,
  AlertCircle,
  X,
  Calendar,
  FileSpreadsheet,
  Info,
  Eye,
  Lock,
  Archive,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { BankAccount, ArchivePeriod, Transaction, AccountType, MonthClosure } from '../types';
import { formatCurrency, formatRelativeTime, formatDate, formatMonthName, recalculateAccountBalanceFromTransactions, getAccountBalanceForMonth, isMonthLocked, getLatestLockedMonth, getAccountArchivePeriods } from '../utils/storage';
import { SyncAccountBalanceModal } from './SyncAccountBalanceModal';

interface BankAccountsListProps {
  accounts: BankAccount[];
  archivedAccounts?: BankAccount[];
  transactions?: Transaction[];
  onSyncBank: (bankId: 'bbva' | 'santander') => void;
  onOpenNewAccountModal: (initialType?: AccountType) => void;
  onEditAccount: (account: BankAccount) => void;
  onSaveAccount?: (account: BankAccount) => void;
  onDeleteAccount?: (accountId: string, accountName?: string) => void;
  onDeleteBank?: (bankId: string, bankName: string, accountIds: string[]) => void;
  onArchiveAccounts?: (accountIds: string[], archivedFromMonth: string, archiveReason?: string, archivedToMonth?: string) => void;
  onSaveArchivePeriods?: (accountId: string, periods: ArchivePeriod[]) => void;
  onReactivateAccounts?: (accountIds: string[], reactivateFromMonth?: string) => void;
  onOpenImportModal?: (targetAccountId?: string) => void;
  isSyncing: boolean;
  selectedMonth?: string;
  onSelectMonth?: (month: string) => void;
  availableMonths?: string[];
  monthlyClosures?: MonthClosure[];
}

export const BankAccountsList: React.FC<BankAccountsListProps> = ({
  accounts,
  archivedAccounts = [],
  transactions,
  onSyncBank,
  onOpenNewAccountModal,
  onEditAccount,
  onSaveAccount,
  onDeleteAccount,
  onDeleteBank,
  onArchiveAccounts,
  onSaveArchivePeriods,
  onReactivateAccounts,
  onOpenImportModal,
  isSyncing,
  selectedMonth,
  onSelectMonth,
  availableMonths = [],
  monthlyClosures = []
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [accountToSyncBalance, setAccountToSyncBalance] = useState<BankAccount | null>(null);
  const [accountToDelete, setAccountToDelete] = useState<BankAccount | null>(null);
  const isCurrentMonthLocked = Boolean(selectedMonth && isMonthLocked(selectedMonth, monthlyClosures));
  const [bankToDelete, setBankToDelete] = useState<{
    bankId: string;
    bankName: string;
    color: string;
    accounts: BankAccount[];
    total: number;
  } | null>(null);

  // Panel desplegable para consultar y reactivar bancos/depósitos vencidos o cancelados
  const [showArchivedPanel, setShowArchivedPanel] = useState<boolean>(false);

  // Modal para dar de baja / archivar un depósito, cuenta o banco entero sin borrar años cerrados
  const [archiveModalTarget, setArchiveModalTarget] = useState<{
    mode: 'account' | 'bank';
    title: string;
    subtitle: string;
    accounts: BankAccount[];
  } | null>(null);
  const [archiveFromMonth, setArchiveFromMonth] = useState<string>(() => {
    const yr = new Date().getFullYear() + 1;
    return `${yr}-01`;
  });
  const [archiveReason, setArchiveReason] = useState<string>('Depósito vencido');
  const [editingPeriods, setEditingPeriods] = useState<ArchivePeriod[]>([]);
  const [archiveConfirmChecked, setArchiveConfirmChecked] = useState<boolean>(false);
  const [confirmDeleteBankStep, setConfirmDeleteBankStep] = useState<boolean>(false);

  // Modal para reactivar una cuenta/depósito (a partir de ahora / mes concreto o quitando todas las bajas)
  const [reactivateModalTarget, setReactivateModalTarget] = useState<{
    title: string;
    subtitle: string;
    accounts: BankAccount[];
  } | null>(null);
  const [reactivateMode, setReactivateMode] = useState<'from_month' | 'all'>('from_month');
  const [reactivateFromMonthState, setReactivateFromMonthState] = useState<string>(() => new Date().toISOString().substring(0, 7));

  // Cuentas cuyo aviso de movimientos posteriores ha sido descartado por el usuario
  const [dismissedWarnings, setDismissedWarnings] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('ansama_dismissed_discrepancies');
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });

  const handleDismissWarning = (accountId: string) => {
    setDismissedWarnings((prev) => {
      const next = new Set(prev).add(accountId);
      try {
        localStorage.setItem('ansama_dismissed_discrepancies', JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
  };

  const currentMonthPrefix = new Date().toISOString().substring(0, 7);
  const isHistoricalMonth = Boolean(selectedMonth && selectedMonth !== currentMonthPrefix);

  // Reconstruir saldos y fechas de cada cuenta para el mes seleccionado
  const effectiveAccounts = useMemo(() => {
    if (!selectedMonth || selectedMonth === currentMonthPrefix) {
      return accounts.map((acc) => ({
        ...acc,
        balanceDate: acc.balanceDate || acc.lastSynced?.split('T')[0] || new Date().toISOString().split('T')[0],
        balanceSourceLabel: acc.balanceSourceLabel || 'Tiempo real'
      }));
    }
    return accounts.map((acc) => {
      const info = getAccountBalanceForMonth(acc, selectedMonth, transactions, monthlyClosures);
      return {
        ...acc,
        balance: info.balance,
        balanceDate: info.balanceDate,
        balanceSourceLabel: info.label,
        isAudited: info.isAudited
      };
    });
  }, [accounts, selectedMonth, currentMonthPrefix, transactions, monthlyClosures]);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const baseMonthStr = selectedMonth || currentMonthPrefix;
  const [baseYearNum, baseMonthNum] = baseMonthStr.split('-').map((n) => parseInt(n, 10));
  const nextJanuaryStr = `${baseYearNum + 1}-01`;
  const nextMonthStr = baseMonthNum === 12
    ? `${baseYearNum + 1}-01`
    : `${baseYearNum}-${String(baseMonthNum + 1).padStart(2, '0')}`;

  const currentYearJanuaryStr = `${baseYearNum}-01`;

  const maxAvailableMonth = availableMonths[0] || getLatestLockedMonth(monthlyClosures);

  const handlePrevPeriodMonth = () => {
    if (!selectedMonth || !onSelectMonth) return;
    const [y, m] = selectedMonth.split('-').map(Number);
    let prevM = m - 1;
    let prevY = y;
    if (prevM < 1) {
      prevM = 12;
      prevY -= 1;
    }
    if (prevY < 2025) return;
    onSelectMonth(`${prevY}-${String(prevM).padStart(2, '0')}`);
  };

  const handleNextPeriodMonth = () => {
    if (!selectedMonth || !onSelectMonth) return;
    const [y, m] = selectedMonth.split('-').map(Number);
    let nextM = m + 1;
    let nextY = y;
    if (nextM > 12) {
      nextM = 1;
      nextY += 1;
    }
    const nextStr = `${nextY}-${String(nextM).padStart(2, '0')}`;
    if (nextStr > maxAvailableMonth) return;
    onSelectMonth(nextStr);
  };

  const defaultArchiveReasonForAccount = (acc: BankAccount) =>
    acc.type === 'deposit'
      ? 'Depósito vencido'
      : acc.type === 'investment'
        ? 'Cartera liquidada'
        : 'Cuenta cerrada';

  const openArchiveAccountModal = (acc: BankAccount) => {
    const existing = getAccountArchivePeriods(acc);
    const defaultFrom = selectedMonth || nextJanuaryStr;
    const defaultReason = defaultArchiveReasonForAccount(acc);

    if (existing.length > 0) {
      setEditingPeriods(existing.map((p) => ({ ...p })));
      setArchiveFromMonth(existing[0].fromMonth);
      setArchiveReason(existing[0].reason || defaultReason);
    } else {
      const initialPeriod: ArchivePeriod = {
        id: `arch-${Date.now()}`,
        fromMonth: defaultFrom,
        reason: defaultReason
      };
      setEditingPeriods([initialPeriod]);
      setArchiveFromMonth(defaultFrom);
      setArchiveReason(defaultReason);
    }

    setArchiveConfirmChecked(false);
    setArchiveModalTarget({
      mode: 'account',
      title: existing.length > 0
        ? `Periodos de baja de ${acc.type === 'deposit' ? 'este depósito' : 'esta cuenta'}`
        : `¿Seguro que quieres dar de baja ${acc.type === 'deposit' ? 'este depósito' : 'esta cuenta'}?`,
      subtitle: `${acc.accountName} (${acc.bankName})`,
      accounts: [acc]
    });
  };

  const openArchiveBankModal = (group: { bankId: string; bankName: string; accounts: BankAccount[] }) => {
    const targetAccs = group.accounts;
    setArchiveFromMonth(nextJanuaryStr);
    setArchiveReason('Banco cancelado');
    setArchiveConfirmChecked(false);
    setArchiveModalTarget({
      mode: 'bank',
      title: `¿Seguro que quieres dar de baja las cuentas de ${group.bankName}?`,
      subtitle: `${targetAccs.length} ${targetAccs.length === 1 ? 'cuenta asociada' : 'cuentas asociadas'}`,
      accounts: targetAccs
    });
  };

  const openReactivateModal = (targetAccs: BankAccount[], title: string, subtitle: string) => {
    const hasOpenArchive = targetAccs.some((acc) =>
      getAccountArchivePeriods(acc).some((p) => !p.toMonth)
    );
    setReactivateMode(hasOpenArchive ? 'from_month' : 'all');
    setReactivateFromMonthState(currentMonthPrefix);
    setReactivateModalTarget({
      title,
      subtitle,
      accounts: targetAccs
    });
  };

  // Agrupar cuentas archivadas por entidad bancaria para el panel de Vencidos y Cancelados
  const archivedBankGroups = useMemo(() => {
    const map = new Map<string, {
      bankId: string;
      bankName: string;
      color: string;
      accounts: BankAccount[];
    }>();
    for (const acc of archivedAccounts) {
      const key = acc.bankId === 'other' ? (acc.bankName || 'other') : acc.bankId;
      if (!map.has(key)) {
        map.set(key, {
          bankId: acc.bankId,
          bankName: acc.bankName,
          color: acc.color || '#64748b',
          accounts: []
        });
      }
      map.get(key)!.accounts.push(acc);
    }
    return Array.from(map.values());
  }, [archivedAccounts]);

  // Compute transactions associated with bank selected for deletion
  const bankTransactionsCount = useMemo(() => {
    if (!bankToDelete || !transactions) return 0;
    const idSet = new Set(bankToDelete.accounts.map((a) => a.id));
    return transactions.filter((t) => idSet.has(t.accountId)).length;
  }, [bankToDelete, transactions]);

  // Specialized accounts
  const investmentAccounts = effectiveAccounts.filter((a) => a.type === 'investment');
  const depositAccounts = effectiveAccounts.filter((a) => a.type === 'deposit');
  const investmentTotal = investmentAccounts.reduce((sum, a) => sum + a.balance, 0);
  const depositTotal = depositAccounts.reduce((sum, a) => sum + a.balance, 0);

  const investmentLatestDate = useMemo(() => {
    return investmentAccounts.reduce<string | undefined>((latest, acc) => {
      if (!acc.balanceDate) return latest;
      if (!latest || acc.balanceDate > latest) return acc.balanceDate;
      return latest;
    }, undefined);
  }, [investmentAccounts]);

  const depositLatestDate = useMemo(() => {
    return depositAccounts.reduce<string | undefined>((latest, acc) => {
      if (!acc.balanceDate) return latest;
      if (!latest || acc.balanceDate > latest) return acc.balanceDate;
      return latest;
    }, undefined);
  }, [depositAccounts]);

  // Standard banking accounts (checking, savings, credit)
  const bankingAccounts = effectiveAccounts.filter((a) => a.type !== 'investment' && a.type !== 'deposit');

  // Dynamically group banking accounts by bank entity and track latest balance date per bank
  const bankGroups = useMemo(() => {
    const map = new Map<string, { 
      bankId: string; 
      bankName: string; 
      color: string; 
      accounts: typeof effectiveAccounts; 
      total: number;
      latestDate?: string;
    }>();
    for (const acc of bankingAccounts) {
      const key = acc.bankId === 'other' ? (acc.bankName || 'other') : acc.bankId;
      if (!map.has(key)) {
        map.set(key, {
          bankId: acc.bankId,
          bankName: acc.bankName,
          color: acc.color || '#0E6A3B',
          accounts: [],
          total: 0,
          latestDate: undefined
        });
      }
      const group = map.get(key)!;
      group.accounts.push(acc);
      group.total += acc.balance;
      if (acc.balanceDate) {
        if (!group.latestDate || acc.balanceDate > group.latestDate) {
          group.latestDate = acc.balanceDate;
        }
      }
    }
    return Array.from(map.values());
  }, [bankingAccounts]);

  const renderAccountCard = (account: BankAccount) => {
    const isCredit = account.type === 'credit';
    const isSavings = account.type === 'savings';
    const isInvestment = account.type === 'investment';
    const isDeposit = account.type === 'deposit';

    const recalc = transactions ? recalculateAccountBalanceFromTransactions(account, transactions) : null;
    
    // Comprobar si el saldo de la cuenta proviene de un cierre mensual auditado oficial (ej: fin de agosto)
    const isAuditedClosure = monthlyClosures.some(c => 
      c.isClosed && 
      c.auditedBalances && 
      c.auditedBalances[account.id] !== undefined &&
      Math.abs(c.auditedBalances[account.id] - account.balance) < 0.01
    );

    // O si la fecha del saldo coincide con el fin de un mes cerrado
    const isClosedMonthEndDate = monthlyClosures.some(c => {
      if (!c.isClosed) return false;
      const [y, m] = c.month.split('-');
      const lastDay = new Date(parseInt(y, 10), parseInt(m, 10), 0).getDate();
      const endStr = `${c.month}-${String(lastDay).padStart(2, '0')}`;
      return account.balanceDate === endStr;
    });

    const isCertifiedClosure = isAuditedClosure || isClosedMonthEndDate;

    // Solo hay discrepancia si la cuenta NO está avalada por un cierre oficial auditado
    const hasDiscrepancy = Boolean(
      !isHistoricalMonth &&
      !isCertifiedClosure &&
      recalc && 
      recalc.hasNewerTransactions && 
      recalc.transactionCount > 0 && 
      Math.abs(recalc.calculatedBalance - account.balance) >= 0.01
    );

    // Si tiene saldo cerrado oficial pero hay movimientos de un mes posterior pendiente de nuevo extracto:
    const hasPendingNextMonthMovements = Boolean(
      !isHistoricalMonth &&
      isCertifiedClosure &&
      recalc &&
      recalc.hasNewerTransactions &&
      recalc.transactionCount > 0
    );

    return (
      <div
        key={account.id}
        id={`account-card-${account.id}`}
        className="relative bg-white rounded-xl border-2 border-emerald-600/25 hover:border-emerald-600/60 hover:shadow-xs transition-all p-4 sm:p-5 flex flex-col justify-between group overflow-hidden"
      >
        {/* Accent colored top strip */}
        <div 
          className="absolute top-0 left-0 right-0 h-1"
          style={{ backgroundColor: account.color || '#0E6A3B' }}
        />

        <div>
          {/* Top row: card type & status badge (never clipped) */}
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              {isInvestment ? (
                <div className="w-7 h-5 rounded-xs bg-emerald-100 border border-emerald-300 flex items-center justify-center text-[#0E6A3B] shadow-2xs shrink-0">
                  <TrendingUp className="w-3.5 h-3.5" />
                </div>
              ) : isDeposit ? (
                <div className="w-7 h-5 rounded-xs bg-sky-100 border border-sky-300 flex items-center justify-center text-sky-700 shadow-2xs shrink-0">
                  <Landmark className="w-3.5 h-3.5" />
                </div>
              ) : (
                /* Mini gold EMV chip graphic */
                <div className="w-7 h-5 rounded-xs bg-amber-200/80 border border-amber-300/80 flex items-center justify-center p-0.5 shadow-2xs shrink-0">
                  <div className="w-full h-full border border-amber-400/60 rounded-[1px] grid grid-cols-2 gap-0.5">
                    <div className="bg-amber-300/40"></div>
                    <div className="bg-amber-300/40"></div>
                  </div>
                </div>
              )}

              <Wifi className="w-3.5 h-3.5 text-zinc-400 rotate-90 shrink-0" />

              <span className={`text-[11px] font-extrabold uppercase tracking-wider truncate ${
                isInvestment ? 'text-[#0E6A3B]' : isDeposit ? 'text-sky-700' : 'text-zinc-600'
              }`}>
                {isInvestment ? 'Cuenta de Valores' : isDeposit ? 'Depósito Plazo Fijo' : isCredit ? 'Tarjeta Crédito' : isSavings ? 'Ahorro' : 'Cuenta Corriente'}
              </span>
            </div>

            {(() => {
              const accPeriods = getAccountArchivePeriods(account);
              if (accPeriods.length > 0) {
                const firstP = accPeriods[0];
                const badgeText =
                  accPeriods.length > 1
                    ? `${accPeriods.length} bajas`
                    : firstP.toMonth
                      ? `Baja ${firstP.fromMonth}→${firstP.toMonth}`
                      : `Baja ${firstP.fromMonth}`;
                return (
                  <button
                    type="button"
                    onClick={() => openArchiveAccountModal(account)}
                    className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 hover:border-amber-400 px-2 py-0.5 rounded-full shrink-0 transition-colors cursor-pointer"
                    title="Pulsa para modificar la fecha de baja o añadir otro periodo de baja"
                  >
                    <Archive className="w-3 h-3 text-amber-700" />
                    <span>{badgeText}</span>
                    <Edit2 className="w-2.5 h-2.5 text-amber-700/80" />
                  </button>
                );
              }
              return (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full shrink-0">
                  <ShieldCheck className="w-3 h-3 text-[#0E6A3B]" />
                  Activa
                </span>
              );
            })()}
          </div>

          {/* Action toolbar: wraps cleanly so all buttons including "Dar de baja" are always visible */}
          <div className="flex flex-wrap items-center gap-1.5 mb-3 pb-2.5 border-b border-zinc-100">
            <button
              onClick={() => {
                if (isCurrentMonthLocked && selectedMonth) {
                  alert(`El mes de ${formatMonthName(selectedMonth)} está blindado oficialmente para proteger los saldos bancarios. Para ajustar o sincronizar un saldo, primero debes desblindar el mes pulsando el candado verde en la cabecera.`);
                  return;
                }
                setAccountToSyncBalance(account);
              }}
              className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg transition-all cursor-pointer ${
                isCurrentMonthLocked
                  ? 'text-zinc-600 bg-zinc-100 hover:bg-zinc-200 border border-zinc-300'
                  : 'text-zinc-700 bg-zinc-100 hover:bg-zinc-200/90 border border-zinc-200'
              }`}
              title={isCurrentMonthLocked ? 'Mes blindado: desblinda primero para modificar saldos' : `Ajustar o sincronizar saldo de ${account.accountName}`}
            >
              {isCurrentMonthLocked ? <Lock className="w-3 h-3 text-[#0E6A3B]" /> : <RefreshCw className="w-3 h-3 text-[#0E6A3B]" />}
              <span>Saldo</span>
            </button>

            {onOpenImportModal && (
              <button
                onClick={() => onOpenImportModal(account.id)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 px-2 py-1 rounded-lg transition-all cursor-pointer"
                title={`Importar extracto Excel/CSV directamente a esta cuenta (${account.accountName})`}
              >
                <FileSpreadsheet className="w-3 h-3 text-[#0E6A3B]" />
                <span>Importar</span>
              </button>
            )}

            {(onSaveArchivePeriods || onArchiveAccounts) && (() => {
              const accPeriods = getAccountArchivePeriods(account);
              return (
                <button
                  type="button"
                  onClick={() => openArchiveAccountModal(account)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 px-2 py-1 rounded-lg transition-all cursor-pointer"
                  title={accPeriods.length > 0 ? 'Modificar fechas de baja o añadir otro periodo de baja' : 'Dar de baja esta cuenta/depósito para uno o varios periodos'}
                >
                  <Archive className="w-3 h-3 text-amber-700" />
                  <span>{accPeriods.length > 0 ? `Bajas (${accPeriods.length})` : 'Dar de baja'}</span>
                </button>
              );
            })()}

            {onReactivateAccounts && getAccountArchivePeriods(account).some((p) => !p.toMonth) && (
              <button
                type="button"
                onClick={() =>
                  openReactivateModal(
                    [account],
                    `Reactivar ${account.type === 'deposit' ? 'depósito' : 'cuenta'}`,
                    `${account.accountName} (${account.bankName})`
                  )
                }
                className="inline-flex items-center gap-1 text-[11px] font-bold text-white bg-[#0E6A3B] hover:bg-[#0a522d] px-2 py-1 rounded-lg transition-all cursor-pointer"
                title="Volver a activar a partir de este mes u otro mes sin tocar los meses anteriores"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reanudar</span>
              </button>
            )}

            <div className="flex items-center gap-1 ml-auto">
              <button
                onClick={() => onEditAccount(account)}
                className="p-1.5 text-zinc-500 hover:text-zinc-900 rounded-lg hover:bg-zinc-100 border border-transparent hover:border-zinc-200 transition-colors cursor-pointer"
                title="Editar cuenta (nombre, tipo de producto, banco)"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              {onDeleteAccount && (
                <button
                  type="button"
                  onClick={() => setAccountToDelete(account)}
                  className="p-1.5 text-zinc-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors cursor-pointer"
                  title="Eliminar cuenta permanentemente"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Account name and Bank name */}
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="text-base font-bold text-zinc-950 leading-snug">
              {account.accountName}
            </h4>
          </div>
          <p className="text-[11px] font-bold text-zinc-500 mt-0.5">
            {account.bankName}
          </p>

          {/* Masked Card / Account digits & IBAN */}
          <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-zinc-100">
            <div className="flex items-center gap-2 text-xs font-mono text-zinc-500 font-semibold">
              <span className="tracking-widest">{account.accountNumberMasked}</span>
            </div>
            <button
              onClick={() => copyToClipboard(account.iban, account.id)}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-700 hover:text-zinc-950 bg-zinc-50 hover:bg-zinc-100 border border-zinc-200/90 rounded-md transition-colors cursor-pointer"
              title="Copiar IBAN o referencia"
            >
              {copiedId === account.id ? (
                <>
                  <Check className="w-3 h-3 text-[#0E6A3B]" />
                  <span className="text-[#0E6A3B] font-bold">Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3 text-zinc-400" />
                  <span>{isInvestment || isDeposit ? 'Ref' : 'IBAN'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Balance and sync info */}
        <div className="mt-4 pt-3 border-t border-zinc-100 flex items-end justify-between">
          <div>
            <span className="text-[11px] font-medium text-zinc-400 block">
              {isInvestment ? 'Valor liquidativo' : isDeposit ? 'Capital depositado' : 'Saldo disponible'}
            </span>
            <span
              className={`text-xl sm:text-2xl font-black tracking-tight font-feature-settings-tnum block ${
                account.balance < 0 ? 'text-rose-600' : isDeposit ? 'text-sky-950' : 'text-zinc-950'
              }`}
            >
              {formatCurrency(account.balance)}
            </span>
            {account.balanceDate && (
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-50/90 text-[10px] font-bold text-[#0E6A3B] border border-emerald-200/80">
                  <Calendar className="w-2.5 h-2.5" />
                  Saldo a: {formatDate(account.balanceDate)}
                </span>
                {account.balanceSourceLabel && (
                  <span className="text-[10px] font-semibold text-zinc-500 bg-zinc-100 px-1.5 py-0.5 rounded border border-zinc-200/70">
                    {account.balanceSourceLabel}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="text-right">
            <span className="text-[10px] text-zinc-400 block">
              Actualizado {formatRelativeTime(account.lastSynced)}
            </span>
            <span className={`text-[11px] font-bold ${
              isDeposit && account.balance <= 0 ? 'text-zinc-500' : 'text-zinc-700'
            }`}>
              {isInvestment 
                ? 'Cartera activa' 
                : isDeposit 
                  ? (account.balance > 0 ? 'Depósito vigente' : 'Depósito vencido / Liquidado') 
                  : isCredit 
                    ? 'Disposición autorizada' 
                    : 'Fondos disponibles'}
            </span>
          </div>
        </div>

        {/* Selector directo de Mes y Año en cada tarjeta de cuenta con flechas atrás/adelante */}
        {selectedMonth && onSelectMonth && (
          <div className="mt-3 pt-2.5 border-t border-zinc-100 flex items-center justify-between gap-1.5 print:hidden">
            <button
              type="button"
              onClick={handlePrevPeriodMonth}
              disabled={selectedMonth <= '2025-01'}
              className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors shrink-0 ${
                selectedMonth <= '2025-01'
                  ? 'bg-zinc-50 border-zinc-200 text-zinc-300 cursor-not-allowed'
                  : 'bg-zinc-50 hover:bg-emerald-50 border-zinc-200 hover:border-emerald-300 text-zinc-700 hover:text-[#0E6A3B] cursor-pointer'
              }`}
              title="Mes anterior"
              aria-label="Mes anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="relative flex-1 min-w-0">
              <select
                value={selectedMonth}
                onChange={(e) => onSelectMonth(e.target.value)}
                className="w-full h-7 appearance-none pl-2.5 pr-6 rounded-lg bg-emerald-50/75 hover:bg-emerald-100/80 border border-emerald-200/90 text-emerald-950 font-bold text-[11px] text-center cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500 truncate"
                title="Mes y año consultado. Pulsa para cambiar o usa las flechas."
              >
                {!availableMonths.includes(selectedMonth) && (
                  <option value={selectedMonth}>{formatMonthName(selectedMonth)}</option>
                )}
                {availableMonths.map((m) => {
                  const mClosure = monthlyClosures.find((c) => c.month === m);
                  const prefix = mClosure?.isLocked || mClosure?.isClosed ? '🔒 ' : '🔓 ';
                  return (
                    <option key={m} value={m}>
                      {prefix}{formatMonthName(m)}
                    </option>
                  );
                })}
              </select>
              <ChevronDown className="w-3 h-3 text-emerald-800 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
            </div>

            <button
              type="button"
              onClick={handleNextPeriodMonth}
              disabled={selectedMonth >= maxAvailableMonth}
              className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors shrink-0 ${
                selectedMonth >= maxAvailableMonth
                  ? 'bg-zinc-50 border-zinc-200 text-zinc-300 cursor-not-allowed'
                  : 'bg-zinc-50 hover:bg-emerald-50 border-zinc-200 hover:border-emerald-300 text-zinc-700 hover:text-[#0E6A3B] cursor-pointer'
              }`}
              title="Mes siguiente"
              aria-label="Mes siguiente"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Caso A: Cuenta con saldo oficial cerrado/auditado y movimientos posteriores pendientes de extracto */}
        {hasPendingNextMonthMovements && recalc && (
          <div className="mt-3.5 pt-3 border-t border-sky-200/90 bg-sky-50/80 -mx-4 -mb-4 sm:-mx-5 sm:-mb-5 p-3.5 sm:px-4 rounded-b-xl space-y-2">
            <div className="flex items-start gap-2 text-xs">
              <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
              <div className="flex-1">
                <span className="font-bold text-sky-950 block">
                  Movimientos posteriores pendientes de extracto
                </span>
                <p className="text-[11px] text-sky-800 leading-snug">
                  Saldo oficial cerrado al {formatDate(account.balanceDate)}: <strong className="font-mono font-extrabold text-sky-950">{formatCurrency(account.balance)}</strong>. Hay {recalc.transactionCount} movimiento(s) registrados con fecha posterior que se conciliarán al importar el extracto del mes siguiente.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              {onOpenImportModal && (
                <button
                  type="button"
                  onClick={() => onOpenImportModal(account.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold rounded-lg shadow-2xs transition-all cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Importar extracto</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setAccountToSyncBalance(account)}
                className="px-2.5 py-1.5 bg-white hover:bg-zinc-100 text-zinc-700 text-xs font-semibold rounded-lg border border-sky-300 transition-all cursor-pointer"
              >
                Ver movimientos posteriores
              </button>
            </div>
          </div>
        )}

        {/* Caso B: Cuenta sin cierre auditado donde los movimientos no concuerdan */}
        {hasDiscrepancy && recalc && (
          <div className="mt-3.5 pt-3 border-t border-amber-200/90 bg-amber-50/90 -mx-4 -mb-4 sm:-mx-5 sm:-mb-5 p-3.5 sm:px-4 rounded-b-xl space-y-2.5">
            <div className="flex items-start gap-2 text-xs">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <span className="font-bold text-amber-950 block">
                  Movimientos posteriores registrados
                </span>
                <p className="text-[11px] text-amber-800 leading-snug">
                  Hay {recalc.transactionCount} movimientos desde el {formatDate(account.balanceDate)}. Puedes revisar la conciliación o mantener tu saldo fijado de {formatCurrency(account.balance)}.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAccountToSyncBalance(account)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-amber-800 hover:bg-amber-900 text-white text-xs font-bold rounded-lg shadow-2xs transition-all cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Revisar conciliación de saldo</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div id="section-bank-accounts" className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-emerald-50/80 via-white to-emerald-50/40 p-4 sm:p-5 rounded-2xl border-2 border-[#0E6A3B]/45 shadow-xs ring-1 ring-emerald-950/5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-100/90 border border-emerald-300/80 flex items-center justify-center text-[#0E6A3B] shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base sm:text-lg font-black text-zinc-950">Saldos por Entidad Bancaria</h3>
              <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-[#0E6A3B] border border-emerald-300">
                {accounts.length} {accounts.length === 1 ? 'Cuenta' : 'Cuentas'}
              </span>
            </div>
            <p className="text-xs text-zinc-600 mt-0.5">
              {selectedMonth ? (
                <>Control consolidado al cierre de <strong className="text-[#092B19]">{formatMonthName(selectedMonth)}</strong></>
              ) : (
                <>Control consolidado de saldos, cuentas corrientes, depósitos y carteras</>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto">
          {(onArchiveAccounts || onReactivateAccounts) && (
            <button
              type="button"
              onClick={() => setShowArchivedPanel((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer shadow-2xs ${
                showArchivedPanel
                  ? 'bg-amber-700 text-white border-amber-800'
                  : archivedAccounts.length > 0
                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                    : 'bg-zinc-50 hover:bg-zinc-100 text-zinc-700 border-zinc-200'
              }`}
              title="Consultar depósitos vencidos y bancos o cuentas canceladas para poder reanudarlos en cualquier momento"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Vencidos y Cancelados</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                showArchivedPanel
                  ? 'bg-white/20 text-white'
                  : archivedAccounts.length > 0
                    ? 'bg-amber-200 text-amber-950'
                    : 'bg-zinc-200 text-zinc-700'
              }`}>
                {archivedAccounts.length}
              </span>
              {showArchivedPanel ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}

          <button
            onClick={() => onOpenNewAccountModal('checking')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#0E6A3B] hover:bg-[#0a522d] rounded-xl transition-all cursor-pointer shadow-xs active:scale-95"
          >
            <Plus className="w-3.5 h-3.5" />
            Añadir Cuenta
          </button>
        </div>
      </div>

      {/* Panel Desplegable: Bancos, Cuentas y Depósitos Vencidos o Cancelados */}
      {showArchivedPanel && (
        <div className="bg-amber-50/40 border-2 border-amber-400/60 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-amber-200/80">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 text-amber-800 flex items-center justify-center shrink-0">
                <Archive className="w-4.5 h-4.5" />
              </div>
              <div>
                <h4 className="text-sm sm:text-base font-black text-zinc-950">
                  Bancos, Cuentas y Depósitos Vencidos o Cancelados
                </h4>
                <p className="text-[11px] text-zinc-600 leading-snug">
                  Ocultos en los meses posteriores a su baja para mantener limpio el nuevo año, pero sus datos permanecen intactos en los años cerrados. Pulsa <strong>Reanudar / Activar</strong> si vuelves a contratarlos.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowArchivedPanel(false)}
              className="self-end sm:self-auto px-2.5 py-1 text-xs font-bold text-zinc-600 hover:text-zinc-900 bg-white border border-zinc-200 rounded-lg cursor-pointer"
            >
              Ocultar
            </button>
          </div>

          {archivedAccounts.length === 0 ? (
            <div className="bg-white/80 border border-dashed border-amber-300 rounded-xl p-6 text-center space-y-1.5">
              <p className="text-xs font-bold text-zinc-800">
                No tienes ningún banco ni depósito en estado vencido o cancelado.
              </p>
              <p className="text-[11px] text-zinc-500 max-w-lg mx-auto">
                Cuando venza un depósito o canceles un banco al cerrar el año, pulsa el icono <Archive className="w-3 h-3 inline text-amber-700" /> <strong>Dar de baja</strong> en la tarjeta del depósito o en la cabecera del banco para retirarlo de los próximos años sin perder los años cerrados.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {archivedBankGroups.map((group) => (
                <div
                  key={`arch-${group.bankId}-${group.bankName}`}
                  className="bg-white rounded-xl border border-amber-200/90 overflow-hidden shadow-2xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 bg-zinc-50/90 border-b border-zinc-200/80">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: group.color }}
                      />
                      <span className="font-black text-sm text-zinc-900">{group.bankName}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                        {group.accounts.length} {group.accounts.length === 1 ? 'producto dado de baja' : 'productos dados de baja'}
                      </span>
                    </div>

                    {onReactivateAccounts && group.accounts.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          openReactivateModal(
                            group.accounts,
                            `Reactivar ${group.bankName}`,
                            `${group.accounts.length} productos de ${group.bankName}`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-[#0E6A3B] hover:bg-[#0a522d] rounded-lg shadow-2xs transition-colors cursor-pointer self-start sm:self-auto"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reanudar Todo el Banco</span>
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-zinc-100">
                    {group.accounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-amber-50/30 transition-colors"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-sm text-zinc-950">{acc.accountName}</span>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                              acc.type === 'deposit'
                                ? 'bg-sky-50 text-sky-800 border-sky-200'
                                : acc.type === 'investment'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-zinc-100 text-zinc-700 border-zinc-200'
                            }`}>
                              {acc.type === 'deposit' ? 'Depósito Plazo Fijo' : acc.type === 'investment' ? 'Cuenta Valores' : acc.type === 'savings' ? 'Ahorro' : 'Cuenta Corriente'}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300">
                              {acc.archiveReason || 'Vencido / Cancelado'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
                            <span className="font-mono">{acc.accountNumberMasked}</span>
                            <span>•</span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {getAccountArchivePeriods(acc).map((p, idx) => (
                                <span key={p.id || idx} className="font-semibold text-amber-900 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                  {getAccountArchivePeriods(acc).length > 1 ? `Baja ${idx + 1}: ` : 'Oculto '}
                                  {p.toMonth
                                    ? `${formatMonthName(p.fromMonth)} – ${formatMonthName(p.toMonth)}`
                                    : `desde ${formatMonthName(p.fromMonth)}`}
                                </span>
                              ))}
                            </div>
                            <span>•</span>
                            <span>
                              Último saldo registrado: <strong className="text-zinc-800 font-feature-settings-tnum">{formatCurrency(acc.balance)}</strong>
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          {(onSaveArchivePeriods || onArchiveAccounts) && (
                            <button
                              type="button"
                              onClick={() => openArchiveAccountModal(acc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl transition-colors cursor-pointer"
                              title="Modificar fechas de baja o añadir otro periodo de baja"
                            >
                              <Calendar className="w-3.5 h-3.5 text-amber-700" />
                              <span>Cambiar / Añadir bajas</span>
                            </button>
                          )}
                          {onReactivateAccounts && (() => {
                            const hasOpenPeriod = getAccountArchivePeriods(acc).some((p) => !p.toMonth);
                            return (
                              <button
                                type="button"
                                onClick={() =>
                                  openReactivateModal(
                                    [acc],
                                    `Reactivar ${acc.type === 'deposit' ? 'depósito' : 'cuenta'}`,
                                    `${acc.accountName} (${acc.bankName})`
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#0E6A3B] hover:bg-[#0a522d] rounded-xl shadow-2xs transition-all cursor-pointer active:scale-95"
                                title={hasOpenPeriod ? 'Activar a partir de este mes u otro mes, o quitar la baja por completo' : 'Quitar los periodos de baja anteriores o ajustar fecha'}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>{hasOpenPeriod ? 'Reanudar / Activar' : 'Quitar bajas'}</span>
                              </button>
                            );
                          })()}
                          {onDeleteAccount && (
                            <button
                              type="button"
                              onClick={() => setAccountToDelete(acc)}
                              className="p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg border border-transparent hover:border-rose-200 transition-colors cursor-pointer"
                              title="Eliminar definitivamente de todo el historial"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Empty State when 0 accounts */}
      {accounts.length === 0 && (
        <div className="bg-white border-2 border-dashed border-emerald-600/30 rounded-2xl p-8 sm:p-12 text-center space-y-4 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#0E6A3B] flex items-center justify-center mx-auto shadow-2xs">
            <Building2 className="w-7 h-7" />
          </div>
          <div className="space-y-1">
            <h4 className="font-black text-zinc-950 text-lg">¡Tu aplicación está limpia y lista para tus bancos!</h4>
            <p className="text-xs sm:text-sm text-zinc-600 max-w-md mx-auto leading-relaxed">
              No tienes ninguna cuenta registrada aún. Pulsa en <strong>Añadir Cuenta</strong> para registrar tu primera entidad (CaixaBank, ING, Sabadell, Openbank o cualquier otra), cuenta de ahorro, depósito o valores.
            </p>
          </div>
          <button
            onClick={() => onOpenNewAccountModal('checking')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-[#0E6A3B] hover:bg-[#0a522d] rounded-xl shadow-xs cursor-pointer active:scale-95"
          >
            <Plus className="w-4 h-4" />
            Añadir Mi Primer Banco o Cuenta
          </button>
        </div>
      )}

      {/* DYNAMIC BANK GROUPS (Only banks that actually have accounts will show up!) */}
      {bankGroups.map((group) => {
        const isBBVA = group.bankId === 'bbva';
        const isSantander = group.bankId === 'santander';

        return (
          <div 
            key={group.bankId + group.bankName} 
            className="bg-white border-2 border-emerald-600/40 rounded-2xl shadow-sm ring-1 ring-emerald-950/5 overflow-hidden"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:p-5 border-b border-emerald-100/90 bg-gradient-to-r from-emerald-50/40 via-white to-zinc-50/40">
              <div className="flex items-center gap-3">
                <div 
                  className="w-11 h-11 rounded-xl flex items-center justify-center text-white font-black text-sm tracking-wider shadow-xs"
                  style={{ backgroundColor: group.color }}
                >
                  {isBBVA ? 'BBVA' : isSantander ? 'SAN' : group.bankName.substring(0, 3).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="font-black text-zinc-950 text-base">{group.bankName}</h4>
                    <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                      {group.accounts.length} {group.accounts.length === 1 ? 'cuenta' : 'cuentas'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <p className="text-xs text-zinc-600">
                      Posición global {group.bankName}: <span className="font-extrabold text-[#0E6A3B] font-feature-settings-tnum">{formatCurrency(group.total)}</span>
                    </p>
                    {group.latestDate && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-[11px] font-bold text-[#0E6A3B] border border-emerald-200 shadow-2xs">
                        <Calendar className="w-3 h-3 text-[#0E6A3B]" />
                        Saldo a: {formatDate(group.latestDate)}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                {/* Botón Importar Extracto para este Banco */}
                {onOpenImportModal && (
                  <button
                    type="button"
                    onClick={() => {
                      // Si el banco tiene cuentas, pasar la primera de ellas como destino por defecto
                      const firstAccountId = group.accounts[0]?.id;
                      onOpenImportModal(firstAccountId);
                    }}
                    title={`Importar extracto de ${group.bankName} (.xlsx o .csv)`}
                    className="flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-emerald-950 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl transition-all cursor-pointer shadow-2xs active:scale-95"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#0E6A3B]" />
                    <span>Importar Extracto</span>
                  </button>
                )}

                {/* Bank sync button only if BBVA or Santander */}
                {(isBBVA || isSantander) && (
                  <button
                    onClick={() => onSyncBank(isBBVA ? 'bbva' : 'santander')}
                    disabled={isSyncing}
                    className="flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-zinc-800 bg-zinc-50 hover:bg-zinc-100 border border-zinc-200 rounded-xl transition-colors cursor-pointer shadow-2xs"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>Simular</span>
                  </button>
                )}

                {/* Botón Eliminar Banco */}
                {onDeleteBank && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteBankStep(false);
                      setBankToDelete(group);
                    }}
                    className="flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100/80 border border-rose-200/90 rounded-xl transition-colors cursor-pointer shadow-2xs"
                    title={`Eliminar o dar de baja ${group.bankName}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Eliminar Banco</span>
                  </button>
                )}
              </div>
            </div>

            <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              {group.accounts.map(renderAccountCard)}
            </div>
          </div>
        );
      })}

      {/* Recuadro Cuentas de Valores (Inversión, Fondos y Acciones) resaltado con verde */}
      {investmentAccounts.length > 0 && (
        <div className="bg-white border-2 border-emerald-600/50 rounded-2xl shadow-sm ring-1 ring-emerald-950/5 overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:p-5 border-b border-emerald-100 bg-gradient-to-r from-emerald-50/70 via-white to-emerald-50/40">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#092B19] flex items-center justify-center text-emerald-400 font-black text-xs shadow-xs border border-emerald-800">
                <LineChart className="w-5 h-5 text-emerald-400" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="font-black text-zinc-950 text-base">Cuentas de Valores e Inversión</h4>
                  <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-[#0E6A3B] border border-emerald-300">
                    Cartera Activa
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  <p className="text-xs text-zinc-600">
                    Valor liquidativo consolidado: <span className="font-extrabold text-[#0E6A3B] font-feature-settings-tnum">{formatCurrency(investmentTotal)}</span>
                  </p>
                  {investmentLatestDate && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-[11px] font-bold text-[#0E6A3B] border border-emerald-200 shadow-2xs">
                      <Calendar className="w-3 h-3 text-[#0E6A3B]" />
                      Saldo a: {formatDate(investmentLatestDate)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              onClick={() => onOpenNewAccountModal('investment')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#0E6A3B] hover:bg-[#0a522d] rounded-xl transition-all self-start sm:self-auto cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              Añadir Cartera de Valores
            </button>
          </div>

          <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
            {investmentAccounts.map(renderAccountCard)}
          </div>
        </div>
      )}

      {/* Recuadro Depósitos a Plazo Fijo */}
      {depositAccounts.length > 0 && (
        <div className="bg-white border-2 border-sky-600/50 rounded-2xl shadow-sm ring-1 ring-sky-950/5 overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:p-5 border-b border-sky-100 bg-gradient-to-r from-sky-50/70 via-white to-sky-50/40">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-sky-700 flex items-center justify-center text-white font-black text-xs shadow-xs border border-sky-800">
                <Landmark className="w-5 h-5 text-sky-100" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="font-black text-zinc-950 text-base">Depósitos a Plazo Fijo</h4>
                  <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-300">
                    Rendimiento Garantizado
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  <p className="text-xs text-zinc-600">
                    Capital total en depósitos: <span className="font-extrabold text-sky-800 font-feature-settings-tnum">{formatCurrency(depositTotal)}</span>
                  </p>
                  {depositLatestDate && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 text-[11px] font-bold text-sky-800 border border-sky-200 shadow-2xs">
                      <Calendar className="w-3 h-3 text-sky-700" />
                      Saldo a: {formatDate(depositLatestDate)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              onClick={() => onOpenNewAccountModal('deposit')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-sky-700 hover:bg-sky-800 rounded-xl transition-all self-start sm:self-auto cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              Añadir Depósito
            </button>
          </div>

          <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
            {depositAccounts.map(renderAccountCard)}
          </div>
        </div>
      )}

      {/* Modal de confirmación para eliminar o dar de baja la Entidad Bancaria */}
      {bankToDelete && (
        <div 
          id="delete-bank-modal-backdrop"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div 
            id="delete-bank-modal-content"
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-rose-200 animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-rose-100 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-base sm:text-lg font-black text-zinc-950">
                    ¿Quieres dar de baja o eliminar {bankToDelete.bankName}?
                  </h4>
                  <span className="text-xs text-rose-600 font-bold block mt-0.5">
                    Confirma si has pulsado por error o qué acción deseas realizar
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteBankStep(false);
                  setBankToDelete(null);
                }}
                className="p-1.5 text-zinc-400 hover:text-zinc-700 rounded-lg hover:bg-zinc-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs text-zinc-600">
              {/* Aviso preventivo contra clics accidentales */}
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 space-y-1">
                <span className="font-bold flex items-center gap-1.5 text-amber-900">
                  <Archive className="w-4 h-4 text-amber-700 shrink-0" />
                  ¿Solo quieres dar de baja este banco (o pulsaste por error)?
                </span>
                <p className="text-[11px] text-amber-900 leading-relaxed">
                  Si el banco se canceló pero quieres <strong>conservar todo el historial de años cerrados</strong>, pulsa <strong>«Dar de baja (Conservar historial)»</strong>. Si pulsaste el botón por error, pulsa <strong>«Cancelar»</strong>.
                </p>
              </div>

              <div className="bg-rose-50/70 border border-rose-200/90 rounded-xl p-3.5 space-y-3 text-zinc-700">
                <div className="flex items-start gap-2.5">
                  <div className="w-2 h-2 rounded-full bg-rose-500 mt-1 shrink-0" />
                  <div className="flex-1">
                    <span className="font-bold text-zinc-900 block">
                      {bankToDelete.accounts.length} {bankToDelete.accounts.length === 1 ? 'cuenta bancaria asociada' : 'cuentas bancarias asociadas'}:
                    </span>
                    <ul className="mt-1.5 space-y-1.5 text-[11px] text-zinc-600">
                      {bankToDelete.accounts.map((acc) => (
                        <li key={acc.id} className="flex items-center justify-between bg-white/70 px-2.5 py-1 rounded-lg border border-rose-100">
                          <span className="font-medium text-zinc-800">
                            • {acc.accountName} <span className="font-mono text-zinc-400">({acc.accountNumberMasked})</span>
                          </span>
                          <span className="font-bold text-zinc-900 font-feature-settings-tnum">{formatCurrency(acc.balance)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 pt-2.5 border-t border-rose-200/60">
                  <div className="w-2 h-2 rounded-full bg-rose-500 mt-1 shrink-0" />
                  <div className="flex-1">
                    <span className="font-bold text-zinc-900">
                      {bankTransactionsCount} {bankTransactionsCount === 1 ? 'movimiento del historial' : 'movimientos del historial'} y saldo {formatCurrency(bankToDelete.total)}
                    </span>
                    <p className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
                      Si eliges Eliminar definitivamente, todo este historial se borrará de forma irreversible (incluidos años cerrados).
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {confirmDeleteBankStep && (
              <div className="mt-3 p-3 rounded-xl bg-rose-100/90 border border-rose-300 text-xs text-rose-950 font-semibold">
                ⚠️ Última comprobación: ¿Confirmas que deseas eliminar para siempre <strong>{bankToDelete.bankName}</strong> y todos sus movimientos históricos?
              </div>
            )}

            <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-3 border-t border-zinc-100">
              {onArchiveAccounts ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = bankToDelete;
                    setConfirmDeleteBankStep(false);
                    setBankToDelete(null);
                    openArchiveBankModal(target);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl transition-colors cursor-pointer"
                  title="Recomendado: oculta este banco en próximos años pero conserva intactos todos los años cerrados"
                >
                  <Archive className="w-3.5 h-3.5 text-amber-700" />
                  <span>Dar de baja (Conservar historial)</span>
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteBankStep(false);
                    setBankToDelete(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-zinc-700 hover:text-zinc-950 bg-zinc-100 hover:bg-zinc-200/80 rounded-xl transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                {!confirmDeleteBankStep ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteBankStep(true)}
                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-xl transition-all cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar definitivamente...
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const accountIds = bankToDelete.accounts.map((a) => a.id);
                      if (onDeleteBank) {
                        onDeleteBank(bankToDelete.bankId, bankToDelete.bankName, accountIds);
                      }
                      setConfirmDeleteBankStep(false);
                      setBankToDelete(null);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 active:scale-95 rounded-xl transition-all shadow-xs cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Sí, eliminar {bankToDelete.bankName}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmación para eliminar cuenta individual */}
      {accountToDelete && (() => {
        const isAlreadyArchived =
          getAccountArchivePeriods(accountToDelete).length > 0 || Boolean(accountToDelete.isArchived);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-zinc-200">
              <div className="flex items-center gap-3 text-rose-600 mb-3">
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                  <Trash2 className="w-5 h-5 text-rose-600" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-zinc-950">
                    {isAlreadyArchived
                      ? '¿Eliminar definitivamente esta cuenta?'
                      : '¿Quieres dar de baja o eliminar esta cuenta?'}
                  </h3>
                  <p className="text-xs text-zinc-500 font-medium">{accountToDelete.accountName} ({accountToDelete.bankName})</p>
                </div>
              </div>

              <p className="text-xs text-zinc-600 leading-relaxed mb-4">
                {isAlreadyArchived ? (
                  <>
                    Esta cuenta ya está dada de baja (sus años cerrados se conservan intactos). Si pulsaste por error, pulsa <strong>Cancelar</strong>. Si quieres cambiar las fechas de baja, pulsa <strong>Modificar baja</strong>. <strong>Sí, eliminar</strong> la borrará definitivamente de todo el historial.
                  </>
                ) : (
                  <>
                    Si pulsaste por error, pulsa <strong>Cancelar</strong>. Si venció o ya no la usas pero quieres mantener los años cerrados intactos, pulsa <strong>Dar de baja</strong>. Eliminar la borrará definitivamente de todo el historial.
                  </>
                )}
              </p>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-zinc-100">
                {(onSaveArchivePeriods || onArchiveAccounts) ? (
                  <button
                    type="button"
                    onClick={() => {
                      const acc = accountToDelete;
                      setAccountToDelete(null);
                      openArchiveAccountModal(acc);
                    }}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl transition-colors cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5 text-amber-700" />
                    <span>{isAlreadyArchived ? 'Modificar baja' : 'Dar de baja (Conservar años)'}</span>
                  </button>
                ) : (
                  <div />
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAccountToDelete(null)}
                    className="px-4 py-2 text-xs font-semibold text-zinc-700 hover:text-zinc-950 bg-zinc-100 hover:bg-zinc-200/80 rounded-xl transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (onDeleteAccount) {
                        onDeleteAccount(accountToDelete.id, accountToDelete.accountName);
                      }
                      setAccountToDelete(null);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 active:scale-95 rounded-xl transition-all shadow-xs cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Sí, eliminar
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal para Dar de Baja / Archivar Banco o Depósito conservando años cerrados */}
      {archiveModalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setArchiveModalTarget(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border-2 border-amber-300 animate-in zoom-in-95 duration-200 space-y-4 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-amber-100 border border-amber-300 text-amber-800 flex items-center justify-center shrink-0">
                  <Archive className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-base font-black text-zinc-950">{archiveModalTarget.title}</h4>
                  <p className="text-xs font-semibold text-zinc-500">{archiveModalTarget.subtitle}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setArchiveModalTarget(null)}
                className="p-1.5 text-zinc-400 hover:text-zinc-700 rounded-lg hover:bg-zinc-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mensaje de confirmación por si pulsó por error */}
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <p className="text-[11px] leading-relaxed">
                <strong>¿Seguro que quieres darlo de baja?</strong> Si has pulsado el botón por equivocación, pulsa <strong>Cancelar</strong> y todo quedará exactamente como estaba.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-emerald-50/90 border border-emerald-200 text-xs text-emerald-950 space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0E6A3B] shrink-0" />
                <span>Sin necesidad de desblindar ningún mes</span>
              </div>
              <p className="text-[11px] text-emerald-900 leading-relaxed">
                No tienes que desblindar ningún mes cerrado. Si vuelves a contratar esta cuenta/depósito más adelante, puedes marcar una baja <strong>Temporal (Desde – Hasta)</strong> y añadir <strong>varios periodos de baja</strong> en el mismo año o en años distintos.
              </p>
            </div>

            {archiveModalTarget.mode === 'account' && archiveModalTarget.accounts.length === 1 ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-zinc-900">
                    Periodos de baja ({editingPeriods.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const targetAcc = archiveModalTarget.accounts[0];
                      const nextId = `arch-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
                      setEditingPeriods((prev) => [
                        ...prev,
                        {
                          id: nextId,
                          fromMonth: selectedMonth || nextJanuaryStr,
                          reason: defaultArchiveReasonForAccount(targetAcc)
                        }
                      ]);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#0E6A3B] bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Añadir otro periodo de baja</span>
                  </button>
                </div>

                {editingPeriods.length === 0 ? (
                  <div className="p-4 rounded-xl bg-zinc-50 border border-dashed border-zinc-300 text-center space-y-2">
                    <p className="text-xs font-semibold text-zinc-700">
                      No hay periodos de baja activos. Si guardas ahora, la cuenta quedará activa en todos los meses.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {editingPeriods.map((period, idx) => {
                      const isTemporal = Boolean(period.toMonth);
                      const hasRangeError = Boolean(period.toMonth && period.toMonth < period.fromMonth);
                      return (
                        <div
                          key={period.id || idx}
                          className="p-3.5 rounded-xl bg-zinc-50/90 border border-zinc-200 space-y-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-zinc-900">
                              Periodo de baja #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditingPeriods((prev) => prev.filter((_, i) => i !== idx))}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-rose-700 hover:bg-rose-50 rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Quitar</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                                Baja desde el mes (inclusive):
                              </label>
                              <input
                                type="month"
                                min="2025-01"
                                max="2035-12"
                                value={period.fromMonth}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditingPeriods((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            fromMonth: val,
                                            toMonth: item.toMonth && item.toMonth < val ? val : item.toMonth
                                          }
                                        : item
                                    )
                                  );
                                }}
                                className="w-full px-2.5 py-1.5 text-xs font-bold rounded-lg bg-white border border-zinc-300 text-zinc-900"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                                Tipo de baja:
                              </label>
                              <div className="grid grid-cols-2 gap-1 bg-white p-0.5 rounded-lg border border-zinc-300">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingPeriods((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, toMonth: undefined } : item))
                                    )
                                  }
                                  className={`py-1 px-1.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                                    !isTemporal
                                      ? 'bg-[#0E6A3B] text-white'
                                      : 'text-zinc-600 hover:bg-zinc-100'
                                  }`}
                                >
                                  Indefinida
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingPeriods((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, toMonth: item.toMonth || item.fromMonth } : item
                                      )
                                    )
                                  }
                                  className={`py-1 px-1.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                                    isTemporal
                                      ? 'bg-amber-600 text-white'
                                      : 'text-zinc-600 hover:bg-zinc-100'
                                  }`}
                                >
                                  Temporal
                                </button>
                              </div>
                            </div>
                          </div>

                          {isTemporal && (
                            <div>
                              <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                                Último mes de baja (Hasta inclusive — luego vuelve a estar activa):
                              </label>
                              <input
                                type="month"
                                min={period.fromMonth}
                                max="2035-12"
                                value={period.toMonth || period.fromMonth}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setEditingPeriods((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, toMonth: val } : item))
                                  );
                                }}
                                className="w-full px-2.5 py-1.5 text-xs font-bold rounded-lg bg-white border border-amber-300 text-zinc-900"
                              />
                              {hasRangeError && (
                                <p className="text-[11px] font-bold text-rose-600 mt-1">
                                  El mes final debe ser igual o posterior al mes de inicio.
                                </p>
                              )}
                            </div>
                          )}

                          <div>
                            <label className="block text-[11px] font-bold text-zinc-700 mb-1">
                              Motivo:
                            </label>
                            <div className="flex flex-wrap gap-1 mb-1.5">
                              {['Depósito vencido', 'Vencido y recontratado luego', 'Cuenta cerrada', 'Capital liquidado'].map((chip) => (
                                <button
                                  key={chip}
                                  type="button"
                                  onClick={() =>
                                    setEditingPeriods((prev) =>
                                      prev.map((item, i) => (i === idx ? { ...item, reason: chip } : item))
                                    )
                                  }
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border cursor-pointer ${
                                    period.reason === chip
                                      ? 'bg-amber-600 text-white border-amber-700'
                                      : 'bg-white text-amber-900 border-amber-200 hover:bg-amber-50'
                                  }`}
                                >
                                  {chip}
                                </button>
                              ))}
                            </div>
                            <input
                              type="text"
                              value={period.reason || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setEditingPeriods((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, reason: val } : item))
                                );
                              }}
                              placeholder="Ej: Vencido en feb, recontratado en jun..."
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white border border-zinc-200 text-zinc-900"
                            />
                          </div>

                          <p className="text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-200/80 rounded-lg px-2.5 py-1.5">
                            {period.toMonth
                              ? `Oculta de ${formatMonthName(period.fromMonth)} a ${formatMonthName(period.toMonth)}. Vuelve a mostrarse el mes siguiente.`
                              : `Oculta desde ${formatMonthName(period.fromMonth)} en adelante.`}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-50 border border-zinc-200 hover:border-amber-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={archiveConfirmChecked}
                    onChange={(e) => setArchiveConfirmChecked(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-zinc-300 text-amber-700 focus:ring-amber-600 cursor-pointer"
                  />
                  <span className="text-xs font-semibold text-zinc-800 leading-snug">
                    Confirmo que quiero guardar {editingPeriods.length === 0 ? 'la reactivación completa' : `${editingPeriods.length} ${editingPeriods.length === 1 ? 'periodo de baja' : 'periodos de baja'}`} para <strong>{archiveModalTarget.subtitle}</strong>.
                  </span>
                </label>

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-zinc-100">
                  <button
                    type="button"
                    onClick={() => setArchiveModalTarget(null)}
                    className="px-4 py-2 text-xs font-semibold text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-xl cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={
                      !archiveConfirmChecked ||
                      editingPeriods.some((p) => !p.fromMonth || (p.toMonth && p.toMonth < p.fromMonth))
                    }
                    onClick={() => {
                      const targetAcc = archiveModalTarget.accounts[0];
                      if (!archiveConfirmChecked) return;
                      if (onSaveArchivePeriods) {
                        onSaveArchivePeriods(targetAcc.id, editingPeriods);
                      } else if (onArchiveAccounts && editingPeriods[0]) {
                        onArchiveAccounts(
                          [targetAcc.id],
                          editingPeriods[0].fromMonth,
                          editingPeriods[0].reason,
                          editingPeriods[0].toMonth
                        );
                      }
                      setArchiveConfirmChecked(false);
                      setArchiveModalTarget(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl shadow-xs transition-all ${
                      archiveConfirmChecked &&
                      !editingPeriods.some((p) => !p.fromMonth || (p.toMonth && p.toMonth < p.fromMonth))
                        ? 'text-white bg-amber-700 hover:bg-amber-800 cursor-pointer active:scale-95'
                        : 'text-zinc-400 bg-zinc-200 cursor-not-allowed'
                    }`}
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>{editingPeriods.length === 0 ? 'Reactivar Cuenta' : 'Guardar Bajas'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {archiveModalTarget.accounts.length > 1 && (
                  <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3 space-y-1.5">
                    <span className="text-[11px] font-bold text-zinc-700 block">
                      Productos incluidos en la baja ({archiveModalTarget.accounts.length}):
                    </span>
                    <ul className="space-y-1 text-[11px] text-zinc-600">
                      {archiveModalTarget.accounts.map((acc) => (
                        <li key={acc.id} className="flex items-center justify-between">
                          <span className="font-medium text-zinc-800">• {acc.accountName}</span>
                          <span className="font-bold font-feature-settings-tnum text-zinc-900">{formatCurrency(acc.balance)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Selección del mes de corte */}
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-zinc-800">
                    ¿A partir de qué mes deja de utilizarse? *
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setArchiveFromMonth(currentYearJanuaryStr)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                        archiveFromMonth === currentYearJanuaryStr
                          ? 'bg-[#0E6A3B] text-white border-[#0E6A3B]'
                          : 'bg-zinc-100 text-zinc-700 border-zinc-200 hover:bg-zinc-200'
                      }`}
                    >
                      Desde Enero {baseYearNum}
                    </button>
                    <button
                      type="button"
                      onClick={() => setArchiveFromMonth(nextJanuaryStr)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                        archiveFromMonth === nextJanuaryStr
                          ? 'bg-[#0E6A3B] text-white border-[#0E6A3B]'
                          : 'bg-zinc-100 text-zinc-700 border-zinc-200 hover:bg-zinc-200'
                      }`}
                    >
                      Desde Enero {baseYearNum + 1} (Nuevo Año)
                    </button>
                    <button
                      type="button"
                      onClick={() => setArchiveFromMonth(baseMonthStr)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                        archiveFromMonth === baseMonthStr
                          ? 'bg-[#0E6A3B] text-white border-[#0E6A3B]'
                          : 'bg-zinc-100 text-zinc-700 border-zinc-200 hover:bg-zinc-200'
                      }`}
                    >
                      Desde {formatMonthName(baseMonthStr)}
                    </button>
                  </div>
                  <input
                    type="month"
                    min="2025-01"
                    max="2035-12"
                    value={archiveFromMonth}
                    onChange={(e) => setArchiveFromMonth(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-bold rounded-xl bg-zinc-50 border border-zinc-200 focus:bg-white text-zinc-900"
                  />
                </div>

                {/* Motivo */}
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-zinc-800">
                    Motivo (se mostrará en Vencidos y Cancelados)
                  </label>
                  <input
                    type="text"
                    value={archiveReason}
                    onChange={(e) => setArchiveReason(e.target.value)}
                    placeholder="Ej: Banco cancelado..."
                    className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-50 border border-zinc-200 focus:bg-white text-zinc-900 font-medium"
                  />
                </div>

                {/* Casilla obligatoria de confirmación para evitar bajas por error */}
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-50 border border-zinc-200 hover:border-amber-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={archiveConfirmChecked}
                    onChange={(e) => setArchiveConfirmChecked(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-zinc-300 text-amber-700 focus:ring-amber-600 cursor-pointer"
                  />
                  <span className="text-xs font-semibold text-zinc-800 leading-snug">
                    Sí, confirmo que quiero dar de baja <strong>{archiveModalTarget.subtitle}</strong> a partir de <strong>{formatMonthName(archiveFromMonth)}</strong>.
                  </span>
                </label>

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-zinc-100">
                  <button
                    type="button"
                    onClick={() => setArchiveModalTarget(null)}
                    className="px-4 py-2 text-xs font-semibold text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-xl cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={!archiveConfirmChecked || !archiveFromMonth}
                    onClick={() => {
                      if (!archiveFromMonth || !archiveConfirmChecked) return;
                      if (onArchiveAccounts) {
                        onArchiveAccounts(
                          archiveModalTarget.accounts.map((a) => a.id),
                          archiveFromMonth,
                          archiveReason
                        );
                      }
                      setArchiveConfirmChecked(false);
                      setArchiveModalTarget(null);
                      setShowArchivedPanel(true);
                    }}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl shadow-xs transition-all ${
                      archiveConfirmChecked && archiveFromMonth
                        ? 'text-white bg-amber-700 hover:bg-amber-800 cursor-pointer active:scale-95'
                        : 'text-zinc-400 bg-zinc-200 cursor-not-allowed'
                    }`}
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Sí, Dar de Baja</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal para Reactivar / Reanudar Cuenta o Banco (a partir de ahora o por completo) */}
      {reactivateModalTarget && onReactivateAccounts && (() => {
        const prevMonthOfTarget = (() => {
          if (!reactivateFromMonthState || reactivateFromMonthState.length < 7) return '';
          const [ry, rm] = reactivateFromMonthState.split('-').map(Number);
          return rm === 1 ? `${ry - 1}-12` : `${ry}-${String(rm - 1).padStart(2, '0')}`;
        })();
        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-zinc-200 max-w-lg w-full p-5 sm:p-6 space-y-4 animate-in zoom-in-95 max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0E6A3B] flex items-center justify-center shrink-0">
                    <RotateCcw className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-zinc-950">{reactivateModalTarget.title}</h3>
                    <p className="text-xs font-semibold text-zinc-600">{reactivateModalTarget.subtitle}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReactivateModalTarget(null)}
                  className="p-1 text-zinc-400 hover:text-zinc-700 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5">
                {/* Opción 1: Activar a partir de un mes concreto */}
                <div
                  onClick={() => setReactivateMode('from_month')}
                  className={`rounded-xl border p-3.5 transition-all cursor-pointer space-y-2.5 ${
                    reactivateMode === 'from_month'
                      ? 'border-[#0E6A3B] bg-emerald-50/40 ring-1 ring-[#0E6A3B]/30'
                      : 'border-zinc-200 bg-zinc-50/70 hover:border-zinc-300'
                  }`}
                >
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="radio"
                      name="reactivateMode"
                      checked={reactivateMode === 'from_month'}
                      onChange={() => setReactivateMode('from_month')}
                      className="mt-0.5 w-4 h-4 text-[#0E6A3B] focus:ring-[#0E6A3B] cursor-pointer"
                    />
                    <div className="space-y-0.5">
                      <span className="text-xs font-black text-zinc-950 block">
                        Activar a partir de un mes concreto (Recomendado)
                      </span>
                      <span className="text-[11px] text-zinc-600 leading-snug block">
                        Mantiene la baja intacta en los meses anteriores cerrados/blindados y vuelve a activar la cuenta desde el mes elegido en adelante.
                      </span>
                    </div>
                  </label>

                  {reactivateMode === 'from_month' && (
                    <div className="pl-6 space-y-2 pt-1" onClick={(e) => e.stopPropagation()}>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setReactivateFromMonthState(currentMonthPrefix)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                            reactivateFromMonthState === currentMonthPrefix
                              ? 'bg-[#0E6A3B] text-white border-[#0E6A3B]'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                          }`}
                        >
                          Este mes ({formatMonthName(currentMonthPrefix)})
                        </button>
                        {selectedMonth && selectedMonth !== currentMonthPrefix && (
                          <button
                            type="button"
                            onClick={() => setReactivateFromMonthState(nextMonthStr)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                              reactivateFromMonthState === nextMonthStr
                                ? 'bg-[#0E6A3B] text-white border-[#0E6A3B]'
                                : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                            }`}
                          >
                            Desde {formatMonthName(nextMonthStr)}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setReactivateFromMonthState(nextJanuaryStr)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                            reactivateFromMonthState === nextJanuaryStr
                              ? 'bg-[#0E6A3B] text-white border-[#0E6A3B]'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                          }`}
                        >
                          Enero {baseYearNum + 1}
                        </button>
                      </div>

                      <input
                        type="month"
                        min="2025-01"
                        max="2035-12"
                        value={reactivateFromMonthState}
                        onChange={(e) => setReactivateFromMonthState(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-bold rounded-xl bg-white border border-zinc-300 text-zinc-900"
                      />

                      {prevMonthOfTarget && (
                        <p className="text-[11px] font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 leading-snug">
                          La baja anterior se cerrará en <strong>{formatMonthName(prevMonthOfTarget)}</strong> (para los meses que ya estaban de baja) y volverá a mostrarse activa desde <strong>{formatMonthName(reactivateFromMonthState)}</strong> en adelante.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Opción 2: Quitar todas las bajas */}
                <div
                  onClick={() => setReactivateMode('all')}
                  className={`rounded-xl border p-3.5 transition-all cursor-pointer ${
                    reactivateMode === 'all'
                      ? 'border-amber-500 bg-amber-50/40 ring-1 ring-amber-400/30'
                      : 'border-zinc-200 bg-zinc-50/70 hover:border-zinc-300'
                  }`}
                >
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="radio"
                      name="reactivateMode"
                      checked={reactivateMode === 'all'}
                      onChange={() => setReactivateMode('all')}
                      className="mt-0.5 w-4 h-4 text-amber-700 focus:ring-amber-600 cursor-pointer"
                    />
                    <div className="space-y-0.5">
                      <span className="text-xs font-black text-zinc-950 block">
                        Quitar todas las bajas por completo
                      </span>
                      <span className="text-[11px] text-zinc-600 leading-snug block">
                        Borra todos los periodos de baja guardados y hace visible la cuenta en todos los meses y años (útil si te equivocaste al darla de baja).
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setReactivateModalTarget(null)}
                  className="px-4 py-2 text-xs font-semibold text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={reactivateMode === 'from_month' && !reactivateFromMonthState}
                  onClick={() => {
                    const ids = reactivateModalTarget.accounts.map((a) => a.id);
                    if (reactivateMode === 'from_month' && reactivateFromMonthState) {
                      onReactivateAccounts(ids, reactivateFromMonthState);
                    } else {
                      onReactivateAccounts(ids);
                    }
                    setReactivateModalTarget(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#0E6A3B] hover:bg-[#0a522d] rounded-xl shadow-xs transition-all cursor-pointer active:scale-95"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {reactivateMode === 'from_month'
                      ? `Activar desde ${formatMonthName(reactivateFromMonthState)}`
                      : 'Quitar Todas las Bajas'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal de Sincronización y Ajuste de Saldo */}
      <SyncAccountBalanceModal
        isOpen={Boolean(accountToSyncBalance)}
        onClose={() => setAccountToSyncBalance(null)}
        account={accountToSyncBalance}
        transactions={transactions || []}
        monthlyClosures={monthlyClosures}
        selectedMonth={selectedMonth}
        onSaveAccount={(updated) => {
          if (onSaveAccount) onSaveAccount(updated);
          setAccountToSyncBalance(null);
        }}
      />

    </div>
  );
};
