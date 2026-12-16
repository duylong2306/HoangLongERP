import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import QuoteOffice from '../QuoteOffice';
import type { QuoteStore } from '../quoteStore';
import { buildContractHtml, contractBasis, unknownVariables, DEFAULT_CONTRACT_TEMPLATE } from '../contractTemplate';
import { buildQuoteHtml, DEFAULT_QUOTE_TEMPLATE } from '../quoteTemplate';
import { buildQuoteRecord, draftFromQuote, emptyQuote, validateQuote } from '../quoteModel';
import { emptyDraft, validateDraft, type CustomSector } from '../model';
import { emptyTerms, isEmptyTerms, paymentAmounts, validateTerms, newStage, type QuoteTerms } from '../terms';
import type { ArchivedQuote, Customer, Project } from '../../../types';
import type { UnitLine } from '../engines/unitPrice';

const { columns: _c, ...base } = emptyDraft();
const stages = (...pairs: [string, string][]) => pairs.map(([l, p], i) => newStage(l, p, i));
const defaults: QuoteTerms = { ...emptyTerms(), duration: '45 ngày', warranty: '12 tháng', validDays: '15', payments: stages(['Tạm ứng', '30'], ['Nghiệm thu', '70']) };
const sector: CustomSector = { ...base, key: 'lv_a', name: 'Rèm cửa', abbr: 'RC', terms: defaults };
const project = { id: 'p1', name: 'Rèm nhà anh Ba', type: 'lv_a', customerId: 'c1' } as Project;
const customer = { id: 'c1', name: 'Anh Ba', phone: '090', address: 'HN' } as Customer;
const line = (over: Partial<UnitLine> = {}): UnitLine => ({ id: 'l', name: 'Rèm vải', unit: 'm2', qty: '1', length: '', width: '', unitPrice: '1000000', ...over });
const make = (terms?: Partial<QuoteTerms>) => buildQuoteRecord(
  { ...emptyQuote(sector), lines: [line()], terms: { ...emptyQuote(sector).terms, startDate: '2026-12-20', endDate: '2027-01-30', ...terms } },
  { sector, project, customer, now: new Date('2026-12-08T03:00:00Z') },
);

describe('điều khoản & đợt thanh toán', () => {
  it('đợt cuối nhận phần còn lại nên cộng lại đúng tổng', () => {
    const amounts = paymentAmounts(1_000_000, stages(['a', '33.3333'], ['b', '33.3333'], ['c', '33.3334']));
    expect(amounts.reduce((s, n) => s + n, 0)).toBe(1_000_000);
    expect(paymentAmounts(1_000_000, defaults.payments)).toEqual([300_000, 700_000]);
  });

  it('kiểm tra: đủ 100%, tên đợt, ngày, hiệu lực', () => {
    expect(validateTerms(defaults)).toEqual([]);
    expect(validateTerms({ ...defaults, payments: stages(['a', '40'], ['b', '40']) }).join()).toContain('đủ 100%');
    expect(validateTerms({ ...defaults, payments: stages(['', '100']) }).join()).toContain('chưa có tên đợt');
    expect(validateTerms({ ...defaults, startDate: '2026-12-20', endDate: '2026-12-01' }).join()).toContain('Ngày hoàn thành');
    expect(validateTerms({ ...defaults, validDays: '0' }).join()).toContain('Hiệu lực');
    expect(validateTerms(emptyTerms())).toEqual([]);   // không điền gì là được
  });

  it('báo giá mới điền sẵn theo mặc định của lĩnh vực (mã đợt riêng, không có ngày)', () => {
    const q = emptyQuote(sector);
    expect(q.terms).toMatchObject({ duration: '45 ngày', warranty: '12 tháng', validDays: '15', startDate: '', endDate: '' });
    expect(q.terms.payments.map(p => p.percent)).toEqual(['30', '70']);
    expect(q.terms.payments[0].id).not.toBe(defaults.payments[0].id);
  });

  it('chặn lưu báo giá khi các đợt chưa đủ 100%', () => {
    const bad = { ...emptyQuote(sector), lines: [line()], terms: { ...defaults, payments: stages(['a', '40']) } };
    expect(validateQuote(bad).join()).toContain('đủ 100%');
  });

  it('báo giá cũ (chưa có điều khoản) mở ra lưu lại vẫn không bị gắn điều khoản; dấu vân tay không đổi', () => {
    const { terms: _t, ...cfg } = make().config as any;
    const old = { ...make(), config: cfg } as ArchivedQuote;
    const again = buildQuoteRecord(draftFromQuote(old), { sector, project, customer });
    expect(again.config.terms).toBeUndefined();
    expect(contractBasis(again)).toBe(contractBasis(old));
    expect(isEmptyTerms(draftFromQuote(old).terms)).toBe(true);
  });

  it('đổi điều khoản thì dấu vân tay hợp đồng đổi (hợp đồng đã soạn bị coi là cũ)', () => {
    expect(contractBasis(make())).not.toBe(contractBasis(make({ warranty: '24 tháng' })));
  });
});

