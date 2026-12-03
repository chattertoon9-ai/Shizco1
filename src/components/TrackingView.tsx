import React, { useState } from 'react';
import { useProject } from '../context/ProjectContext';
import { formatCurrency } from '../utils/translations';
import { RFQDocument, TaxInvoice, Project } from '../types';
import {
  ArrowLeft,
  Search,
  FileText,
  Receipt,
  Briefcase,
  CheckCircle2,
  Circle,
  Clock,
  Building2,
  Award,
  AlertTriangle
} from 'lucide-react';

/**
 * Tracking — look up one RFQ or invoice number and see the real linked
 * chain: RFQ → quotations/award → invoice(s) → payment → project.
 *
 * Everything shown comes from the app state (rfqs, taxInvoices, projects).
 * Nothing is invented: a stage with no backing record is shown as pending
 * or missing, never filled in with sample data.
 */

type StageState = 'done' | 'current' | 'pending';

interface TimelineStage {
  key: string;
  titleEn: string;
  titleUr: string;
  state: StageState;
  date?: string;
  noteEn: string;
  noteUr: string;
}

interface TrackingRecord {
  rfq?: RFQDocument;
  invoices: TaxInvoice[];
  project?: Project;
}

const rfqStatusBadge = (status: RFQDocument['status']) =>
  status === 'open'
    ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
    : status === 'evaluation'
      ? 'bg-amber-950 text-amber-400 border border-amber-800'
      : status === 'awarded'
        ? 'bg-blue-950 text-blue-300 border border-blue-800'
        : 'bg-slate-800 text-slate-300';

const invoiceStatusBadge = (status: TaxInvoice['status']) =>
  status === 'paid'
    ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
    : status === 'issued'
      ? 'bg-blue-950 text-blue-300 border border-blue-800'
      : status === 'overdue'
        ? 'bg-rose-950 text-rose-400 border border-rose-800'
        : 'bg-slate-800 text-slate-300';

const projectStatusBadge = (status: Project['status']) =>
  status === 'in_progress'
    ? 'bg-blue-950 text-blue-300 border border-blue-800'
    : status === 'completed'
      ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
      : status === 'on_hold'
        ? 'bg-amber-950 text-amber-400 border border-amber-800'
        : 'bg-slate-800 text-slate-300';

