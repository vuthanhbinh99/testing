// Giảm 10% cho đơn từ 500.000đ trở lên.
export function cartTotal(items) {
  const total = items.reduce((sum, { price, quantity }) => sum + price * quantity, 0);
  return total >= 500_000 ? total * 0.9 : total;
}