describe('bản in báo giá và hợp đồng đọc cùng điều khoản', () => {
  it('bản in có hiệu lực, thời gian, bảo hành và số tiền từng đợt', () => {
    const html = buildQuoteHtml(make(), null, 'Rèm cửa');
    ['Hiệu lực báo giá: 15 ngày', 'Từ ngày 20/12/2026 đến ngày 30/01/2027 (45 ngày)', 'Bảo hành: 12 tháng', 'Đợt 1: Tạm ứng — 30% = <strong>300.000</strong>', 'Đợt 2: Nghiệm thu — 70% = <strong>700.000</strong>']
      .forEach(text => expect(html).toContain(text));
  });

  it('báo giá không có điều khoản thì bản in không có khối điều khoản', () => {
    expect(buildQuoteHtml(make({ duration: '', warranty: '', validDays: '', startDate: '', endDate: '', payments: [] }), null, 'Rèm cửa')).not.toContain('Điều khoản');
  });

  it('hợp đồng mẫu chung tự điền Điều 3, 4, 5; thiếu thì để chỗ trống cho người soạn', () => {
    const html = buildContractHtml(make(), null, 'Rèm cửa');
    expect(html).toContain('Đợt 1: Tạm ứng — 30% = <strong>300.000</strong>');
    expect(html).toContain('Từ ngày 20/12/2026 đến ngày 30/01/2027 (45 ngày)');
    expect(html).toContain('12 tháng');
    const blank = buildContractHtml(make({ duration: '', warranty: '', startDate: '', endDate: '', payments: [] }), null, 'Rèm cửa');
    expect(blank).toContain('Tạm ứng ……%');
    expect(blank).toContain('Thời gian bảo hành …… tháng');
  });

  it('mẫu riêng: thay biến, thoát ký tự lạ, biến sai giữ nguyên', () => {
    const q = { ...make(), customerName: '<b>Ba</b>' } as ArchivedQuote;
    const html = buildContractHtml(q, { companyName: 'Công ty Thử' }, 'Rèm cửa', new Date('2026-12-08'),
      '<p>{{TEN_CONG_TY}} ký với {{TEN_KHACH_HANG}}: {{TONG_CONG}} đồng, tạm ứng {{TY_LE_TAM_UNG}}% = {{SO_TIEN_TAM_UNG}}, khởi công {{NGAY_KHOI_CONG}} {{SAI_TEN}}</p>');
    // Mẫu không có khối ký tên thì hệ thống thêm vào cuối
    expect(html.startsWith('<p>Công ty Thử ký với &lt;b&gt;Ba&lt;/b&gt;: 1.000.000 đồng, tạm ứng 30% = 300.000, khởi công 20/12/2026 {{SAI_TEN}}</p>')).toBe(true);
    expect(html).toContain('ĐẠI DIỆN BÊN B');
  });

  it('nhận ra biến gõ sai và mẫu có sẵn không có biến sai', () => {
    expect(unknownVariables('{{TEN_CONG_TY}} {{TEN_CONG_TI}} {{ TONG_CONG }}')).toEqual(['TEN_CONG_TI']);
    expect(unknownVariables(DEFAULT_CONTRACT_TEMPLATE)).toEqual([]);
  });
});

