<?php

namespace Tests\Unit;

use Shop\Cart;
use PHPUnit\Framework\TestCase;

final class CartTest extends TestCase
{
    public function testCalculatesTotal(): void
    {
        $cart = new Cart();
        $cart->add(100_000, 2);
        $cart->add(50_000, 1);
        $this->assertSame(250_000, $cart->total());
    }

    public function testRejectsZeroQuantity(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        (new Cart())->add(100_000, 0);
    }
}
