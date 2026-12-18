import { describe, it, expect } from 'vitest';
import { maxWindows, openConv, closeConv, setMin, layout, addBubble, keepExisting, readDock, MAX_REMEMBERED } from '../chatDock';

describe('chatDock', () => {
  it('số cửa sổ theo bề rộng màn hình (1–3)', () => {
    expect(maxWindows(400)).toBe(1);
    expect(maxWindows(800)).toBe(2);
    expect(maxWindows(1366)).toBe(3);
    expect(maxWindows(2560)).toBe(3);
  });
  it('mở hội thoại đã có thì đưa lên đầu và bung ra, không nhân đôi', () => {
    const a = openConv(openConv([], 'a'), 'b');
    expect(a.map(i => i.id)).toEqual(['b', 'a']);
    const b = openConv(setMin(a, 'a', true), 'a');
    expect(b).toEqual([{ id: 'a', min: false }, { id: 'b', min: false }]);
  });
  it('cửa sổ vượt số cho phép chuyển thành bong bóng; cái thu nhỏ cũng là bong bóng', () => {
    let items = ['a', 'b', 'c', 'd'].reduce(openConv, [] as ReturnType<typeof openConv>);   // d c b a
    items = setMin(items, 'c', true);
    expect(layout(items, 2)).toEqual({ windows: ['d', 'b'], bubbles: ['c', 'a'] });
  });
  it('đóng bỏ hẳn; chỉ nhớ tối đa MAX_REMEMBERED', () => {
    expect(closeConv(openConv([], 'a'), 'a')).toEqual([]);
    const many = Array.from({ length: 12 }, (_, i) => `c${i}`).reduce(openConv, [] as ReturnType<typeof openConv>);
    expect(many).toHaveLength(MAX_REMEMBERED);
  });
  it('tin mới của hội thoại chưa mở: thêm bong bóng thu nhỏ, không đụng cái đang có', () => {
    const items = openConv([], 'a');
    expect(addBubble(items, 'a')).toBe(items);
    expect(addBubble(items, 'z')).toEqual([{ id: 'a', min: false }, { id: 'z', min: true }]);
  });
  it('bỏ hội thoại không còn; đọc dữ liệu lưu hỏng thì trả danh sách trống', () => {
    expect(keepExisting([{ id: 'a', min: false }, { id: 'x', min: true }], id => id === 'a')).toEqual([{ id: 'a', min: false }]);
    expect(readDock('không phải json')).toEqual([]);
    expect(readDock('[{"id":"a","min":1},{"x":1}]')).toEqual([{ id: 'a', min: true }]);
  });
});