describe('lưu lĩnh vực', () => {
  it('chặn mẫu hợp đồng có biến sai và đợt thanh toán không đủ 100%', () => {
    const draft = { ...emptyDraft(), name: 'Rèm', abbr: 'RM' };
    expect(validateDraft({ ...draft, contractTemplate: '<p>{{TEN_KH}}</p>' }, [])).toEqual(['Mẫu hợp đồng có biến không đúng: {{TEN_KH}}.']);
    expect(validateDraft({ ...draft, terms: { ...emptyTerms(), payments: stages(['a', '50']) } }, []).join()).toContain('Điều khoản mặc định');
    expect(validateDraft({ ...draft, terms: defaults, contractTemplate: DEFAULT_CONTRACT_TEMPLATE }, [])).toEqual([]);
  });
});

describe('màn báo giá: điều khoản', () => {
  const memory = () => {
    const rows: ArchivedQuote[] = [];
    const store: QuoteStore = {
      getBusiness: async () => ({ companyName: 'Công ty Thử' }),
      ensureReceivable: vi.fn(async () => {}),
      list: async key => rows.filter(r => r.sector === key),
      save: vi.fn(async q => { const i = rows.findIndex(r => r.id === q.id); if (i < 0) rows.push(q); else rows[i] = q; }),
    };
    return { rows, store };
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('điền sẵn mặc định, hiện số tiền từng đợt theo tổng, sửa được và lưu cùng báo giá', async () => {
    const { rows, store } = memory();
    render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[customer]} preselectedProjectId="p1" store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: /Lập báo giá/ }));
    type('Hạng mục dòng 1', 'Rèm vải');
    type('Đơn giá dòng 1', '2000000');
    expect((screen.getByLabelText('Bảo hành') as HTMLInputElement).value).toBe('12 tháng');
    expect(screen.getByTestId('stage-amount-1').textContent).toBe('600.000 đ');
    expect(screen.getByTestId('stage-amount-2').textContent).toBe('1.400.000 đ');

    // Chia sai thì không lưu được
    type('Tỷ lệ đợt thanh toán 2', '60');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu báo giá' }));
    expect(screen.getByRole('alert').textContent).toContain('đủ 100%');
    expect(store.save).not.toHaveBeenCalled();

    type('Tỷ lệ đợt thanh toán 1', '40');
    type('Bảo hành', '24 tháng');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu báo giá' }));
    await waitFor(() => expect(rows).toHaveLength(1));
    expect(rows[0].config.terms).toMatchObject({ warranty: '24 tháng', payments: [{ percent: '40' }, { percent: '60' }] });
  });
});

