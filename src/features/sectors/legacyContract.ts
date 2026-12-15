/**
 * KẾ THỪA mẫu hợp đồng của lĩnh vực cứng gốc (Xây dựng / Nội thất / Cơ khí).
 * Hồ Sơ cũ lưu mẫu hợp đồng của công ty trong bảng quotation_configs (mục "Mẫu"). Lĩnh vực mới sao chép
 * từ lĩnh vực cũ nào thì dùng đúng mẫu đó, nên công ty không phải soạn lại từ đầu.
 * Chỉ lấy mẫu công ty ĐÃ LƯU; không lấy mẫu mặc định có sẵn trong mã vì nó ghi cứng tên Hoàng Long.
 */
import { dbService } from '../../lib/dbService';
import type { BuiltinSectorKey } from './registry';

/** Trả về HTML mẫu, hoặc '' nếu công ty chưa lưu mẫu riêng / không đọc được */
export async function loadLegacyContractTemplate(key: BuiltinSectorKey): Promise<string> {
  try {
    const config = await dbService.quotationConfigs.get(key);
    const html = config?.contractTemplate;
    return typeof html === 'string' && html.replace(/<[^>]*>/g, '').trim() ? html : '';
  } catch {
    return '';
  }
}
