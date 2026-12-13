import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

interface KpiCardProps {
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'default' | 'info' | 'teal' | 'warning' | 'danger';
  icon?: ReactNode;
  className?: string;
}

const toneClasses: Record<NonNullable<KpiCardProps['tone']>, string> = {
  default: 'text-slate-900 dark:text-slate-100',
  info: 'text-[#0B4D8C] dark:text-sky-300',
  teal: 'text-[#0F766E] dark:text-teal-300',
  warning: 'text-amber-700 dark:text-amber-300',
  danger: 'text-[#DC2626] dark:text-red-400',
};

export function KpiCard({ label, value, hint, tone = 'default', icon, className }: KpiCardProps) {
  return (
    <div
      className={cn(
        'rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F2337]',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</span>
        {icon && <span className="text-slate-400">{icon}</span>}
      </div>
      <div className={cn('mt-2 text-2xl font-bold font-mono tabular-nums tracking-tight', toneClasses[tone])}>
        {value}
      </div>
      {hint && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}
