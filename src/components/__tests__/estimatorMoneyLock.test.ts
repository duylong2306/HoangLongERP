/**
 * KHÓA SỐ TIỀN của 3 màn dự toán (bước C3, docs/ke-hoach-linh-vuc-tuy-tao.md).
 * Các số mong đợi tính tay. Test đỏ nghĩa là CÁCH TÍNH GIÁ đã đổi: chỉ sửa số ở đây khi chủ dự án muốn đổi giá.
 * Đã khóa riêng ở nơi khác: bóc khối lượng (takeoffCalc.test.ts), giá trị hợp đồng (projectContract.test.ts).
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { load, runHandler } from './helpers/estimatorSource';

const XD = 'src/components/ConstructionEstimator.tsx';
const NT = 'src/components/CabinetEstimator.tsx';
const CK = 'src/components/MechanicalEstimator.tsx';

const totals = (items: any[]) => items.map(i => i.totalPrice);

describe('Xây dựng', () => {
  const house = (over: Record<string, unknown>) => runHandler(XD, 'handleCalculateHouseEstimate', {
    isLocked: false, houseEstimatePrices: [], selectedHouseType: '', ...over,
  });

  it('khái toán nhà: phân bổ 2-3-35-30-20-3-nội thất-7 theo diện tích × số tầng × đơn giá', () => {
    const items = house({ chieuDai: 10, chieuRong: 5, soTang: 3, donGiaKhaiToan: 7_000_000, nganSachNoiThat: 100_000_000 });
    expect(totals(items)).toEqual([21_000_000, 31_500_000, 367_500_000, 315_000_000, 210_000_000, 31_500_000, 100_000_000, 73_500_000]);
    expect(items.map(i => i.unitPrice)).toEqual(totals(items));
  });

  it('khái toán số lẻ: từng dòng làm tròn đến đồng', () => {
    const items = house({ chieuDai: 4.5, chieuRong: 3.3, soTang: 1, donGiaKhaiToan: 1_234_567, nganSachNoiThat: 0 });
    expect(totals(items)).toEqual([366_666, 550_000, 6_416_662, 5_499_996, 3_666_664, 550_000, 0, 1_283_332]);
  });

  it('thêm sản phẩm trong danh mục: số lượng × đơn giá, không làm tròn', () => {
    const add = (productQty: number, chosenPrice: number) => runHandler(XD, 'handleAddProductToQuote', {
      selectedProduct: { tenSanPham: 'Xây tường', donVi: 'm2' }, productQty, chosenPrice, customMaterial: '',
    });
    expect(totals(add(2.5, 1_200_000))).toEqual([3_000_000]);
    expect(totals(add(0.3335, 1000))).toEqual([333.5]);
  });

  it('công tác tự nhập: số lượng × đơn giá', () => {
    const items = runHandler(XD, 'handleAddCustomOtherProduct', {
      isLocked: false, quoteItems: [], customProductOtherName: 'Phá dỡ', customProductOtherQty: 3, customProductOtherUnitPrice: 450_000,
    });
    expect(totals(items)).toEqual([1_350_000]);
  });
});

describe('Nội thất', () => {
  const normalizeQty = load(NT, 'normalizeQty');

  const product = (productQty: unknown, chosenPrice: unknown, extra: Record<string, unknown> = {}, before: any[] = []) =>
    runHandler(NT, 'handleAddProductToQuote', {
      selectedProduct: { tenSanPham: 'Tủ áo', donVi: 'm2' }, productQty, chosenPrice, customMaterial: '',
      normalizeQty, editingItemId: null, draftProductImage: null, ...extra,
    }, before);

  it('thêm sản phẩm: nhận dấu phẩy thập phân, số lượng làm tròn 3 chữ số, để trống tính là 1', () => {
    expect(totals(product('2,5', '1500000'))).toEqual([3_750_000]);
    expect(totals(product(1.23456, 1_000_000))).toEqual([1_235_000]);
    expect(totals(product('', 800_000))).toEqual([800_000]);
  });

  it('sửa dòng đã có: tính lại đúng công thức, không thêm dòng mới', () => {
    const items = product(4, 250_000, { editingItemId: 'a' }, [{ id: 'a', totalPrice: 1 }, { id: 'b', totalPrice: 7 }]);
    expect(totals(items)).toEqual([1_000_000, 7]);
  });

  it('sản phẩm khác (tự nhập): số lượng × đơn giá', () => {
    const items = runHandler(NT, 'handleAddCustomOtherProduct', {
      customProductOtherName: 'Kệ trang trí', customProductOtherQty: '2', customProductOtherUnitPrice: '2000000,5',
      customProductOtherUnit: '', customProductOtherMaterial: '', normalizeQty, editingItemId: null, editingSource: null, draftProductImage: null,
    });
    expect(totals(items)).toEqual([4_000_001]);
  });
});

describe('Cơ khí', () => {
  const round3 = load(CK, 'round3');
  const parseNum = load(CK, 'parseNum', { round3 });
  /** Tỷ lệ mặc định của màn Cơ khí — đổi mặc định là đổi giá kết cấu thép */
  const config = { accessoryPercent: 8, laborPercent: 30, generalPercent: 12, profitPercent: 15, wastagePercent: 7 };
  const calculateItemPrice = load(CK, 'calculateItemPrice', { round3 });

  const add = (fields: Record<string, unknown>) => runHandler(CK, 'handleAddItem', {
    name: 'Cửa sắt', qty: '1', notes: '', sign: '', quyCach: '', unit: 'm2', drawingType: '', ngang: '', cao: '', unitPrice: '',
    weightKg: '', unitPricePerKg: '', steelTons: '', steelPricePerTon: '', zincCoatLiters: '', zincCoatPricePerLiter: '',
    weldingRodBoxes: '', weldingRodPricePerBox: '', directWelderLabor: '', group: 'custom', materials: '', pricingMethod: 'quick',
    editingItemId: null, itemImageUrl: null, quoteItems: [], estimatorMode: 'door', config, round3, parseNum, calculateItemPrice,
    ...fields,
  });

  it('cửa: (ngang × cao làm tròn 3 số) × đơn giá × số lượng', () => {
    expect(totals(add({ ngang: '1,2', cao: '2,35', unitPrice: '1500000', qty: '2' }))).toEqual([8_460_000]);
    expect(totals(add({ ngang: '1.2346', cao: '1', unitPrice: '1000000' }))).toEqual([1_235_000]);
    // 1,235 × 1,235 = 1,525225 → diện tích làm tròn còn 1,525 TRƯỚC khi nhân đơn giá
    expect(totals(add({ ngang: '1.235', cao: '1.235', unitPrice: '1000000' }))).toEqual([1_525_000]);
  });

  it('cửa không nhập kích thước: coi diện tích là 1', () => {
    expect(totals(add({ unitPrice: '900000', qty: '3' }))).toEqual([2_700_000]);
  });

  it('kết cấu thép tính nhanh: khối lượng × đơn giá/kg × số lượng', () => {
    expect(totals(add({ estimatorMode: 'steel', weightKg: '125,5', unitPricePerKg: '28000', qty: '2' }))).toEqual([7_028_000]);
  });

  it('kết cấu thép bóc tách: (vật tư + hao hụt + công thợ) × (1 + 65%) × số lượng', () => {
    const items = add({
      estimatorMode: 'steel', pricingMethod: 'detail', qty: '2',
      steelTons: '1,2', steelPricePerTon: '18000000', zincCoatLiters: '10', zincCoatPricePerLiter: '150000',
      weldingRodBoxes: '2', weldingRodPricePerBox: '400000', directWelderLabor: '5000000',
    });
    expect(totals(items)).toEqual([100_890_900]);
  });

  it('tỷ lệ mặc định trong màn đúng như bộ dùng để thử', () => {
    const block = fs.readFileSync(CK, 'utf8').match(/useState<QuoteConfig>\(\{([\s\S]*?)\}\)/)![1];
    for (const [key, value] of Object.entries(config)) expect(block).toMatch(new RegExp(`${key}: ${value},`));
  });
});

describe('Tổng báo giá của cả 3 màn', () => {
  it.each([XD, NT, CK])('%s: cộng các dòng, không chiết khấu, không VAT', file => {
    const subtotal = load<number>(file, 'subtotal', { quoteItems: [{ totalPrice: 1_000_000 }, { totalPrice: 250_000.5 }] });
    expect(subtotal).toBe(1_250_000.5);
    expect(load<number>(file, 'totalWithVat', { subtotal })).toBe(subtotal);
  });
});
