import { t } from '@/i18n/app';
import { ordinal } from './BillForm';

interface Props {
  value: number | null;
  onChange: (day: number | null) => void;
  id?: string;
}

export function PaydayPicker({ value, onChange, id = 'payday-day' }: Props) {
  return (
    <select
      id={id}
      className="pilot-select"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">{t("Not set (use the calendar month)")}</option>
      {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
        <option key={d} value={d}>
          {d === 31 ? t("Last day of the month") : t('The {day}', { day: ordinal(d) })}
        </option>
      ))}
    </select>
  );
}
