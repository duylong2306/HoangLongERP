import { describe, it, expect } from 'vitest';
import { computeMonthAttendanceAdjustments, isHolidayDate } from '../hrCalculations';

// Tháng 11/2026: 1/11 là Chủ nhật. Ngày nghỉ tuần = Chủ nhật (0).
const emp = { id: 'NV1', name: 'An', startDate: '2026-01-01' };
const coefs = [
  { id: 'MSHID', coefficient: 0.5 }, { id: 'ASHID', coefficient: 0.5 },
  { id: 'KP', coefficient: -1 }, { id: 'TCL', coefficient: 3 }, { id: 'TC', coefficient: 2 },
];
// Dữ liệu thật: mỗi ngày lễ 1 dòng {date:'dd/mm/yyyy'}
const holidays = [{ id: 'L1', date: '02/11/2026', name: 'Nghỉ bù' }];
const worked = (date: string) => ({ id: date, empId: 'NV1', date, timeInS: '08:00', timeOutS: '12:00', timeInC: '13:00', timeOutC: '17:00' });
const base = { emp, leaves: [], holidays, weekendDays: [0], coefs, month: '11', year: '2026', today: '2026-11-30' };

describe('isHolidayDate — đọc đúng dữ liệu ngày lễ thật', () => {
  it('dòng {date:dd/mm/yyyy}', () => expect(isHolidayDate('2026-11-02', holidays)).toBe(true));
  it('ngày khác không phải lễ', () => expect(isHolidayDate('2026-11-03', holidays)).toBe(false));
  it('vẫn hỗ trợ dạng cũ single / khoảng ngày', () => {
    expect(isHolidayDate('2026-11-05', [{ inputMode: 'single', singleDate: '2026-11-05' }])).toBe(true);
    expect(isHolidayDate('2026-11-06', [{ fromDate: '2026-11-05', toDate: '2026-11-07' }])).toBe(true);
  });
});

describe('computeMonthAttendanceAdjustments', () => {
  // Làm đủ mọi ngày thường trong tháng trừ ngày lễ 2/11 và 2 ngày vắng 10 & 11/11
  const allWeekdays: string[] = [];
  for (let d = 1; d <= 30; d++) {
    const date = `2026-11-${String(d).padStart(2, '0')}`;
    if (new Date(`${date}T00:00:00`).getDay() !== 0) allWeekdays.push(date);
  }
  const att = allWeekdays.filter(d => d !== '2026-11-02' && d !== '2026-11-10' && d !== '2026-11-11').map(worked);

  it('ngày lễ nghỉ → cộng 1 công; vắng 2 ngày không bản ghi → trừ 2 công', () => {
    const r = computeMonthAttendanceAdjustments({ ...base, attendance: att });
    expect(r.holidayPaidDays).toBe(1);
    expect(r.holidayDates).toEqual(['2026-11-02']);
    expect(r.absentPenaltyDays).toBe(-2);
    expect(r.absentDates).toEqual(['2026-11-10', '2026-11-11']);
  });

  it('đi làm đúng ngày lễ → KHÔNG cộng thêm (đã tính hệ số TCL)', () => {
    const r = computeMonthAttendanceAdjustments({ ...base, attendance: [...att, worked('2026-11-02')] });
    expect(r.holidayPaidDays).toBe(0);
  });

  it('có đơn nghỉ đã duyệt che ngày vắng → không trừ', () => {
    const leaves = [{ status: 'approved', type: 'Nghỉ phép năm', empId: 'NV1', fromDate: '2026-11-10', toDate: '2026-11-11' }];
    const r = computeMonthAttendanceAdjustments({ ...base, attendance: att, leaves });
    expect(r.absentPenaltyDays).toBe(0);
  });

  it('chưa tới ngày (tương lai) và trước ngày vào làm → không trừ', () => {
    const r1 = computeMonthAttendanceAdjustments({ ...base, attendance: att, today: '2026-11-09' });
    expect(r1.absentPenaltyDays).toBe(0);
    const r2 = computeMonthAttendanceAdjustments({ ...base, attendance: att, emp: { ...emp, startDate: '2026-11-12' } });
    expect(r2.absentPenaltyDays).toBe(0);
  });

  it('Chủ nhật (ngày nghỉ tuần) không bao giờ bị tính vắng', () => {
    const r = computeMonthAttendanceAdjustments({ ...base, attendance: att });
    expect(r.absentDates.every(d => new Date(`${d}T00:00:00`).getDay() !== 0)).toBe(true);
  });
});
