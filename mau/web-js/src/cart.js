// Giảm 10% cho đơn từ 500.000đ trở lên.
export function tongTien(items) {
  const tong = items.reduce((sum, { gia, soLuong }) => sum + gia * soLuong, 0);
  return tong >= 500_000 ? tong * 0.9 : tong;
}
