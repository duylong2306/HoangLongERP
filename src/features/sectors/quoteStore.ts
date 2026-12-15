/** Đọc/ghi dữ liệu của báo giá và hợp đồng lĩnh vực tự tạo (tách riêng để test thay bằng bộ nhớ). */
import { dbService, invalidateCache } from '../../lib/dbService';
import type { ArchivedQuote } from '../../types';
import type { BusinessParty } from './contractTemplate';
import { loadLegacyContractTemplate } from './legacyContract';
import type { BuiltinSectorKey } from './registry';

export interface QuoteStore {
  list(sectorKey: string): Promise<ArchivedQuote[]>;
  save(quote: ArchivedQuote): Promise<void>;
  getBusiness(): Promise<BusinessParty | null>;
  /** Mẫu hợp đồng đã lưu của lĩnh vực cứng gốc ('' nếu chưa có). Không bắt buộc (bản thử có thể bỏ qua) */
  getLegacyContractTemplate?(key: BuiltinSectorKey): Promise<string>;
  ensureReceivable(quote: ArchivedQuote, fieldName: string): Promise<void>;
}

export const defaultQuoteStore: QuoteStore = {
  list: key => dbService.archivedQuotes.list(key),
  save: async quote => {
    await dbService.archivedQuotes.save(quote);
    // Bảng dự án, công việc, Kế toán nghe sự kiện này để cập nhật trạng thái và giá trị hợp đồng
    window.dispatchEvent(new CustomEvent('hl-archived-quotes-updated'));
  },
  getBusiness: () => dbService.businessProfile.get(),
  getLegacyContractTemplate: loadLegacyContractTemplate,
  /* Công Nợ Thu cần một dòng "neo" cho mỗi dự án (giống ContractDocument.tsx). Số tiền thật do Kế toán
   * tự cộng từ các hợp đồng đã duyệt, nên đã có dòng thì không tạo thêm. */
  ensureReceivable: async (quote, fieldName) => {
    if (!quote.projectId) return;
    invalidateCache('accounting_receivables');
    const rows = await dbService.accountingReceivables.list();
    if (rows.some((r: any) => r.projectId === quote.projectId && r.isAuto === true)) return;
    await dbService.accountingReceivables.save({
      id: crypto.randomUUID(),
      projectName: quote.projectName || '',
      investor: quote.customerName || '',
      customerId: quote.customerId || undefined,
      field: fieldName,
      contractValue: quote.totalAmount || 0,
      collected: 0,
      remaining: quote.totalAmount || 0,
      notes: '',
      isAuto: true,
      projectId: quote.projectId,
    });
  },
};

export const STALE_MESSAGE = 'Báo giá này vừa được người khác thay đổi. Đóng rồi mở lại để xem bản mới nhất.';

/** Chặn ghi đè: bản trên máy chủ phải đúng là bản người dùng đang xem (nhất là khi duyệt) */
export async function assertUnchanged(store: QuoteStore, viewed: ArchivedQuote): Promise<ArchivedQuote> {
  const fresh = (await store.list(viewed.sector as string)).find(q => q.id === viewed.id);
  if (!fresh || fresh.updatedAt !== viewed.updatedAt) throw new Error(STALE_MESSAGE);
  return fresh;
}

export async function applyChange(store: QuoteStore, viewed: ArchivedQuote, changes: Partial<ArchivedQuote>): Promise<ArchivedQuote> {
  const fresh = await assertUnchanged(store, viewed);
  const next = { ...fresh, ...changes, updatedAt: new Date().toISOString() } as ArchivedQuote;
  await store.save(next);
  return next;
}
