import { legs, type Trip } from './model';

// Only approved loadout fields belong on a driver copy. Never serialize the whole record.
export function driverCopy({ leg, manifest, plan }: Trip, format: (date: string) => string) {
  const { origin, originCity, originState, destination, city, state, weight, width, height, length } = plan;
  return [
    ['Trip', [legs[leg], plan.reference].join('  /  ')],
    ['Equipment', [manifest.name, manifest.make, manifest.model, manifest.serial].filter(Boolean).join('  /  ')],
    ['Attachments', manifest.kit || plan.kit || 'None listed'],
    ['Driver', [plan.carrier, plan.driver, plan.phone].filter(Boolean).join('  /  ')],
    ['Truck and trailer', [plan.truck, plan.trailer].filter(Boolean).join('  /  ')],
    ['Pickup', [origin, originCity, originState].join(', ')],
    ['Delivery', [destination, city, state].join(', ')],
    ['Site contact', plan.contact],
    ['Schedule', format(plan.start) + '  to  ' + format(plan.due)],
    ['Route', plan.route || 'Private site only'],
    ['Loaded size', plan.permit === 'private' ? 'Private site only' :
      weight + ' lb gross  /  W x H x L (in)  ' + [width, height, length].join(' x ')],
    ['Documents', [plan.gate === 'yes' && 'Gate pass', plan.permit === 'required' && 'Permit', 'Bill of lading or ticket']
      .filter(Boolean).join('  /  ')],
    ['Condition at pickup', plan.condition],
  ];
}

export async function downloadSheet(trip: Trip) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const number = trip.id.slice(-8);
  const time = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'long' });
  let y = 0;
  const header = () => {
    doc.setTextColor(23, 48, 64).setFont('helvetica', 'bold').setFontSize(17).text('Equipment handoff', 15, 20);
    doc.setFontSize(10).text('EquipQR    /    ' + number + '    /    ' + doc.getNumberOfPages(), 200, 20, { align: 'right' });
    doc.setDrawColor(22, 125, 121).line(15, 24, 200, 24);
    y = 33;
  };
  header();
  for (const [name, value] of driverCopy(trip, date => time.format(new Date(date)))) {
    doc.setFont('helvetica', 'normal').setFontSize(10);
    const lines: string[] = doc.splitTextToSize(value, 141);
    if (y + lines.length * 5 > 260) { doc.addPage(); header(); }
    doc.setFont('helvetica', 'bold').text(name, 15, y);
    doc.setFont('helvetica', 'normal').text(lines, 58, y);
    y += 4 + 5 * lines.length;
  }
  if (y > 197) { doc.addPage(); header(); }
  doc.setFont('helvetica', 'bold').setFontSize(11).text('Confirm serial, attachments and arrival condition', 15, y + 5);
  doc.setDrawColor(154, 166, 175).line(15, y + 16, 200, y + 16).line(15, y + 26, 200, y + 26);
  doc.setFont('helvetica', 'normal').setFontSize(10);
  for (const [i, who] of ['Released by', 'Received by'].entries()) {
    const line = y + 39 + i * 15;
    doc.text(who, 15, line).line(40, line, 143, line).text('Date / time', 146, line).line(166, line, 200, line);
  }
  doc.setFontSize(9).text('Return the signed copy to the office. Carry any required permits and carrier paperwork separately.', 15, y + 64);
  doc.save('handoff-' + number + '.pdf');
}
