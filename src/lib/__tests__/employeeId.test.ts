import { describe, it, expect } from 'vitest';
import { nextEmployeeId } from '../employeeId';

describe('nextEmployeeId', () => {
  it('lấy số lớn nhất + 1, không đếm số người', () => {
    expect(nextEmployeeId([{ id: 'NV001' }, { id: 'NV026' }, { id: 'NV_ADMIN' }, { id: 'NV_IMP_1790000_0' }])).toBe('NV027');
  });
  it('chưa có ai thì bắt đầu từ NV001', () => expect(nextEmployeeId([])).toBe('NV001'));
});
