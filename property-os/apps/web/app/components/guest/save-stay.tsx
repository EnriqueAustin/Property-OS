'use client';

import { CalendarPlus, Download, Printer } from 'lucide-react';
import { Button } from '../ui';

interface SaveStayProps {
  propertyName: string;
  location?: string | null;
  reference: string;
  checkIn: string;
  checkOut: string;
  details: string;
  uid: string;
}

const compact = (ymd: string) => ymd.replace(/-/g, '');

/** Calendar and print options for a stay; dates are all-day so no timezone applies. */
export function SaveStay({ propertyName, location, reference, checkIn, checkOut, details, uid }: SaveStayProps) {
  const title = `Stay at ${propertyName}`;

  const openGoogle = () => {
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: title,
      dates: `${compact(checkIn)}/${compact(checkOut)}`,
      details,
      location: location || propertyName,
    });
    window.open(`https://calendar.google.com/calendar/render?${params}`, '_blank', 'noopener');
  };

  const downloadIcs = () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//PropertyOS//Booking//EN',
      'BEGIN:VEVENT',
      `DTSTART;VALUE=DATE:${compact(checkIn)}`,
      `DTEND;VALUE=DATE:${compact(checkOut)}`,
      `SUMMARY:${title}`,
      `DESCRIPTION:${details.replace(/\n/g, '\\n')}`,
      `LOCATION:${location || propertyName}`,
      `UID:${uid}@propertyos`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `booking-${reference}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <Button variant="secondary" size="sm" onClick={openGoogle} icon={<CalendarPlus size={16} aria-hidden />}>
        Google Calendar
      </Button>
      <Button variant="secondary" size="sm" onClick={downloadIcs} icon={<Download size={16} aria-hidden />}>
        Calendar file
      </Button>
      <Button variant="secondary" size="sm" onClick={() => window.print()} icon={<Printer size={16} aria-hidden />}>
        Print
      </Button>
    </div>
  );
}
