import { describe, expect, it } from 'vitest';
import { cartTotal } from '../../src/cart.js';

describe('Cart total', () => {
  it('is 0 for an empty cart', () => expect(cartTotal([])).toBe(0));
  it('has no discount below 500,000', () => expect(cartTotal([{ price: 499_999, quantity: 1 }])).toBe(499_999));
  it('is 10% off from 500,000', () => expect(cartTotal([{ price: 250_000, quantity: 2 }])).toBe(450_000));
});