describe('màn hợp đồng dùng mẫu riêng của lĩnh vực', () => {
  it('thay biến trong mẫu riêng bằng số liệu báo giá', async () => {
    const approved = { ...make(), isApproved: true } as ArchivedQuote;
    const store: QuoteStore = { getBusiness: async () => ({ companyName: 'Công ty Thử' }), ensureReceivable: async () => {}, list: async () => [approved], save: async () => {} };
    const withTemplate = { ...sector, contractTemplate: '<p>HĐ {{SO_HOP_DONG}} giữa {{TEN_CONG_TY}} và {{TEN_KHACH_HANG}}, bảo hành {{BAO_HANH}}</p>' };
    render(<QuoteOffice projects={[project]} sectors={[withTemplate]} customers={[customer]} preselectedProjectId="p1" store={store} canApproveContract />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hợp đồng' }));
    const body = await screen.findByTestId('contract-body');
    await waitFor(() => expect(body.textContent).toContain('giữa Công ty Thử và Anh Ba, bảo hành 12 tháng'));
    expect(body.textContent).toContain(`HĐ${approved.code.replace(/^BG/, '')}`);
  });
});


describe('kế thừa mẫu hợp đồng của lĩnh vực cứng gốc', () => {
  const oldStyle = '<p>{{SO_HOP_DONG}} - {{HANG_MUC}} tại {{DIA_DIEM}} ngày {{NGAY_KY_HĐ}}</p><p>Bên A: {{TEN_KHACH_HANG}}, đại diện {{DAI_DIEN_KHACH_HANG}}, MST {{MST_KHACH_HANG}}, email {{EMAIL_KHACH_HANG}}</p>'
    + '<p>Tạm ứng {{SO_TIEN_TAM_UNG}} còn lại {{SO_TIEN_CONG_LAI}}; bảo hành {{THOI_GIAN_BAO_HANH}}; bảo lãnh {{GIA_TRI_BAO_LANH}}</p>{{BANG_CHI_TIET_BÁO_GIÁ}}';

  it('mẫu cũ dùng nguyên vẹn: đủ biến cũ, biến không có dữ liệu để trống, không bị coi là biến sai', () => {
    expect(unknownVariables(oldStyle)).toEqual([]);
    const q = { ...make(), config: { ...make().config, customerRepresentative: 'Ông Ba', customerTaxCode: '0123', customerEmail: 'ba@x.vn' } } as ArchivedQuote;
    const html = buildContractHtml(q, null, 'Xây dựng', new Date('2026-12-08'), oldStyle);
    expect(html).toContain('tại HN ngày 08/12/2026');
    ['đại diện Ông Ba, MST 0123, email ba@x.vn', 'Tạm ứng 300.000 còn lại 700.000', 'bảo hành 12 tháng', 'bảo lãnh ……………………', '<table'].forEach(t => expect(html).toContain(t));
    expect(html).toContain('ĐẠI DIỆN BÊN A');   // thêm khối ký tên
  });

  it('chưa có người đại diện thì lấy tên khách hàng (như Hồ Sơ cũ)', () => {
    expect(buildContractHtml(make(), null, 'X', new Date(), '<p>{{DAI_DIEN_KHACH_HANG}}</p>')).toContain('<p>Anh Ba</p>');
  });

  it('báo giá lưu kèm đại diện, MST, email của khách hàng', () => {
    const q = buildQuoteRecord({ ...emptyQuote(sector), lines: [line()] }, { sector, project, customer: { ...customer, representative: 'Ông Ba', taxOrIdNumber: '0123', email: 'ba@x.vn' } });
    expect(q.config).toMatchObject({ customerRepresentative: 'Ông Ba', customerTaxCode: '0123', customerEmail: 'ba@x.vn' });
  });

  const approved = { ...make(), isApproved: true } as ArchivedQuote;
  const showContract = async (sec: CustomSector, legacy: string) => {
    const store: QuoteStore = { getBusiness: async () => ({ companyName: 'Công ty Thử' }), ensureReceivable: async () => {}, list: async () => [approved], save: async () => {}, getLegacyContractTemplate: vi.fn(async () => legacy) };
    render(<QuoteOffice projects={[project]} sectors={[sec]} customers={[customer]} preselectedProjectId="p1" store={store} canApproveContract />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hợp đồng' }));
    return { store, body: await screen.findByTestId('contract-body') };
  };

  it('lĩnh vực sao chép từ lĩnh vực cứng, chưa có mẫu riêng → dùng mẫu của Hồ Sơ cũ', async () => {
    const { store, body } = await showContract({ ...sector, legacyKey: 'construction' }, '<p>MẪU CŨ {{TEN_KHACH_HANG}}</p>');
    await waitFor(() => expect(body.textContent).toContain('MẪU CŨ Anh Ba'));
    expect(store.getLegacyContractTemplate).toHaveBeenCalledWith('construction');
    expect(screen.getByText(/kế thừa/)).toBeTruthy();
  });

  it('có mẫu riêng thì không kế thừa; công ty chưa lưu mẫu cũ thì dùng mẫu chung', async () => {
    const own = await showContract({ ...sector, legacyKey: 'construction', contractTemplate: '<p>MẪU RIÊNG</p>' }, '<p>MẪU CŨ</p>');
    await waitFor(() => expect(own.body.textContent).toContain('MẪU RIÊNG'));
    expect(own.body.textContent).not.toContain('MẪU CŨ');
    expect(own.store.getLegacyContractTemplate).not.toHaveBeenCalled();
  });

  it('công ty chưa lưu mẫu ở Hồ Sơ cũ → mẫu chung của hệ thống', async () => {
    const { body } = await showContract({ ...sector, legacyKey: 'furniture' }, '');
    await waitFor(() => expect(body.textContent).toContain('HỢP ĐỒNG KINH TẾ'));
  });
});


describe('mẫu bản in báo giá sửa được như mẫu hợp đồng', () => {
  it('mẫu riêng: thay biến, thoát ký tự lạ, biến sai giữ nguyên', () => {
    const q = { ...make(), customerName: '<i>Ba</i>', notes: 'Giao trong 5 ngày' } as ArchivedQuote;
    const html = buildQuoteHtml(q, { companyName: 'Công ty Thử' }, 'Rèm cửa', '<p>{{TEN_CONG_TY}} gửi {{TEN_KHACH_HANG}}: {{SO_BAO_GIA}}, tổng {{TONG_CONG}} ({{TONG_CONG_CHU}}) {{SAI}}</p>{{DIEU_KHOAN}}{{GHI_CHU}}');
    expect(html).toContain(`<p>Công ty Thử gửi &lt;i&gt;Ba&lt;/i&gt;: ${q.code}, tổng 1.000.000 (Một triệu đồng) {{SAI}}</p>`);
    expect(html).toContain('Đợt 1: Tạm ứng');
    expect(html).toContain('Giao trong 5 ngày');
    expect(html).not.toContain('BẢNG BÁO GIÁ');   // không lẫn mẫu chung
  });

  it('không có mẫu riêng thì dùng mẫu chung; mẫu chung không có biến sai', () => {
    expect(buildQuoteHtml(make(), null, 'Rèm cửa', '  ')).toContain('BẢNG BÁO GIÁ');
    expect(unknownVariables(DEFAULT_QUOTE_TEMPLATE, 'quote')).toEqual([]);
    expect(unknownVariables('{{KHOI_CONG_TY}}', 'contract')).toEqual(['KHOI_CONG_TY']);   // biến riêng của báo giá, hợp đồng không có
  });

  it('chặn lưu lĩnh vực khi mẫu bản in có biến sai', () => {
    const draft = { ...emptyDraft(), name: 'Rèm', abbr: 'RM' };
    expect(validateDraft({ ...draft, quoteTemplate: '<p>{{TEN_KH}}</p>' }, [])).toEqual(['Mẫu bản in báo giá có biến không đúng: {{TEN_KH}}.']);
    expect(validateDraft({ ...draft, quoteTemplate: DEFAULT_QUOTE_TEMPLATE }, [])).toEqual([]);
  });

  it('màn in báo giá dùng mẫu riêng của lĩnh vực', async () => {
    const saved = make() as ArchivedQuote;
    const store: QuoteStore = { getBusiness: async () => ({ companyName: 'Công ty Thử' }), ensureReceivable: async () => {}, list: async () => [saved], save: async () => {} };
    render(<QuoteOffice projects={[project]} sectors={[{ ...sector, quoteTemplate: '<p>BẢN IN RIÊNG {{TEN_KHACH_HANG}}</p>' }]} customers={[customer]} preselectedProjectId="p1" store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bản in' }));
    await waitFor(() => expect(screen.getByTestId('quote-body').textContent).toContain('BẢN IN RIÊNG Anh Ba'));
  });
});


describe('bấm nút Báo Giá / Hợp Đồng / Hồ Sơ Pháp Lý trên thẻ dự án', () => {
  const older = { ...make(), id: 'q_old', code: 'BG-CŨ', createdAt: '2026-12-01T00:00:00Z', isApproved: true } as ArchivedQuote;
  const newer = (over: Partial<ArchivedQuote> = {}) => ({ ...make(), id: 'q_new', code: 'BG-MỚI', createdAt: '2026-12-10T00:00:00Z', ...over }) as ArchivedQuote;
  const open = async (doc: string, rows: ArchivedQuote[]) => {
    const store: QuoteStore = { getBusiness: async () => ({ companyName: 'Công ty Thử' }), ensureReceivable: async () => {}, list: async () => rows, save: async () => {} };
    const handled = vi.fn();
    render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[customer]} preselectedProjectId="p1" store={store} openRequest={{ doc }} onRequestHandled={handled} />);
    return handled;
  };

  it('Hợp Đồng: mở thẳng hợp đồng của báo giá mới nhất (đã duyệt)', async () => {
    const handled = await open('contract', [older, newer({ isApproved: true })]);
    expect(await screen.findByTestId('contract-body')).toBeTruthy();
    expect(screen.getByText(/Hợp đồng của BG-MỚI/)).toBeTruthy();
    await waitFor(() => expect(handled).toHaveBeenCalled());
  });

  it('Hợp Đồng: báo giá mới nhất chưa duyệt thì báo rõ, không mở bản cũ', async () => {
    await open('contract', [older, newer()]);
    expect(await screen.findByText(/chưa được duyệt/)).toBeTruthy();
    expect(screen.queryByTestId('contract-body')).toBeNull();
  });

  it('Báo Giá: mở thẳng báo giá mới nhất; chưa có báo giá thì nhắc lập mới', async () => {
    await open('quote', [older, newer()]);
    expect(await screen.findByText(/BG-MỚI · Rèm nhà anh Ba/)).toBeTruthy();
    expect((screen.getByLabelText('Bảo hành') as HTMLInputElement).value).toBe('12 tháng');
  });

  it('Báo Giá: dự án chưa có báo giá', async () => {
    await open('quote', []);
    expect(await screen.findByText(/Bấm "Lập báo giá" để bắt đầu/)).toBeTruthy();
  });

  it('Hồ Sơ Pháp Lý: mở thẳng tab hồ sơ pháp lý', async () => {
    const handled = await open('legal', [newer()]);
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Hồ sơ pháp lý' }).getAttribute('aria-selected')).toBe('true'));
    expect(handled).toHaveBeenCalled();
  });
});


describe('tab Hợp đồng riêng, tự sinh từ báo giá đã duyệt', () => {
  const approved = { ...make(), id: 'q_ok', code: 'BG-ĐÃ-DUYỆT', createdAt: '2026-12-10T00:00:00Z', isApproved: true } as ArchivedQuote;
  const pending = { ...make(), id: 'q_wait', code: 'BG-CHỜ', createdAt: '2026-12-11T00:00:00Z', isApproved: false } as ArchivedQuote;
  const show = (rows: ArchivedQuote[]) => {
    const store: QuoteStore = { getBusiness: async () => ({ companyName: 'Công ty Thử' }), ensureReceivable: async () => {}, list: async () => rows, save: async () => {} };
    render(<QuoteOffice projects={[project]} sectors={[sector]} customers={[customer]} preselectedProjectId="p1" store={store} />);
  };

  it('có tab Hợp đồng riêng; tab Báo giá không còn nhúng màn hợp đồng', async () => {
    show([approved]);
    expect(await screen.findByText('BG-ĐÃ-DUYỆT')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Hợp đồng' }));
    expect(await screen.findByText('Hợp đồng của BG-ĐÃ-DUYỆT')).toBeTruthy();
    expect(screen.queryByTestId('contract-body')).toBeNull();   // chưa mở thì chỉ có danh sách
  });

  it('báo giá đã duyệt: Mở hợp đồng → hợp đồng tự sinh; báo giá chưa duyệt thì không có nút mở', async () => {
    show([approved, pending]);
    fireEvent.click(await screen.findByRole('tab', { name: 'Hợp đồng' }));
    expect(await screen.findByText('Hợp đồng của BG-CHỜ')).toBeTruthy();
    expect(screen.getByText('Duyệt báo giá trước để tạo hợp đồng')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mở hợp đồng' }));
    expect(await screen.findByTestId('contract-body')).toBeTruthy();
  });
});
