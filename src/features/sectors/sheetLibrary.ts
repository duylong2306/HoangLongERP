/**
 * CÔNG THỨC BÁO GIÁ GỢI Ý cho 16 ngành. Mỗi cột viết gọn: "Tên:giá trị" = số, "Tên$giá" = tiền, "Tên=công thức";
 * dấu * ở cuối = in cho khách. Giá điền sẵn là GIÁ MINH HỌA, công ty phải thay bằng giá của mình.
 */
import { TOTAL_ID, type SectorSheet, type SheetColumn } from './engines/sheet';

export interface LibraryFormula { name: string; unit: string; tip: string; cols: string[] }
export interface LibraryIndustry { name: string; group: string; ref?: string; list: LibraryFormula[] }
const t = (name: string, unit: string, tip: string, ...cols: string[]): LibraryFormula => ({ name, unit, tip, cols });

export const LIBRARY: LibraryIndustry[] = [
  { name: 'Xây dựng, sửa nhà', group: 'Xây và hoàn thiện', ref: 'Báo chí 2026: trọn gói khoảng 4,8–8 triệu/m², thô 3,3–4 triệu/m²; móng tính 30–50%, mái 50–70% diện tích sàn.', list: [
    t('Xây trọn gói theo m² quy đổi', 'm²', 'Quy móng, mái, sân về diện tích sàn rồi nhân đơn giá.',
      'Diện tích một sàn:60*', 'Số tầng:2*', 'Hệ số móng %:50', 'Hệ số mái %:50', 'Sân và phần khác:0', 'Đơn giá$6000000',
      'Diện tích quy đổi=Diện tích một sàn * (Số tầng + Hệ số móng % / 100 + Hệ số mái % / 100) + Sân và phần khác*', 'Số lượng=Diện tích quy đổi', 'Thành tiền=Số lượng * Đơn giá*'),
    t('Hạng mục vật tư và nhân công', 'm³', 'Dùng cho xây, tô, lát. Công trình nhiều dòng đo thì dùng Bảng bóc tách.',
      'Số bộ phận:1', 'Dài:10*', 'Rộng:0.2*', 'Cao:3.3*', 'Đơn giá vật tư$1500000', 'Đơn giá nhân công$600000', 'Hệ số khó:1',
      'Số lượng=Số bộ phận * Dài * Rộng * Cao*', 'Thành tiền=Số lượng * (Đơn giá vật tư + Đơn giá nhân công) * Hệ số khó*'),
  ] },
  { name: 'Thạch cao, sơn, chống thấm', group: 'Xây và hoàn thiện', list: [
    t('Trần, vách thạch cao', 'm²', 'Trần giật cấp cộng thêm phần thành đứng vào diện tích.',
      'Dài:6*', 'Rộng:4*', 'Mét dài giật cấp:8', 'Cao thành cấp:0.2', 'Đơn giá$185000',
      'Số lượng=Dài * Rộng + Mét dài giật cấp * Cao thành cấp*', 'Thành tiền=Số lượng * Đơn giá*'),
    t('Sơn nước tường', 'm²', 'Trừ cửa; cộng công bả và sơn lót riêng.',
      'Dài tường:20', 'Cao tường:3.2', 'Diện tích cửa trừ:6', 'Đơn giá bả$35000', 'Đơn giá sơn$45000',
      'Số lượng=MAX(Dài tường * Cao tường - Diện tích cửa trừ; 0)*', 'Đơn giá=Đơn giá bả + Đơn giá sơn', 'Thành tiền=Số lượng * Đơn giá*'),
    t('Chống thấm sàn, sân thượng', 'm²', 'Diện tích gồm cả chân tường vén lên.',
      'Dài:8*', 'Rộng:5*', 'Cao vén chân tường:0.3', 'Đơn giá$160000',
      'Số lượng=Dài * Rộng + (Dài + Rộng) * 2 * Cao vén chân tường*', 'Thành tiền=Số lượng * Đơn giá*'),
  ] },
  { name: 'Nội thất', group: 'Nội thất và vật liệu', ref: 'Kính ốp bếp, phụ kiện, chậu vòi thường báo riêng ngoài giá mét dài.', list: [
    t('Tủ bếp theo mét dài', 'bộ', 'Tủ dưới, tủ trên tính mét dài; đá, kính, phụ kiện tách riêng.',
      'Mét tủ dưới:3.2*', 'Giá tủ dưới$3200000', 'Mét tủ trên:3*', 'Giá tủ trên$2800000', 'Mét mặt đá:3.2*', 'Giá mặt đá$1800000', 'Mét kính ốp:3*', 'Giá kính ốp$1200000', 'Phụ kiện$6500000', 'Số lượng:1',
      'Thành tiền=(Mét tủ dưới * Giá tủ dưới + Mét tủ trên * Giá tủ trên + Mét mặt đá * Giá mặt đá + Mét kính ốp * Giá kính ốp + Phụ kiện) * Số lượng*'),
    t('Tủ áo, kệ theo m² mặt đứng', 'bộ', 'Ngang × cao; phụ kiện thêm tính riêng.',
      'Ngang:2.4*', 'Cao:2.6*', 'Số lượng:1*', 'Đơn giá$2900000', 'Phụ kiện thêm$0*',
      'Diện tích=Ngang * Cao*', 'Thành tiền=Diện tích * Đơn giá * Số lượng + Phụ kiện thêm*'),
  ] },
  { name: 'Rèm, sàn, giấy dán tường', group: 'Nội thất và vật liệu', ref: 'Một đơn vị rèm: rèm cuốn, tổ ong dưới 1 m² tính 1 m², cao tối thiểu 1 m.', list: [
    t('Rèm vải theo mét vải', 'bộ', 'Mét vải = ngang × độ nhún; thanh treo tính theo mét ngang.',
      'Ngang:3.2*', 'Cao:2.7*', 'Độ nhún:2.5', 'Giá vải mỗi mét$220000', 'Công may mỗi mét$40000', 'Giá thanh mỗi mét$150000', 'Số lượng:1*',
      'Mét vải=Ngang * Độ nhún*', 'Thành tiền=(Mét vải * (Giá vải mỗi mét + Công may mỗi mét) + Ngang * Giá thanh mỗi mét) * Số lượng*'),
    t('Rèm cuốn, rèm sáo', 'bộ', 'Áp mức tối thiểu cho cửa nhỏ.',
      'Ngang:0.8*', 'Cao:1.1*', 'Số lượng:4*', 'Đơn giá$320000',
      'Diện tích tính tiền=MAX(Ngang * MAX(Cao; 1); 1)', 'Thành tiền=Diện tích tính tiền * Số lượng * Đơn giá*'),
    t('Sàn gỗ kèm len chân tường', 'm²', 'Cộng hao hụt cắt ghép.',
      'Diện tích sàn:35*', 'Hao hụt %:5', 'Giá sàn$320000', 'Công lắp$40000', 'Mét len:22*', 'Giá len$60000',
      'Số lượng=Diện tích sàn * (1 + Hao hụt % / 100)*', 'Thành tiền=Số lượng * (Giá sàn + Công lắp) + Mét len * Giá len*'),
    t('Giấy dán tường theo cuộn', 'cuộn', 'Cuộn thường dán khoảng 15 m²; luôn làm tròn lên.',
      'Diện tích tường:42*', 'Mỗi cuộn dán được:15', 'Hao hụt %:10', 'Giá cuộn$550000*', 'Công dán mỗi cuộn$150000',
      'Số lượng=LÊN(Diện tích tường * (1 + Hao hụt % / 100) / Mỗi cuộn dán được)*', 'Thành tiền=Số lượng * (Giá cuộn + Công dán mỗi cuộn)*'),
  ] },
  { name: 'Đá ốp lát', group: 'Nội thất và vật liệu', list: [
    t('Mặt bếp, bàn lavabo', 'm²', 'Đá theo m², cạnh theo mét dài, khoét theo lỗ.',
      'Dài:3.2*', 'Rộng:0.6*', 'Giá đá mỗi m²$2400000', 'Mét vát cạnh:3.8*', 'Giá vát cạnh$120000', 'Số lỗ khoét:2*', 'Giá mỗi lỗ$300000',
      'Số lượng=Dài * Rộng*', 'Thành tiền=Số lượng * Giá đá mỗi m² + Mét vát cạnh * Giá vát cạnh + Số lỗ khoét * Giá mỗi lỗ*'),
    t('Cầu thang đá', 'gói', 'Tính theo bậc gồm mặt và cổ, cộng chiếu nghỉ.',
      'Số bậc:21*', 'Rộng thang:0.9*', 'Giá mỗi mét bậc$950000', 'Diện tích chiếu nghỉ:2*', 'Giá chiếu nghỉ mỗi m²$1600000',
      'Thành tiền=Số bậc * Rộng thang * Giá mỗi mét bậc + Diện tích chiếu nghỉ * Giá chiếu nghỉ mỗi m²*'),
  ] },
  { name: 'Cơ khí, sắt inox', group: 'Gia công, lắp dựng', ref: 'Trọng lượng thép hộp ≈ 0,00785 × [2t(a+b) − 4t²] kg/m (công thức hình học, cần đối chiếu bảng của nhà sản xuất).', list: [
    t('Theo trọng lượng thép hộp', 'kg', 'Tính kg từ kích thước ống rồi nhân giá gia công mỗi kg.',
      'Cạnh a mm:40*', 'Cạnh b mm:80*', 'Dày mm:1.4*', 'Tổng mét dài:120*', 'Hao hụt %:5', 'Giá mỗi kg$38000',
      'Số lượng=0.00785 * (2 * Dày mm * (Cạnh a mm + Cạnh b mm) - 4 * Dày mm * Dày mm) * Tổng mét dài * (1 + Hao hụt % / 100)*', 'Thành tiền=Số lượng * Giá mỗi kg*'),
    t('Cổng, lan can, hàng rào theo m²', 'bộ', 'Phụ kiện (bản lề, motor, khóa) tách riêng.',
      'Ngang:4*', 'Cao:2.2*', 'Số lượng:1*', 'Đơn giá$1450000', 'Sơn mỗi m²$120000', 'Phụ kiện$1500000*',
      'Diện tích=Ngang * Cao*', 'Thành tiền=Diện tích * (Đơn giá + Sơn mỗi m²) * Số lượng + Phụ kiện*'),
    t('Mái tôn khung thép', 'm²', 'Diện tích theo mặt dốc.',
      'Dài mái:10*', 'Ngang mái:5*', 'Hệ số dốc:1.1', 'Đơn giá$480000', 'Mét máng xối:10*', 'Giá máng xối$180000',
      'Số lượng=Dài mái * Ngang mái * Hệ số dốc*', 'Thành tiền=Số lượng * Đơn giá + Mét máng xối * Giá máng xối*'),
  ] },
  { name: 'Nhôm kính, cửa cuốn', group: 'Gia công, lắp dựng', ref: 'Một nguồn báo chí: cửa nhôm Xingfa khoảng 1,7–2,1 triệu/m² kèm phụ kiện.', list: [
    t('Cửa, vách nhôm kính', 'bộ', 'Phụ kiện tính theo bộ, không theo m².',
      'Ngang:1.8*', 'Cao:2.4*', 'Số lượng:4*', 'Đơn giá mỗi m²$1900000*', 'Phụ kiện mỗi bộ$850000*',
      'Diện tích=Ngang * Cao*', 'Thành tiền=(MAX(Diện tích; 1) * Đơn giá mỗi m² + Phụ kiện mỗi bộ) * Số lượng*'),
    t('Cửa cuốn kèm motor', 'm²', 'Cộng phần che hộp cuốn vào chiều cao.',
      'Ngang:4*', 'Cao:3*', 'Cộng cao hộp cuốn:0.5', 'Đơn giá nan$850000*', 'Motor$4500000*', 'Bộ lưu điện$2800000*', 'Ray và phụ kiện$900000',
      'Số lượng=Ngang * (Cao + Cộng cao hộp cuốn)*', 'Thành tiền=Số lượng * Đơn giá nan + Motor + Bộ lưu điện + Ray và phụ kiện*'),
  ] },
  { name: 'Biển bảng quảng cáo', group: 'Gia công, lắp dựng', ref: 'Trang quảng cáo trong nghề: alu 0,6–1,2 triệu/m²; alu kèm chữ mica 1,2–2,5 triệu/m².', list: [
    t('Mặt biển theo m²', 'cái', 'Biển nhỏ vẫn tính tối thiểu 1 m².',
      'Ngang:4*', 'Cao:1.2*', 'Số lượng:1*', 'Đơn giá$900000', 'Công lắp và giàn giáo$500000*',
      'Diện tích=Ngang * Cao*', 'Thành tiền=MAX(Diện tích; 1) * Đơn giá * Số lượng + Công lắp và giàn giáo*'),
    t('Chữ nổi theo chiều cao', 'chữ', 'Cách tính phổ biến: số chữ × cao chữ (cm) × giá mỗi cm.',
      'Số chữ:12*', 'Cao chữ cm:35*', 'Giá mỗi cm$7000', 'Logo$600000*',
      'Số lượng=Số chữ*', 'Thành tiền=Số chữ * Cao chữ cm * Giá mỗi cm + Logo*'),
  ] },
  { name: 'Điện nước', group: 'Cơ điện', list: [
    t('Thi công theo m² sàn', 'm²', 'Gói phần âm và lắp thiết bị; thiết bị vệ sinh, đèn do khách chọn tính riêng.',
      'Diện tích sàn:150*', 'Vật tư mỗi m²$220000', 'Nhân công mỗi m²$130000', 'Số phòng vệ sinh:3*', 'Phụ trội mỗi phòng$2500000',
      'Số lượng=Diện tích sàn*', 'Thành tiền=Số lượng * (Vật tư mỗi m² + Nhân công mỗi m²) + Số phòng vệ sinh * Phụ trội mỗi phòng*'),
    t('Theo điểm', 'điểm', 'Đếm ổ cắm, công tắc, đèn, điểm nước.',
      'Điểm điện:45*', 'Giá điểm điện$250000*', 'Điểm nước:14*', 'Giá điểm nước$450000*',
      'Số lượng=Điểm điện + Điểm nước*', 'Thành tiền=Điểm điện * Giá điểm điện + Điểm nước * Giá điểm nước*'),
  ] },
  { name: 'Điều hòa, thông gió', group: 'Cơ điện', ref: 'Quy tắc chọn máy phổ biến: khoảng 600 BTU cho mỗi m² (trần dưới 3 m); gói lắp thường gồm sẵn một đoạn ống đồng.', list: [
    t('Máy và lắp đặt, tính ống phát sinh', 'bộ', 'Công suất gợi ý hiện riêng để chọn máy.',
      'Diện tích phòng:20*', 'Số lượng:2*', 'Giá máy$9500000*', 'Công lắp$400000*', 'Mét ống:7*', 'Mét ống trong gói:5', 'Giá ống vượt mỗi mét$220000',
      'Công suất gợi ý BTU=Diện tích phòng * 600*', 'Thành tiền=(Giá máy + Công lắp + MAX(Mét ống - Mét ống trong gói; 0) * Giá ống vượt mỗi mét) * Số lượng*'),
  ] },
  { name: 'Phòng cháy chữa cháy', group: 'Cơ điện', list: [
    t('Báo cháy theo thiết bị', 'hệ', 'Đầu báo theo diện tích bảo vệ; số thật phải theo hồ sơ thiết kế được duyệt.',
      'Diện tích:400*', 'Mỗi đầu báo phủ m²:40', 'Giá đầu báo$350000', 'Tủ trung tâm$6500000*', 'Nút và chuông:4*', 'Giá nút và chuông$450000', 'Công và dây mỗi đầu$300000',
      'Số đầu báo=LÊN(Diện tích / Mỗi đầu báo phủ m²)*', 'Thành tiền=Số đầu báo * (Giá đầu báo + Công và dây mỗi đầu) + Nút và chuông * Giá nút và chuông + Tủ trung tâm*'),
    t('Bình chữa cháy, đèn thoát hiểm', 'bộ', 'Tính theo số lượng từng loại.',
      'Số bình:8*', 'Giá bình$380000*', 'Số đèn thoát hiểm:6*', 'Giá đèn$250000*', 'Công lắp$500000*',
      'Thành tiền=Số bình * Giá bình + Số đèn thoát hiểm * Giá đèn + Công lắp*'),
  ] },
  { name: 'Thang máy', group: 'Cơ điện', ref: 'Gia đình 4–6 người thường dùng tải 350–450 kg. Hãng chỉ báo giá sau khảo sát.', list: [
    t('Thang gia đình theo số điểm dừng', 'thang', 'Giá gốc cho số điểm dừng chuẩn, thêm tầng thì cộng.',
      'Số điểm dừng:5*', 'Điểm dừng chuẩn:3', 'Giá gốc$320000000', 'Giá mỗi điểm thêm$18000000', 'Trang trí cabin$15000000*', 'Kiểm định và lắp đặt$25000000*', 'Số lượng:1*',
      'Thành tiền=(Giá gốc + MAX(Số điểm dừng - Điểm dừng chuẩn; 0) * Giá mỗi điểm thêm + Trang trí cabin + Kiểm định và lắp đặt) * Số lượng*'),
  ] },
  { name: 'Camera, nhà thông minh', group: 'Công nghệ, môi trường', ref: 'Một đơn vị bán lẻ: gói 2 camera Wi-Fi kèm thẻ nhớ khoảng 1,5–2,5 triệu.', list: [
    t('Camera theo mắt', 'mắt', 'Đầu ghi chọn theo số kênh, dây tính theo mét.',
      'Số mắt:6*', 'Giá mắt$850000*', 'Đầu ghi$1800000*', 'Ổ cứng$1600000*', 'Mét dây trung bình mỗi mắt:20', 'Giá dây mỗi mét$10000', 'Công mỗi mắt$200000',
      'Số lượng=Số mắt*', 'Thành tiền=Số mắt * (Giá mắt + Mét dây trung bình mỗi mắt * Giá dây mỗi mét + Công mỗi mắt) + Đầu ghi + Ổ cứng*'),
    t('Nhà thông minh theo điểm', 'gói', 'Công tắc, cảm biến, rèm tự động và bộ trung tâm.',
      'Số công tắc:15*', 'Giá công tắc$750000*', 'Số cảm biến:6*', 'Giá cảm biến$450000*', 'Số động cơ rèm:3*', 'Giá động cơ$2600000*', 'Bộ trung tâm$2200000*', 'Công lập trình %:10',
      'Thành tiền=(Số công tắc * Giá công tắc + Số cảm biến * Giá cảm biến + Số động cơ rèm * Giá động cơ + Bộ trung tâm) * (1 + Công lập trình % / 100)*'),
  ] },
  { name: 'Điện mặt trời', group: 'Công nghệ, môi trường', ref: 'Báo chí 2026: hòa lưới khoảng 9–12 triệu/kWp; có lưu trữ 14–18 triệu/kWp. Giờ nắng 4,5 là giả định, tùy tỉnh và hướng mái.', list: [
    t('Chọn công suất từ tiền điện', 'kWp', 'Công suất = điện dùng tháng ÷ (giờ nắng × 30 × hiệu suất).',
      'Điện dùng một tháng kWh:650*', 'Giờ nắng mỗi ngày:4.5', 'Hiệu suất %:78', 'Công suất tấm W:580*', 'Giá mỗi kWp$10500000*', 'Pin lưu trữ$0*',
      'Số tấm=LÊN(Điện dùng một tháng kWh / (Giờ nắng mỗi ngày * 30 * Hiệu suất % / 100) * 1000 / Công suất tấm W)*',
      'Số lượng=Số tấm * Công suất tấm W / 1000*', 'Thành tiền=Số lượng * Giá mỗi kWp + Pin lưu trữ*'),
  ] },
  { name: 'Lọc và xử lý nước', group: 'Công nghệ, môi trường', list: [
    t('Hệ lọc RO theo công suất', 'hệ', 'Giá thiết bị theo lít mỗi giờ, cộng bồn và đường ống.',
      'Công suất lọc lít một giờ:500*', 'Giá mỗi lít công suất$70000', 'Tiền xử lý$12000000*', 'Bồn chứa$6000000*', 'Đường ống và lắp đặt %:12',
      'Thành tiền=(Công suất lọc lít một giờ * Giá mỗi lít công suất + Tiền xử lý + Bồn chứa) * (1 + Đường ống và lắp đặt % / 100)*'),
    t('Thay lõi, bảo trì định kỳ', 'lần', 'Số bộ lõi × giá + công.',
      'Số máy:3*', 'Lõi mỗi máy:3', 'Giá mỗi lõi$180000*', 'Công mỗi máy$150000*',
      'Thành tiền=Số máy * (Lõi mỗi máy * Giá mỗi lõi + Công mỗi máy)*'),
  ] },
  { name: 'Sân vườn, cảnh quan', group: 'Ngoài trời', list: [
    t('Thảm cỏ, lối đi, cây', 'gói', 'Tách cỏ, lát đá và cây trồng.',
      'Diện tích cỏ:80*', 'Giá cỏ và đất$120000*', 'Diện tích lát đá:20*', 'Giá lát đá$450000*', 'Số cây:12*', 'Giá trung bình mỗi cây$350000*', 'Bảo dưỡng %:8',
      'Thành tiền=(Diện tích cỏ * Giá cỏ và đất + Diện tích lát đá * Giá lát đá + Số cây * Giá trung bình mỗi cây) * (1 + Bảo dưỡng % / 100)*'),
    t('Hồ cá, tiểu cảnh', 'm³', 'Theo thể tích hồ, cộng máy lọc và trang trí.',
      'Dài:3*', 'Rộng:1.5*', 'Sâu:0.8*', 'Giá mỗi m³$4500000', 'Hệ lọc$8000000*', 'Đá và cây trang trí$6000000*',
      'Số lượng=Dài * Rộng * Sâu*', 'Thành tiền=Số lượng * Giá mỗi m³ + Hệ lọc + Đá và cây trang trí*'),
  ] },
];