export const TrackingView: React.FC = () => {
  const { rfqs, taxInvoices, projects, language, setActiveTab } = useProject();

  const [query, setQuery] = useState('');
  const [record, setRecord] = useState<TrackingRecord | null>(null);
  const [searchedNumber, setSearchedNumber] = useState('');
  const [notFound, setNotFound] = useState(false);
  // When a search matches several records, let the user pick one.
  const [multiMatches, setMultiMatches] = useState<Array<{ kind: 'rfq' | 'invoice'; number: string }>>([]);

  const resolveByNumber = (raw: string): void => {
    const q = raw.trim().toUpperCase();
    setSearchedNumber(raw.trim());
    setMultiMatches([]);
    setRecord(null);
    setNotFound(false);
    if (!q) return;

    // Exact match first (case-insensitive).
    const exactRfq = rfqs.find(r => r.rfqNumber.toUpperCase() === q);
    if (exactRfq) {
      setRecord(buildFromRfq(exactRfq));
      return;
    }
    const exactInv = taxInvoices.find(i => i.invoiceNumber.toUpperCase() === q);
    if (exactInv) {
      setRecord(buildFromInvoice(exactInv));
      return;
    }

    // Partial match (e.g. typing "042"): collect every record whose number
    // contains the text. One hit opens it directly; several hits are offered
    // as a pick list; none shows the not-found message.
    const partial: Array<{ kind: 'rfq' | 'invoice'; number: string }> = [
      ...rfqs.filter(r => r.rfqNumber.toUpperCase().includes(q)).map(r => ({ kind: 'rfq' as const, number: r.rfqNumber })),
      ...taxInvoices.filter(i => i.invoiceNumber.toUpperCase().includes(q)).map(i => ({ kind: 'invoice' as const, number: i.invoiceNumber }))
    ];
    if (partial.length === 1) {
      resolveByNumber(partial[0].number);
      return;
    }
    if (partial.length > 1) {
      setMultiMatches(partial);
      return;
    }
    setNotFound(true);
  };

  const buildFromRfq = (rfq: RFQDocument): TrackingRecord => ({
    rfq,
    invoices: taxInvoices.filter(i => i.rfqRef === rfq.rfqNumber),
    project: projects.find(p => p.id === rfq.projectId)
  });

  const buildFromInvoice = (inv: TaxInvoice): TrackingRecord => {
    const rfq = inv.rfqRef ? rfqs.find(r => r.rfqNumber === inv.rfqRef) : undefined;
    // If the invoice belongs to an RFQ, show every invoice on that RFQ as
    // parts (Part 1, Part 2, ...); otherwise show just this invoice.
    const invoices = rfq ? taxInvoices.filter(i => i.rfqRef === rfq.rfqNumber) : [inv];
    return { rfq, invoices, project: projects.find(p => p.id === inv.projectId) };
  };

  // Timeline stages, derived only from the linked records — no invented
  // dates or states. A stage with no backing record is pending/missing.
  const buildTimeline = (rec: TrackingRecord): TimelineStage[] => {
    const { rfq, invoices, project } = rec;
    const paidInvoices = invoices.filter(i => i.status === 'paid');
    const awaitingInvoices = invoices.filter(i => i.status === 'issued' || i.status === 'overdue');
    const earliestInvoiceDate = invoices.length > 0
      ? invoices.map(i => i.date).sort()[0]
      : undefined;

    const stages: TimelineStage[] = [];

    // 1 — RFQ Submitted
    stages.push({
      key: 'rfq',
      titleEn: 'RFQ Submitted',
      titleUr: 'آر ایف کیو جاری',
      state: rfq ? 'done' : 'pending',
      date: rfq?.issueDate,
      noteEn: rfq
        ? `${rfq.title} — deadline ${rfq.submissionDeadline}`
        : 'No RFQ is linked to this number.',
      noteUr: rfq
        ? `${rfq.title} — آخری تاریخ ${rfq.submissionDeadline}`
        : 'اس نمبر سے کوئی آر ایف کیو منسلک نہیں ہے۔'
    });

    // 2 — Quotations & Award
    const quoteCount = rfq ? rfq.quotations.length : 0;
    const awardState: StageState = !rfq
      ? 'pending'
      : rfq.status === 'awarded' || rfq.status === 'closed' || !!rfq.awardedVendor
        ? 'done'
        : rfq.status === 'evaluation' || quoteCount > 0
          ? 'current'
          : 'pending';
    stages.push({
      key: 'award',
      titleEn: 'Quotations & Award',
      titleUr: 'کوٹیشنز اور ایوارڈ',
      state: awardState,
      noteEn: !rfq
        ? 'No RFQ to award yet.'
        : rfq.awardedVendor
          ? `Awarded to ${rfq.awardedVendor}`
          : quoteCount > 0
            ? `${quoteCount} bid(s) received — award pending`
            : 'No bids received yet.',
      noteUr: !rfq
        ? 'ایوارڈ کے لیے کوئی آر ایف کیو نہیں ہے۔'
        : rfq.awardedVendor
          ? `${rfq.awardedVendor} کو ایوارڈ ہوا`
          : quoteCount > 0
            ? `${quoteCount} بولی(اں) موصول — ایوارڈ زیر التواء`
            : 'ابھی کوئی بولی موصول نہیں ہوئی۔'
    });

    // 3 — Invoice Issued
    stages.push({
      key: 'invoice',
      titleEn: 'Invoice Issued',
      titleUr: 'انوائس جاری',
      state: invoices.length > 0 ? 'done' : 'pending',
      date: earliestInvoiceDate,
      noteEn: invoices.length > 0
        ? `${invoices.length} invoice(s) linked to this RFQ`
        : 'No invoice linked yet.',
      noteUr: invoices.length > 0
        ? `اس آر ایف کیو سے ${invoices.length} انوائس منسلک`
        : 'ابھی کوئی انوائس منسلک نہیں ہے۔'
    });

    // 4 — Payment
    const paymentState: StageState = paidInvoices.length > 0
      ? 'done'
      : awaitingInvoices.length > 0
        ? 'current'
        : 'pending';
    stages.push({
      key: 'payment',
      titleEn: 'Payment',
      titleUr: 'ادائیگی',
      state: paymentState,
      date: awaitingInvoices.length > 0 ? awaitingInvoices[0].dueDate : undefined,
      noteEn: paidInvoices.length > 0
        ? `${paidInvoices.map(i => i.invoiceNumber).join(', ')} — paid`
        : awaitingInvoices.length > 0
          ? `${awaitingInvoices.map(i => i.invoiceNumber).join(', ')} — awaiting payment`
          : 'No payment recorded yet.',
      noteUr: paidInvoices.length > 0
        ? `${paidInvoices.map(i => i.invoiceNumber).join(', ')} — ادائیگی ہو گئی`
        : awaitingInvoices.length > 0
          ? `${awaitingInvoices.map(i => i.invoiceNumber).join(', ')} — ادائیگی کا انتظار`
          : 'ابھی کوئی ادائیگی درج نہیں ہوئی۔'
    });

    // 5 — Project in Progress
    const progressState: StageState = !project
      ? 'pending'
      : project.status === 'completed'
        ? 'done'
        : project.status === 'in_progress'
          ? 'current'
          : 'pending';
    stages.push({
      key: 'progress',
      titleEn: 'Project in Progress',
      titleUr: 'پروجیکٹ جاری',
      state: progressState,
      noteEn: !project
        ? 'No project linked to this record.'
        : `${project.name} — phase: ${project.currentPhase}, ${project.status.replace('_', ' ')}`,
      noteUr: !project
        ? 'اس ریکارڈ سے کوئی پروجیکٹ منسلک نہیں ہے۔'
        : `${project.name} — مرحلہ: ${project.currentPhase}`
    });

    // 6 — Completed
    stages.push({
      key: 'completed',
      titleEn: 'Completed',
      titleUr: 'مکمل',
      state: project?.status === 'completed' ? 'done' : 'pending',
      noteEn: project?.status === 'completed'
        ? `${project.name} is completed.`
        : 'Project not completed yet.',
      noteUr: project?.status === 'completed'
        ? `${project.name} مکمل ہو گیا ہے۔`
        : 'پروجیکٹ ابھی مکمل نہیں ہوا۔'
    });

    return stages;
  };

  const stageIcon = (state: StageState) =>
    state === 'done' ? (
      <CheckCircle2 className="w-5 h-5 text-emerald-400" />
    ) : state === 'current' ? (
      <span className="relative flex h-5 w-5">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-60"></span>
        <Clock className="relative w-5 h-5 text-blue-400" />
      </span>
    ) : (
      <Circle className="w-5 h-5 text-slate-600" />
    );

  const stageLabel = (state: StageState) =>
    language === 'ur'
      ? state === 'done' ? 'مکمل' : state === 'current' ? 'جاری' : 'زیر التواء'
      : state === 'done' ? 'Done' : state === 'current' ? 'In Progress' : 'Pending';

  // Summary helpers — derived only from the found record, nothing invented.
  const summaryDate = record?.rfq?.issueDate
    ?? (record && record.invoices.length > 0 ? record.invoices.map(i => i.date).sort()[0] : undefined);
  const summaryClient = record?.project?.client ?? record?.invoices[0]?.clientOrVendorName;
  const summaryDescription = record?.rfq?.title ?? record?.invoices[0]?.notes;
  const summaryInvoicesTotal = record ? record.invoices.reduce((s, i) => s + i.grandTotal, 0) : 0;
  const summaryNetTotal = record ? record.invoices.reduce((s, i) => s + i.netPayable, 0) : 0;
  const summaryDueDate = record && record.invoices.length > 0
    ? record.invoices.map(i => i.dueDate).sort()[0]
    : undefined;

  return (
    <div className="space-y-6 pb-12 animate-fadeIn">
      {/* Header */}
      <div className="relative overflow-hidden bg-gradient-to-r from-blue-950 via-slate-900 to-slate-900 p-5 rounded-2xl border border-blue-900/40 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <button
              onClick={() => setActiveTab('home')}
              className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center text-slate-300 hover:text-white transition cursor-pointer shrink-0"
              title={language === 'ur' ? 'تمام ٹیبس پر واپس جائیں' : 'Back to All Modules Hub'}
            >
              <ArrowLeft className="w-5 h-5 text-blue-400" />
            </button>
            <div className="w-12 h-12 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400 shadow-inner">
              <Search className="w-6 h-6 text-blue-400" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                {language === 'ur' ? 'ٹریکنگ — آر ایف کیو، انوائس و پروجیکٹ' : 'Tracking — RFQ, Invoice & Project'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                {language === 'ur'
                  ? 'آر ایف کیو یا انوائس نمبر لکھیں — اس سے جڑا پورا سلسلہ (RFQ → کوٹیشن → انوائس → ادائیگی → پروجیکٹ) دیکھیں۔'
                  : 'Type an RFQ or invoice number to see its full chain: RFQ → quotations → invoice → payment → project.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 bg-slate-950/80 p-2.5 rounded-xl border border-slate-800 text-[11px] font-mono">
            <span className="px-2 py-1 bg-blue-950/60 text-blue-300 rounded border border-blue-800">
              {rfqs.length} RFQs
            </span>
            <span className="px-2 py-1 bg-emerald-950/60 text-emerald-300 rounded border border-emerald-800">
              {taxInvoices.length} Invoices
            </span>
            <span className="px-2 py-1 bg-indigo-950/60 text-indigo-300 rounded border border-indigo-800">
              {projects.length} Projects
            </span>
          </div>
        </div>
      </div>

      {/* Lookup box */}
      <div className="bg-slate-900/90 border border-blue-900/30 rounded-2xl p-5 shadow-xl">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            resolveByNumber(query);
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={language === 'ur' ? 'مثال: AAC-RFQ-2026-042 یا AAC-INV-2026-001' : 'e.g. AAC-RFQ-2026-042 or AAC-INV-2026-001'}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-10 pr-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold shadow-md transition cursor-pointer whitespace-nowrap"
          >
            {language === 'ur' ? 'تلاش کریں' : 'Track'}
          </button>
        </form>

        {/* Quick pick — every real RFQ / invoice number in the system */}
        <div className="mt-4 space-y-2">
          <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
            {language === 'ur' ? 'یا فہرست سے چنیں — آر ایف کیو:' : 'Or pick from the list — RFQs:'}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {rfqs.map(r => (
              <button
                key={r.id}
                onClick={() => { setQuery(r.rfqNumber); resolveByNumber(r.rfqNumber); }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-blue-950/60 text-blue-300 border border-slate-700 hover:border-blue-500/50 text-xs font-mono transition cursor-pointer"
              >
                {r.rfqNumber}
              </button>
            ))}
            {rfqs.length === 0 && (
              <span className="text-xs text-slate-500">{language === 'ur' ? 'کوئی آر ایف کیو نہیں ہے۔' : 'No RFQs yet.'}</span>
            )}
          </div>
          <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide pt-1">
            {language === 'ur' ? 'انوائسز:' : 'Invoices:'}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {taxInvoices.map(i => (
              <button
                key={i.id}
                onClick={() => { setQuery(i.invoiceNumber); resolveByNumber(i.invoiceNumber); }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 hover:bg-emerald-950/60 text-emerald-300 border border-slate-700 hover:border-emerald-500/50 text-xs font-mono transition cursor-pointer"
              >
                {i.invoiceNumber}
              </button>
            ))}
            {taxInvoices.length === 0 && (
              <span className="text-xs text-slate-500">{language === 'ur' ? 'کوئی انوائس نہیں ہے۔' : 'No invoices yet.'}</span>
            )}
          </div>
        </div>
      </div>

      {/* Search result — centered in the middle of the search / summary area */}
      <div className="mx-auto w-full max-w-4xl space-y-6">
      {/* Not found */}
      {notFound && (
        <div className="bg-rose-950/40 border border-rose-800/50 rounded-2xl p-5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-rose-200">
              {language === 'ur'
                ? `"${searchedNumber}" نمبر کی کوئی آر ایف کیو یا انوائس نہیں ملی۔`
                : `No RFQ or invoice found for "${searchedNumber}".`}
            </p>
            <p className="text-xs text-rose-300/80 mt-1">
              {language === 'ur'
                ? 'نمبر دوبارہ چیک کریں، یا اوپر دی گئی فہرست سے چنیں۔'
                : 'Check the number and try again, or pick one from the list above.'}
            </p>
          </div>
        </div>
      )}

      {/* Several partial matches — pick one */}
      {multiMatches.length > 1 && (
        <div className="bg-slate-900/90 border border-blue-900/30 rounded-2xl p-5">
          <p className="text-sm font-bold text-white mb-3">
            {language === 'ur'
              ? `"${searchedNumber}" سے ${multiMatches.length} ریکارڈ ملے — ایک چنیں:`
              : `${multiMatches.length} records match "${searchedNumber}" — pick one:`}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {multiMatches.map(m => (
              <button
                key={m.kind + '-' + m.number}
                onClick={() => resolveByNumber(m.number)}
                className="px-3 py-1.5 rounded-lg bg-slate-950 text-blue-300 border border-slate-700 hover:border-blue-500/50 text-xs font-mono transition cursor-pointer"
              >
                {m.number}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Result */}
      {record && (
        <div className="space-y-6">
          {/* Summary — Status, RFQ No., Description, Date + linked record fields */}
          <div className="bg-slate-900/90 border border-blue-900/30 rounded-2xl p-5 shadow-xl">
            <h2 className="text-base font-bold text-white flex items-center gap-2 mb-4">
              <FileText className="w-4 h-4 text-blue-400" />
              {language === 'ur' ? 'خلاصہ' : 'Summary'}
            </h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-xs">
              <div>
                <dt className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide">
                  {language === 'ur' ? 'حیثیت' : 'Status'}
                </dt>
                <dd className="flex flex-wrap gap-1.5 mt-1.5">
                  {record.rfq && (
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${rfqStatusBadge(record.rfq.status)}`}>
                      {language === 'ur' ? 'آر ایف کیو' : 'RFQ'}: {record.rfq.status}
                    </span>
                  )}
                  {record.invoices.map(inv => (
                    <span key={inv.id} className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${invoiceStatusBadge(inv.status)}`}>
                      {inv.invoiceNumber}: {inv.status}
                    </span>
                  ))}
                  {!record.rfq && record.invoices.length === 0 && (
                    <span className="text-slate-400">{language === 'ur' ? 'کوئی ریکارڈ نہیں' : 'No record'}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide">
                  {language === 'ur' ? 'آر ایف کیو نمبر' : 'RFQ No.'}
                </dt>
                <dd className="font-mono font-bold text-white mt-1">
                  {record.rfq ? record.rfq.rfqNumber : '—'}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide">
                  {language === 'ur' ? 'تفصیل' : 'Description'}
                </dt>
                <dd className="text-sm font-bold text-white mt-1">
                  {summaryDescription ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide">
                  {language === 'ur' ? 'تاریخ' : 'Date'}
                </dt>
                <dd className="font-mono text-white mt-1">{summaryDate ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide">
                  {language === 'ur' ? 'کلائنٹ' : 'Client'}
                </dt>
                <dd className="font-semibold text-white mt-1">{summaryClient ?? '—'}</dd>
              </div>
              {record.rfq && (
                <div>
                  <dt className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide">
                    {language === 'ur' ? 'تخمینی بجٹ' : 'Estimated Budget'}
                  </dt>
                  <dd className="font-mono font-bold text-white mt-1">{formatCurrency(record.rfq.estimatedBudget, language)}</dd>
                </div>
              )}
              {record.invoices.length > 0 && (
                <div>
                  <dt className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide">
                    {language === 'ur' ? 'انوائسز کی کل رقم' : 'Linked Invoices Total'}
                  </dt>
                  <dd className="font-mono font-bold text-white mt-1">
                    {formatCurrency(summaryInvoicesTotal, language)}
                    <span className="text-slate-400 font-normal"> ({language === 'ur' ? 'قابل ادائیگی' : 'Net Payable'} {formatCurrency(summaryNetTotal, language)})</span>
                  </dd>
                </div>
              )}
              {record.rfq && (
                <div>
                  <dt className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide">
                    {language === 'ur' ? 'آخری تاریخ' : 'Deadline'}
                  </dt>
                  <dd className="font-mono text-amber-400 mt-1">{record.rfq.submissionDeadline}</dd>
                </div>
              )}
              {summaryDueDate && (
                <div>
                  <dt className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide">
                    {language === 'ur' ? 'واجب الادا تاریخ' : 'Due Date'}
                  </dt>
                  <dd className="font-mono text-amber-400 mt-1">{summaryDueDate}</dd>
                </div>
              )}
              <div>
                <dt className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide">
                  {language === 'ur' ? 'منسلک انوائسز' : 'Linked Invoices'}
                </dt>
                <dd className="flex flex-wrap gap-1.5 mt-1.5">
                  {record.invoices.length === 0 ? (
                    <span className="text-slate-400">{language === 'ur' ? 'کوئی انوائس منسلک نہیں' : 'No invoice linked'}</span>
                  ) : (
                    record.invoices.map(inv => (
                      <span key={inv.id} className="px-2 py-0.5 rounded text-[11px] font-mono bg-slate-950 text-emerald-300 border border-slate-700">
                        {inv.invoiceNumber} — {inv.status}
                      </span>
                    ))
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide">
                  {language === 'ur' ? 'پروجیکٹ' : 'Project'}
                </dt>
                <dd className="font-semibold text-white mt-1">
                  {record.project ? `${record.project.name} (${record.project.code}) — ${record.project.status.replace('_', ' ')}` : '—'}
                </dd>
              </div>
            </dl>
          </div>

          {/* Detail rows — one row per linked record, right below the search */}
          <div className="bg-slate-900/90 border border-blue-900/30 rounded-2xl p-5 shadow-xl">
            <h2 className="text-base font-bold text-white flex items-center gap-2 mb-4">
              <Receipt className="w-4 h-4 text-blue-400" />
              {language === 'ur' ? 'ریکارڈ کی تفصیل' : 'Record Details'}
            </h2>
            <div className="space-y-3">
              {/* RFQ row */}
              {record.rfq ? (
                <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="flex items-center gap-1.5 text-blue-400">
                      <FileText className="w-4 h-4" />
                      <span className="text-[10px] font-bold uppercase tracking-wide">RFQ</span>
                    </span>
                    <span className="px-2.5 py-1 rounded-md text-xs font-mono font-bold bg-blue-950 text-blue-300 border border-blue-800">
                      {record.rfq.rfqNumber}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${rfqStatusBadge(record.rfq.status)}`}>
                      {record.rfq.status}
                    </span>
                    <span className="text-sm font-bold text-white flex-1 min-w-[200px]">{record.rfq.title}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-xs">
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'جاری تاریخ:' : 'Issue Date:'}</span>
                      <span className="font-mono text-white">{record.rfq.issueDate}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'آخری تاریخ:' : 'Deadline:'}</span>
                      <span className="font-mono text-amber-400">{record.rfq.submissionDeadline}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'تخمینی بجٹ:' : 'Estimated Budget:'}</span>
                      <span className="font-mono font-bold text-white">{formatCurrency(record.rfq.estimatedBudget, language)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'ایوارڈ:' : 'Awarded To:'}</span>
                      <span className="font-semibold text-white">
                        {record.rfq.awardedVendor
                          ? record.rfq.awardedVendor
                          : (language === 'ur' ? 'ابھی ایوارڈ نہیں ہوا' : 'Not awarded yet')}
                      </span>
                    </div>
                  </div>
                  <div className="mt-3">
                    <span className="text-[11px] font-semibold text-slate-400 block mb-1">
                      {language === 'ur' ? `موصول بولیاں (${record.rfq.quotations.length}):` : `Received Bids (${record.rfq.quotations.length}):`}
                    </span>
                    {record.rfq.quotations.length === 0 ? (
                      <p className="text-xs text-slate-500">{language === 'ur' ? 'ابھی کوئی بولی موصول نہیں ہوئی۔' : 'No bids received yet.'}</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {record.rfq.quotations.map(q => (
                          <li key={q.id} className="flex items-center justify-between bg-slate-950 px-2.5 py-1.5 rounded-lg border border-slate-800">
                            <span>
                              <span className="text-xs font-semibold text-slate-200">{q.vendorName}</span>
                              <span className="text-[10px] text-slate-400 ml-2">({q.status})</span>
                            </span>
                            <span className="font-mono text-xs font-semibold text-white">{formatCurrency(q.totalWithTax, language)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 text-xs text-slate-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  {language === 'ur' ? 'اس نمبر سے کوئی آر ایف کیو منسلک نہیں ہے۔' : 'No RFQ is linked to this number.'}
                </div>
              )}

              {/* Invoice rows — one row per linked invoice */}
              {record.invoices.map((inv, idx) => (
                <div key={inv.id} className="bg-slate-950/60 border border-slate-800 rounded-xl p-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="flex items-center gap-1.5 text-emerald-400">
                      <Receipt className="w-4 h-4" />
                      <span className="text-[10px] font-bold uppercase tracking-wide">{language === 'ur' ? 'انوائس' : 'Invoice'}</span>
                    </span>
                    <span className="px-2.5 py-1 rounded-md text-xs font-mono font-bold bg-emerald-950 text-emerald-300 border border-emerald-800">
                      {inv.invoiceNumber}
                    </span>
                    {record.invoices.length > 1 && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-950 text-blue-300 border border-blue-800">
                        {language === 'ur' ? `حصہ ${idx + 1}` : `Part ${idx + 1}`}
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${invoiceStatusBadge(inv.status)}`}>
                      {inv.status}
                    </span>
                    <span className="text-xs text-slate-300 flex-1 min-w-[160px]">{inv.clientOrVendorName}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-xs">
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'تاریخ:' : 'Date:'}</span>
                      <span className="font-mono text-white">{inv.date}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'واجب الادا:' : 'Due Date:'}</span>
                      <span className="font-mono text-amber-400">{inv.dueDate}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'کل رقم:' : 'Grand Total:'}</span>
                      <span className="font-mono font-bold text-white">{formatCurrency(inv.grandTotal, language)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'قابل ادائیگی:' : 'Net Payable:'}</span>
                      <span className="font-mono font-bold text-emerald-400">{formatCurrency(inv.netPayable, language)}</span>
                    </div>
                  </div>
                  {inv.notes && (
                    <p className="text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-800">{inv.notes}</p>
                  )}
                </div>
              ))}
              {record.invoices.length === 0 && (
                <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 text-xs text-slate-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  {language === 'ur' ? 'اس آر ایف کیو سے ابھی کوئی انوائس منسلک نہیں ہے۔' : 'No invoice is linked to this RFQ yet.'}
                </div>
              )}

              {/* Project row */}
              {record.project ? (
                <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="flex items-center gap-1.5 text-blue-400">
                      <Briefcase className="w-4 h-4" />
                      <span className="text-[10px] font-bold uppercase tracking-wide">{language === 'ur' ? 'پروجیکٹ' : 'Project'}</span>
                    </span>
                    <span className="px-2.5 py-1 rounded-md text-xs font-mono font-bold bg-blue-950 text-blue-300 border border-blue-800">
                      {record.project.code}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${projectStatusBadge(record.project.status)}`}>
                      {record.project.status.replace('_', ' ')}
                    </span>
                    <span className="text-sm font-bold text-white flex-1 min-w-[200px]">{record.project.name}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-xs">
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'کلائنٹ:' : 'Client:'}</span>
                      <span className="font-semibold text-white">{record.project.client}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'مرحلہ:' : 'Phase:'}</span>
                      <span className="font-semibold text-white">{record.project.currentPhase}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'بجٹ:' : 'Budget:'}</span>
                      <span className="font-mono font-bold text-white">{formatCurrency(record.project.budget, language)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">{language === 'ur' ? 'خرچ:' : 'Spent:'}</span>
                      <span className="font-mono text-white">
                        {formatCurrency(record.project.spent, language)}
                        <span className="text-amber-400 font-bold ml-1">
                          ({record.project.budget > 0 ? Math.round((record.project.spent / record.project.budget) * 100) : 0}%)
                        </span>
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400 mt-2 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-blue-400" />
                    <span>{record.project.location}</span>
                  </p>
                </div>
              ) : (
                <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 text-xs text-slate-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  {language === 'ur' ? 'اس ریکارڈ سے کوئی پروجیکٹ منسلک نہیں ہے۔' : 'No project is linked to this record.'}
                </div>
              )}
            </div>
            {record.rfq && (
              <button
                onClick={() => setActiveTab('invoices_rfq')}
                className="mt-4 flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md transition cursor-pointer"
              >
                <Award className="w-3.5 h-3.5" />
                {language === 'ur' ? 'تمام انوائسز / آر ایف کیو دیکھیں' : 'Open All Invoices / RFQs'}
              </button>
            )}
          </div>

          {/* Timeline */}
          <div className="bg-slate-900/90 border border-blue-900/30 rounded-2xl p-5 shadow-xl">
            <h2 className="text-base font-bold text-white flex items-center gap-2 mb-1">
              <Clock className="w-4 h-4 text-blue-400" />
              {language === 'ur' ? 'پیش رفت کی ٹائم لائن' : 'Progress Timeline'}
            </h2>
            <p className="text-xs text-slate-400 mb-5">
              {language === 'ur'
                ? 'ہر مرحلہ اسی ریکارڈ کی اصل حیثیت اور تاریخوں سے بنایا گیا ہے۔'
                : 'Every stage is built from the actual status and dates of the linked records.'}
            </p>
            <ol className="relative space-y-5 before:absolute before:left-[9px] before:top-2 before:bottom-2 before:w-px before:bg-slate-700/70">
              {buildTimeline(record).map(stage => (
                <li key={stage.key} className="relative pl-9">
                  <span className="absolute left-0 top-0 w-5 h-5 rounded-full bg-slate-900 border border-slate-700 flex items-center justify-center">
                    {stageIcon(stage.state)}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-white">
                      {language === 'ur' ? stage.titleUr : stage.titleEn}
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                      stage.state === 'done'
                        ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
                        : stage.state === 'current'
                          ? 'bg-blue-950 text-blue-300 border border-blue-800'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}>
                      {stageLabel(stage.state)}
                    </span>
                    {stage.date && (
                      <span className="text-xs font-mono text-amber-400">{stage.date}</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {language === 'ur' ? stage.noteUr : stage.noteEn}
                  </p>
                </li>
              ))}
            </ol>
          </div>

        </div>
      )}
      </div>
    </div>
  );
};
