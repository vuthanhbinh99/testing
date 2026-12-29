<?php

namespace Tests\Feature;

use Shop\Checkout;
use Shop\Cart;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;
use PHPUnit\Framework\TestCase;

#[RequiresPhpExtension('pdo_sqlite')]
final class CheckoutTest extends TestCase
{
    public function testSavesOrderToDatabase(): void
    {
        $db = new \PDO('sqlite::memory:');
        $db->exec('CREATE TABLE orders (id INTEGER PRIMARY KEY, total INTEGER)');
        $cart = new Cart();
        $cart->add(100_000, 3);

        $id = (new Checkout($db))->save($cart);

        $this->assertSame(300_000, (int) $db->query("SELECT total FROM orders WHERE id = $id")->fetchColumn());
    }
}
