import { addDays, format, parseISO } from 'date-fns';
import { fromZonedTime } from 'date-fns-tz';

/** Convert the selected calendar day using the same time zone as the displayed events. */
export function dateInputToLocalStartIso(value: string, timeZone: string): string {
  return fromZonedTime(value + 'T00:00:00', timeZone).toISOString();
}

/** Use the next calendar midnight, even when a daylight saving change shortens the day. */
export function dateInputToExclusiveEndIso(value: string, timeZone: string): string {
  const dayAfter = format(addDays(parseISO(value), 1), 'yyyy-MM-dd');
  return dateInputToLocalStartIso(dayAfter, timeZone);
}
