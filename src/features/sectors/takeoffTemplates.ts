/** Mẫu bóc tách dùng lại, lưu theo công ty và lĩnh vực (bảng `construction_norms` sẵn có, không cần SQL mới). */
import { dbService } from '../../lib/dbService';
import type { BoardTemplate } from './engines/takeoffBoard';

export interface TemplateShelf {
  load(sectorKey: string): Promise<BoardTemplate[]>;
  save(sectorKey: string, templates: BoardTemplate[]): Promise<void>;
}

const key = (sectorKey: string) => `takeoff_templates_${sectorKey}`;

export const defaultShelf: TemplateShelf = {
  load: async sectorKey => {
    const data: any = await dbService.constructionNorms.get(key(sectorKey));
    return Array.isArray(data) ? data : [];
  },
  save: (sectorKey, templates) => dbService.constructionNorms.save(key(sectorKey), templates),
};
