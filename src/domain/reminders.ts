import { addDays, type ISODate } from '../lib/dates';

export type ReminderTrigger = 'day_before_start' | 'on_start' | 'on_end' | 'custom';

export const REMINDER_TRIGGER_LABELS: Record<ReminderTrigger, string> = {
  day_before_start: '1 day before start',
  on_start: 'On start day',
  on_end: 'On end day (deactivate)',
  custom: 'Custom (days from start)',
};

/** Mirrors public.reminder_fire_date() in the SQL migration. */
export function reminderFireDate(trigger: ReminderTrigger, offsetDays: number, start: ISODate | null, end: ISODate | null): ISODate | null {
  switch (trigger) {
    case 'day_before_start':
      return start ? addDays(start, -1) : null;
    case 'on_start':
      return start;
    case 'on_end':
      return end;
    case 'custom':
      return start ? addDays(start, offsetDays) : null;
  }
}