export function libraryColumns(formula: LibraryFormula): SheetColumn[] {
  return formula.cols.map((text, i) => {
    const print = text.endsWith('*');
    const [, name, mark, rest] = (print ? text.slice(0, -1) : text).match(/^([^:$=]+)([:$=])(.*)$/)!;
    const base = { id: name === 'Thành tiền' ? TOTAL_ID : `sc_${i}`, name, print };
    if (mark === '=') return { ...base, type: 'formula' as const, formula: rest };
    return { ...base, type: mark === '$' ? 'money' as const : 'number' as const, value: rest.replace('.', ',') };
  });
}

/** Cột là "giá / định mức của công ty" (giữ sẵn cho mọi báo giá); còn lại là số đo của từng đơn hàng */
export const isSetting = (c: SheetColumn) => c.type === 'money' || (c.type === 'number' && /%|mỗi|hệ số|độ nhún|trong gói|chuẩn|công suất tấm|cộng cao/i.test(c.name));

/** Công thức lưu vào lĩnh vực: số đo của đơn thử bị bỏ trống, riêng "Số lượng" để 1 */
export function toSectorSheet(formula: LibraryFormula, columns: SheetColumn[], taken: string[] = []): SectorSheet {
  let name = formula.name;
  for (let n = 2; taken.includes(name); n++) name = `${formula.name} (${n})`;
  return {
    id: `sh_${Date.now()}_${Math.floor(Math.random() * 1000)}`, name, unit: formula.unit,
    columns: columns.map(c => (c.type === 'formula' || isSetting(c) ? c : { ...c, value: c.name === 'Số lượng' ? '1' : undefined })),
  };
}
