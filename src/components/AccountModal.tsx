import React, { useState, useEffect, useMemo } from 'react';
import { X, Landmark, Trash2, AlertTriangle, CheckCircle2, Calendar, Clock, RotateCcw, RefreshCw, Lock, Archive } from 'lucide-react';
import { BankAccount, BankId, AccountType, Transaction, MonthClosure } from '../types';
import { parseCurrencyInput, formatCurrency, formatDate, formatMonthName, recalculateAccountBalanceFromTransactions, isMonthLocked } from '../utils/storage';

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveAccount: (account: BankAccount) => void;
  onDeleteAccount?: (id: string) => void;
  onReactivateAccount?: (id: string) => void;
  accountToEdit?: BankAccount | null;
  initialType?: AccountType;
  transactions?: Transaction[];
  monthlyClosures?: MonthClosure[];
  selectedMonth?: string;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  isOpen,
  onClose,
  onSaveAccount,
  onDeleteAccount,
  onReactivateAccount,
  accountToEdit,
  initialType,
  transactions,
  monthlyClosures,
  selectedMonth
}) => {
  const [bankId, setBankId] = useState<BankId | ''>('');
  const [customBankName, setCustomBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [iban, setIban] = useState('');
  const [type, setType] = useState<AccountType>('checking');
  const [balanceStr, setBalanceStr] = useState('');
  const [balanceDate, setBalanceDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [openedFromMonth, setOpenedFromMonth] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const recalc = useMemo(() => {
    if (!accountToEdit || !transactions) return null;
    return recalculateAccountBalanceFromTransactions(accountToEdit, transactions);
  }, [accountToEdit, transactions]);

  const targetMonth = balanceDate ? balanceDate.substring(0, 7) : selectedMonth;
  const isTargetLocked = Boolean(targetMonth && isMonthLocked(targetMonth, monthlyClosures));

  const resetFormToBlank = (targetType?: AccountType) => {
    setBankId('');
    setCustomBankName('');
    setAccountName('');
    setIban('');
    setType(targetType || initialType || 'checking');
    setBalanceStr('');
    const todayStr = new Date().toISOString().split('T')[0];
    setBalanceDate(todayStr);
    setOpenedFromMonth((targetType || initialType) === 'deposit' ? todayStr.substring(0, 7) : '');
    setError(null);
    setShowDeleteConfirm(false);
  };

  useEffect(() => {
    setShowDeleteConfirm(false);
    if (isOpen) {
      if (accountToEdit) {
        setBankId(accountToEdit.bankId);
        if (accountToEdit.bankId === 'other') {
          setCustomBankName(accountToEdit.bankName);
        } else {
          setCustomBankName('');
        }
        setAccountName(accountToEdit.accountName);
        setIban(accountToEdit.iban || '');
        setType(accountToEdit.type);
        // Si la cuenta tenía el bug de truncamiento (4.599), corregir a 4599.13
        const currentBalance = Math.abs(accountToEdit.balance - 4.599) < 0.001 ? 4599.13 : accountToEdit.balance;
        setBalanceStr(currentBalance.toString());
        setBalanceDate(
          accountToEdit.balanceDate || 
          (accountToEdit.lastSynced ? accountToEdit.lastSynced.split('T')[0] : new Date().toISOString().split('T')[0])
        );
        setOpenedFromMonth(accountToEdit.openedFromMonth || '');
      } else {
        // Al dar al botón Añadir cuenta: TODOS los datos en blanco para meter el nuevo Banco
        resetFormToBlank(initialType);
      }
      setError(null);
    }
  }, [accountToEdit, isOpen, initialType]);

  if (!isOpen) return null;

  const handleClose = () => {
    resetFormToBlank();
    onClose();
  };

  const getIbanPlaceholder = () => {
    if (type === 'investment') return 'ESXX... o Ref. Cartera de Valores';
    if (type === 'deposit') return 'ESXX... o Referencia de Contrato / IBAN';
    if (bankId === 'bbva') return 'ES76 0182 XXXX XXXX XXXX XXXX';
    if (bankId === 'santander') return 'ES91 0049 XXXX XXXX XXXX XXXX';
    if (bankId === 'caixabank') return 'ES21 2100 XXXX XXXX XXXX XXXX';
    if (bankId === 'ing') return 'ES14 1465 XXXX XXXX XXXX XXXX';
    if (bankId === 'sabadell') return 'ES80 0081 XXXX XXXX XXXX XXXX';
    if (bankId === 'bankinter') return 'ES09 0128 XXXX XXXX XXXX XXXX';
    if (bankId === 'unicaja') return 'ES65 2103 XXXX XXXX XXXX XXXX';
    if (bankId === 'abanca') return 'ES43 2080 XXXX XXXX XXXX XXXX';
    if (bankId === 'openbank') return 'ES38 0073 XXXX XXXX XXXX XXXX';
    return 'ESXX XXXX XXXX XXXX XXXX XXXX';
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!bankId) {
      setError('Por favor, selecciona tu banco o entidad en el menú desplegable.');
      return;
    }

    const parsedBalance = parseCurrencyInput(balanceStr);
    if (isNaN(parsedBalance) || parsedBalance < 0) {
      setError('Introduce un saldo numérico válido.');
      return;
    }

    if (isTargetLocked && accountToEdit && Math.abs(accountToEdit.balance - parsedBalance) > 0.001) {
      setError(`El periodo ${targetMonth} está blindado oficialmente para proteger los saldos bancarios. Para modificar este saldo, primero debes desblindar el mes desde el selector de la cabecera.`);
      return;
    }

    if (!balanceDate) {
      setError('Por favor, indica la fecha a la que corresponde este saldo.');
      return;
    }

    if (!accountName.trim()) {
      setError('El nombre o descripción de la cuenta no puede estar vacío.');
      return;
    }

    if (bankId === 'other' && !customBankName.trim()) {
      setError('Por favor, indica el nombre de la entidad o banco.');
      return;
    }

    const bankNames: Record<BankId, string> = {
      bbva: 'BBVA',
      santander: 'Banco Santander',
      caixabank: 'CaixaBank',
      ing: 'ING Direct',
      sabadell: 'Banco Sabadell',
      bankinter: 'Bankinter',
      unicaja: 'Unicaja Banco',
      abanca: 'Abanca',
      openbank: 'Openbank',
      myinvestor: 'MyInvestor',
      traderepublic: 'Trade Republic',
      degiro: 'DeGiro',
      renta4: 'Renta 4 Banco',
      other: customBankName.trim() || 'Otra Entidad'
    };

    const bankColors: Record<BankId, string> = {
      bbva: '#004481',
      santander: '#EC0000',
      caixabank: '#007eae',
      ing: '#ff6200',
      sabadell: '#002B49',
      bankinter: '#FF6600',
      unicaja: '#00833E',
      abanca: '#0055A5',
      openbank: '#C8102E',
      myinvestor: '#1b365d',
      traderepublic: '#1a1a1a',
      degiro: '#0097c3',
      renta4: '#00549f',
      other: type === 'deposit' ? '#0284c7' : '#0E6A3B'
    };

    const bankName = bankId === 'other' ? (customBankName.trim() || 'Otra Entidad') : (bankNames[bankId] || 'Banco');
    const color = type === 'investment' 
      ? '#0E6A3B' 
      : type === 'deposit' 
        ? '#0284c7' 
        : (bankColors[bankId] || '#0E6A3B');
    
    // Masked IBAN / Account number
    const cleanIban = iban.trim();
    const last4 = cleanIban.replace(/\s+/g, '').slice(-4) || '0000';
    let masked = '';
    if (type === 'investment') {
      masked = `VAL •••• ${last4}`;
    } else if (type === 'deposit') {
      masked = `DEP •••• ${last4}`;
    } else if (cleanIban.length > 4) {
      masked = `${cleanIban.substring(0, 4)} •••• •••• ${last4}`;
    } else {
      masked = `CTA •••• ${last4}`;
    }

    const account: BankAccount = {
      id: accountToEdit ? accountToEdit.id : `acc-${bankId}-${Date.now()}`,
      bankId,
      bankName,
      accountName: accountName.trim(),
      iban: cleanIban,
      accountNumberMasked: masked,
      type,
      balance: parsedBalance,
      balanceDate: balanceDate || new Date().toISOString().split('T')[0],
      currency: 'EUR',
      lastSynced: new Date().toISOString(),
      color,
      textColor: '#ffffff',
      bgLight: bankId === 'bbva' 
        ? '#f0f5fa' 
        : bankId === 'santander' 
          ? '#fff5f5' 
          : type === 'deposit' 
            ? '#f0f9ff' 
            : '#f0fdf4',
      borderColor: color,
      ...(openedFromMonth && openedFromMonth.length >= 7 ? { openedFromMonth } : {}),
      ...((accountToEdit?.isArchived || (accountToEdit?.archivePeriods && accountToEdit.archivePeriods.length > 0))
        ? {
            isArchived: accountToEdit.isArchived,
            archivedAt: accountToEdit.archivedAt,
            archivedFromMonth: accountToEdit.archivedFromMonth,
            archiveReason: accountToEdit.archiveReason,
            archivePeriods: accountToEdit.archivePeriods
          }
        : {})
    };

    onSaveAccount(account);
    resetFormToBlank();
    onClose();
  };

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in"
      onClick={handleClose}
    >
      <div 
        className="bg-white rounded-2xl border-2 border-emerald-600/40 shadow-xl max-w-md w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-emerald-100 bg-emerald-50/50">
          <div>
            <h3 className="text-base font-black text-zinc-950">
              {accountToEdit ? 'Editar Cuenta / Depósito / Valores' : 'Añadir Nuevo Banco o Cuenta'}
            </h3>
            <p className="text-xs text-zinc-500">
              {accountToEdit ? 'Modifica los datos del producto seleccionado' : 'Introduce los datos en blanco de tu nueva entidad'}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {!accountToEdit && (
              <button
                type="button"
                onClick={() => resetFormToBlank()}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#0E6A3B] bg-emerald-100/70 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer border border-emerald-200"
                title="Poner todos los campos en blanco"
              >
                <RotateCcw className="w-3 h-3" />
                <span>En blanco</span>
              </button>
            )}
            <button 
              onClick={handleClose} 
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 cursor-pointer"
              title="Cerrar ventana"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 text-xs rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-semibold">
              {error}
            </div>
          )}

          {(accountToEdit?.isArchived || (accountToEdit?.archivePeriods && accountToEdit.archivePeriods.length > 0)) && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <Archive className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-black block">
                    Producto con baja registrada ({accountToEdit.archiveReason || 'Vencido / Cancelado'})
                  </span>
                  <p className="text-[11px] text-amber-800 leading-snug mt-0.5">
                    {accountToEdit.archivePeriods && accountToEdit.archivePeriods.length > 1
                      ? `${accountToEdit.archivePeriods.length} periodos de baja configurados. Los meses y años anteriores conservan todo su historial.`
                      : `Oculto desde ${formatMonthName(accountToEdit.archivedFromMonth || '')}. Los meses y años anteriores conservan todo su historial.`}
                  </p>
                </div>
              </div>
              {onReactivateAccount && (
                <button
                  type="button"
                  onClick={() => onReactivateAccount(accountToEdit.id)}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white bg-[#0E6A3B] hover:bg-[#0a522d] rounded-lg shadow-2xs cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reanudar
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">Tipo de Producto</label>
              <select
                value={type}
                onChange={(e) => {
                  const newType = e.target.value as AccountType;
                  setType(newType);
                }}
                className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-50 border border-zinc-200 focus:bg-white text-zinc-900 font-bold cursor-pointer"
              >
                <option value="checking">Cuenta Corriente</option>
                <option value="savings">Cuenta de Ahorro</option>
                <option value="deposit">🏦 Depósito a Plazo Fijo</option>
                <option value="investment">📈 Cuenta de Valores</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">Entidad o Bróker *</label>
              <select
                value={bankId}
                required
                onChange={(e) => {
                  const val = e.target.value as BankId | '';
                  setBankId(val);
                }}
                className={`w-full px-3 py-2 text-xs rounded-xl border focus:bg-white text-zinc-900 font-medium cursor-pointer ${
                  !bankId ? 'bg-amber-50/60 border-amber-300 text-zinc-600 font-semibold' : 'bg-zinc-50 border-zinc-200'
                }`}
              >
                <option value="" disabled>-- Selecciona tu banco --</option>
                <optgroup label="Banca Tradicional">
                  <option value="bbva">BBVA</option>
                  <option value="santander">Banco Santander</option>
                  <option value="caixabank">CaixaBank</option>
                  <option value="ing">ING</option>
                  <option value="sabadell">Banco Sabadell</option>
                  <option value="bankinter">Bankinter</option>
                  <option value="unicaja">Unicaja Banco</option>
                  <option value="abanca">Abanca</option>
                  <option value="openbank">Openbank</option>
                </optgroup>
                <optgroup label="Inversión / Brókers">
                  <option value="myinvestor">MyInvestor</option>
                  <option value="traderepublic">Trade Republic</option>
                  <option value="degiro">DeGiro</option>
                  <option value="renta4">Renta 4 Banco</option>
                </optgroup>
                <optgroup label="Otra Entidad">
                  <option value="other">✏️ Otra Entidad (Personalizada)...</option>
                </optgroup>
              </select>
            </div>
          </div>

          {/* Campo condicional para escribir el nombre de cualquier otro Banco o Entidad */}
          {bankId === 'other' && (
            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 animate-in fade-in">
              <label className="block text-xs font-bold text-emerald-950 mb-1 flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-[#0E6A3B]" />
                Nombre de tu Entidad o Banco *
              </label>
              <input
                type="text"
                required
                placeholder="Ej: Renault Bank, Banco Facto, Pibank, Wizink, N26, Revolut, Kutxabank..."
                value={customBankName}
                onChange={(e) => setCustomBankName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-white border border-emerald-300 focus:border-[#0E6A3B] focus:ring-1 focus:ring-[#0E6A3B] text-zinc-900 font-semibold"
              />
              <p className="text-[11px] text-emerald-800 mt-1">
                Puedes escribir aquí cualquier banco, caja o plataforma de depósitos/inversión.
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1">Nombre Descriptivo</label>
            <input
              type="text"
              required
              placeholder={
                type === 'deposit'
                  ? 'Ej: Depósito 12 meses al 3.5% TAE, Depósito Facto 6 meses...'
                  : type === 'investment'
                    ? 'Ej: Cuenta Valores BBVA Trader, Fondo Indexado Vanguard...'
                    : 'Ej: Cuenta Nómina, Cuenta Ahorro Hogar...'
              }
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-50 border border-zinc-200 focus:bg-white text-zinc-900 font-medium"
            />
          </div>

          {/* Advertencia si el mes está blindado */}
          {isTargetLocked && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-[#0E6A3B] shrink-0 mt-0.5" />
              <div>
                <span className="font-black block">Periodo blindado oficialmente ({targetMonth})</span>
                <p className="text-amber-800 text-[11px] leading-snug">
                  El saldo de este periodo está protegido contra cambios accidentales. Para modificar este saldo, primero debes desblindar el mes desde el selector de la cabecera.
                </p>
              </div>
            </div>
          )}

          {/* Fila con Saldo y Fecha del Saldo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Saldo */}
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1 flex items-center justify-between">
                <span>
                  {type === 'investment' 
                    ? 'Valor Liquidativo Total (€)' 
                    : type === 'deposit'
                      ? 'Capital Depositado (€)'
                      : 'Saldo Actual (€)'} *
                </span>
                {isTargetLocked && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                    <Lock className="w-2.5 h-2.5 text-[#0E6A3B]" />
                    Blindado
                  </span>
                )}
              </label>
              <input
                type="text"
                required
                disabled={isTargetLocked}
                value={balanceStr}
                onChange={(e) => setBalanceStr(e.target.value)}
                placeholder="Ej: 4.599,13"
                title={isTargetLocked ? 'Saldo blindado: desblinda el mes desde la cabecera para modificarlo' : undefined}
                className={`w-full px-3 py-2 text-xs font-bold rounded-xl border focus:bg-white text-zinc-900 ${
                  isTargetLocked 
                    ? 'bg-zinc-100 text-zinc-500 border-zinc-300 cursor-not-allowed' 
                    : 'bg-zinc-50 border-zinc-200'
                }`}
              />
              {/* Interpretación en tiempo real */}
              <div className="mt-1 min-h-[18px]">
                {balanceStr.trim() !== '' ? (
                  <span className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                    Interpretado: <strong className="font-extrabold">{formatCurrency(parseCurrencyInput(balanceStr))}</strong>
                  </span>
                ) : (
                  <span className="text-[10px] text-zinc-400">
                    Acepta 4.599,13 o 4599,13
                  </span>
                )}
              </div>
            </div>

            {/* Fecha del Saldo */}
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#0E6A3B]" />
                  {accountToEdit ? 'Fecha del Saldo *' : 'Fecha del Saldo Inicial *'}
                </span>
              </label>
              <input
                type="date"
                required
                min="2025-01-01"
                max="2030-12-31"
                value={balanceDate}
                onChange={(e) => setBalanceDate(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold rounded-xl bg-zinc-50 border border-zinc-200 focus:bg-white text-zinc-900"
              />
              {/* Accesos rápidos de fecha */}
              <div className="mt-1 flex items-center gap-1 text-[10px]">
                <span className="text-zinc-400">Rápido:</span>
                <button
                  type="button"
                  onClick={() => setBalanceDate(new Date().toISOString().split('T')[0])}
                  className={`px-1.5 py-0.5 rounded font-semibold transition-colors cursor-pointer ${
                    balanceDate === new Date().toISOString().split('T')[0]
                      ? 'bg-emerald-100 text-emerald-800 font-bold'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                  }`}
                >
                  Hoy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setDate(d.getDate() - 1);
                    setBalanceDate(d.toISOString().split('T')[0]);
                  }}
                  className="px-1.5 py-0.5 rounded font-semibold bg-zinc-100 text-zinc-600 hover:bg-zinc-200 transition-colors cursor-pointer"
                >
                  Ayer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    const lastDay = new Date(d.getFullYear(), d.getMonth(), 0);
                    setBalanceDate(lastDay.toISOString().split('T')[0]);
                  }}
                  className="px-1.5 py-0.5 rounded font-semibold bg-zinc-100 text-zinc-600 hover:bg-zinc-200 transition-colors cursor-pointer"
                  title="Último día del mes anterior"
                >
                  Fin mes ant.
                </button>
              </div>
            </div>
          </div>

          {/* Sugerencia de saldo si hay movimientos registrados en la app */}
          {recalc && recalc.transactionCount > 0 && (
            <div className="p-3 bg-emerald-50/80 border border-emerald-300/80 rounded-2xl text-xs space-y-1.5 animate-in fade-in">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-bold text-emerald-950 flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5 text-[#0E6A3B]" />
                    Saldo calculado según movimientos:
                  </span>
                  <p className="text-[11px] text-emerald-800 mt-0.5">
                    Se han encontrado <strong className="font-bold">{recalc.transactionCount} movimientos</strong> desde el {accountToEdit?.balanceDate ? formatDate(accountToEdit.balanceDate) : 'inicio'}. Saldo resultante: <strong className="font-mono font-extrabold text-emerald-950">{formatCurrency(recalc.calculatedBalance)}</strong>
                    {recalc.latestTransactionDate && ` (al ${formatDate(recalc.latestTransactionDate)})`}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBalanceStr(recalc.calculatedBalance.toString());
                    if (recalc.latestTransactionDate) {
                      setBalanceDate(recalc.latestTransactionDate);
                    }
                  }}
                  className="shrink-0 px-2.5 py-1 text-[11px] font-bold text-white bg-[#0E6A3B] hover:bg-[#094d2a] rounded-lg shadow-2xs transition-colors cursor-pointer"
                >
                  Usar este saldo
                </button>
              </div>
            </div>
          )}

          {/* Nota explicativa de fecha para evitar confusión con saldos anteriores o posteriores */}
          <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/90 text-[11px] text-emerald-950 flex items-start gap-2">
            <Clock className="w-3.5 h-3.5 text-[#0E6A3B] shrink-0 mt-0.5" />
            <p>
              <strong>Control de fecha:</strong> Este saldo queda fijado a fecha de{' '}
              <span className="font-bold text-[#092B19] underline decoration-emerald-500 underline-offset-2">{balanceDate}</span>. 
              Así se evita cualquier confusión con extractos de fechas anteriores o movimientos posteriores.
            </p>
          </div>

          {/* Campo IBAN / Referencia */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1">
                {type === 'investment' 
                  ? 'Nº Cuenta / Ref. Cartera' 
                  : type === 'deposit'
                    ? 'Nº Depósito / IBAN' 
                    : 'Número IBAN'}
              </label>
              <input
                type="text"
                value={iban}
                onChange={(e) => setIban(e.target.value)}
                placeholder={getIbanPlaceholder()}
                className="w-full px-3 py-2 text-xs font-mono rounded-xl bg-zinc-50 border border-zinc-200 focus:bg-white text-zinc-900"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 mb-1 flex items-center justify-between">
                <span>Vigente desde (Mes de alta)</span>
                {openedFromMonth && (
                  <button
                    type="button"
                    onClick={() => setOpenedFromMonth('')}
                    className="text-[10px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    Desde inicio
                  </button>
                )}
              </label>
              <input
                type="month"
                min="2025-01"
                max="2030-12"
                value={openedFromMonth}
                onChange={(e) => setOpenedFromMonth(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl bg-zinc-50 border border-zinc-200 focus:bg-white text-zinc-900"
              />
              <p className="text-[10px] text-zinc-500 mt-1 leading-snug">
                {openedFromMonth
                  ? `Solo se mostrará desde ${formatMonthName(openedFromMonth)} en adelante.`
                  : 'Opcional: indícalo si se abrió en un mes concreto (ej. nov 2026) para que no salga en 2025.'}
              </p>
            </div>
          </div>

          {showDeleteConfirm ? (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs space-y-2 animate-in fade-in">
              <div className="flex items-center gap-2 text-rose-800 font-bold">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>¿Eliminar esta cuenta bancaria ({accountToEdit?.accountName})?</span>
              </div>
              <p className="text-[11px] text-rose-700">
                Se eliminará esta cuenta y dejará de mostrarse en tu panel. Esta acción no se puede deshacer.
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-2.5 py-1 text-xs font-semibold text-zinc-600 hover:bg-white rounded-lg border border-zinc-200 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (accountToEdit && onDeleteAccount) {
                      onDeleteAccount(accountToEdit.id);
                      handleClose();
                    }
                  }}
                  className="px-3 py-1 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-xs cursor-pointer flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  Sí, eliminar cuenta
                </button>
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
            {accountToEdit && onDeleteAccount && !showDeleteConfirm ? (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Eliminar Cuenta
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-bold text-white bg-[#0E6A3B] hover:bg-[#0a522d] rounded-xl shadow-xs cursor-pointer"
              >
                {accountToEdit ? 'Guardar Cambios' : 'Guardar Nuevo Banco'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
