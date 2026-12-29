import { describe, expect, it } from 'vitest';
import { tongTien } from '../../src/cart.js';

describe('Tổng tiền giỏ hàng', () => {
  it('giỏ trống thì bằng 0', () => expect(tongTien([])).toBe(0));
  it('dưới 500.000đ thì không giảm', () => expect(tongTien([{ gia: 499_999, soLuong: 1 }])).toBe(499_999));
  it('đúng 500.000đ thì giảm 10%', () => expect(tongTien([{ gia: 250_000, soLuong: 2 }])).toBe(450_000));
});
